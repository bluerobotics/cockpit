/* eslint-disable jsdoc/no-undefined-types */ // TODO: fix type RTCConfiguration, RTCSessionDescriptionInit, RTCIceCandidateInit and RTCPeerConnectionIceEventInit are undefined
import type { Signaller } from '@/libs/webrtc/signaller'
import type { Stream } from '@/libs/webrtc/signalling_protocol'
import { unreceivableVideoCodecs } from '@/libs/webrtc/video-codec-support'

const fallbackICECandidateDelayMs = 3000

type OnCloseCallback = (sessionId: string, reason: string) => void
type OnTrackAddedCallback = (event: RTCTrackEvent) => void
type onNewIceRemoteAddressCallback = (availableICEIPs: string[]) => void
type OnStatusChangeCallback = (status: string) => void
type OnPeerConnectedCallback = () => void
type OnUnreceivableVideoCallback = (codecs: string[]) => void

/**
 * An abstraction for the Mavlink Camera Manager WebRTC Session
 */
export class Session {
  public id: string
  public consumerId: string
  public stream: Stream
  public status: string
  private ended: boolean
  private signaller: Signaller
  public peerConnection: RTCPeerConnection
  private availableICEIPs: string[]
  private selectedICEIPs: string[]
  private selectedICEProtocols: string[]
  public rtcConfiguration: RTCConfiguration
  public onTrackAdded?: OnTrackAddedCallback
  public onPeerConnected?: OnPeerConnectedCallback
  public onNewIceRemoteAddress?: onNewIceRemoteAddressCallback
  public onClose?: OnCloseCallback
  public onStatusChange?: OnStatusChangeCallback
  public onUnreceivableVideo?: OnUnreceivableVideoCallback
  // Candidates outside the selected IPs that are still let in when none of the selected ones connects
  public fallbackICEIPs: string[] = []
  public fallbackReleased = false
  // Whether ICE ran out of candidate pairs, which tells a session that could not reach the vehicle from one ended for
  // another reason
  public iceFailed = false
  private heldBackCandidates: RTCIceCandidateInit[] = []
  private fallbackTimeout: ReturnType<typeof setTimeout> | undefined

  /**
   * Creates a new Session instance, connecting with a given Stream
   * @param {string} sessionId - Unique ID of the session, given by the signalling server
   * @param {string} consumerId - Unique ID of the consumer, given by the signalling server
   * @param {Stream} stream - The Stream instance for which this Session will be created with, given by the signalling server
   * @param {Signaller} signaller - The Signaller instance for this Session to use
   * @param {RTCConfiguration} rtcConfiguration - Configuration for the RTC connection, such as Turn and Stun servers
   * @param {string[]} selectedICEIPs - A whitelist for ICE IP addresses, ignored if empty
   * @param {string[]} selectedICEProtocols - A whitelist for protocols allowed, ignored if empty
   * @param {OnTrackAddedCallback} onTrackAdded - An optional callback for when a track is added to this session
   * @param {OnPeerConnectedCallback} onPeerConnected - An optional callback for when the peer is connected
   * @param {onNewIceRemoteAddressCallback} onNewIceRemoteAddress - An optional callback for when a new ICE candidate IP addres is available
   * @param {OnCloseCallback} onClose - An optional callback for when this session closes
   * @param {OnStatusChangeCallback} onStatusChange - An optional callback for internal status change
   */
  constructor(
    sessionId: string,
    consumerId: string,
    stream: Stream,
    signaller: Signaller,
    rtcConfiguration: RTCConfiguration,
    selectedICEIPs: string[] = [],
    selectedICEProtocols: string[] = [],
    onTrackAdded?: OnTrackAddedCallback,
    onPeerConnected?: OnPeerConnectedCallback,
    onNewIceRemoteAddress?: onNewIceRemoteAddressCallback,
    onClose?: OnCloseCallback,
    onStatusChange?: OnStatusChangeCallback
  ) {
    this.id = sessionId
    this.consumerId = consumerId
    this.stream = stream
    this.onTrackAdded = onTrackAdded
    this.onPeerConnected = onPeerConnected
    this.onNewIceRemoteAddress = onNewIceRemoteAddress
    this.onClose = onClose
    this.onStatusChange = onStatusChange
    this.status = ''
    this.signaller = signaller
    this.rtcConfiguration = rtcConfiguration
    this.ended = false
    this.availableICEIPs = []
    this.selectedICEIPs = selectedICEIPs
    this.selectedICEProtocols = selectedICEProtocols

    this.peerConnection = this.createRTCPeerConnection(rtcConfiguration)

    this.updateStatus('[WebRTC] [Session] Creating Session...')
  }

  /**
   * Whether the session has ended
   * @returns {boolean} true if the session has ended, false otherwise
   */
  public hasEnded(): boolean {
    return this.ended
  }

  /**
   * Whether the session is connected
   * @returns {boolean} true if the session is connected, false otherwise
   */
  public isConnected(): boolean {
    return this.peerConnection.connectionState == 'connected'
  }

  /**
   * Updates its status
   * @param {string} status - its new status
   */
  public updateStatus(status: string): void {
    this.status = status
  }

  /**
   * Creates its RTCPeerConnection, registering all callbacks
   * @param {RTCConfiguration} configuration - Configuration for the RTC connection, such as Turn and Stun servers
   * @returns {RTCPeerConnection} - A new instance of RTCPeerConnection
   */
  private createRTCPeerConnection(configuration: RTCConfiguration): RTCPeerConnection {
    console.debug('[WebRTC] [Session] Creating RTCPeerConnection')

    const peerConnection = new RTCPeerConnection(configuration)
    peerConnection.addTransceiver('video', {
      direction: 'recvonly',
    })
    this.ended = false

    peerConnection.addEventListener('negotiationneeded', this.onNegotiationNeeded.bind(this))
    peerConnection.addEventListener('track', this.onTrackAddedCallback.bind(this))
    peerConnection.addEventListener('icecandidate', this.onIceCandidate.bind(this))
    peerConnection.addEventListener('icecandidateerror', this.onIceCandidateError.bind(this))
    peerConnection.addEventListener('iceconnectionstatechange', this.onIceConnectionStateChange.bind(this))
    peerConnection.addEventListener('connectionstatechange', this.onConnectionStateChange.bind(this))
    peerConnection.addEventListener('signalingstatechange', this.onSignalingStateChange.bind(this))
    peerConnection.addEventListener('icegatheringstatechange', this.onIceGatheringStateChange.bind(this))

    return peerConnection
  }

  /**
   * Defines the behavior for when a remote SDP is received from the signalling server
   * @param {RTCSessionDescription} description - The SDP received from the signalling server
   */
  public onIncomingSDP(description: RTCSessionDescription): void {
    // Checked on the offer rather than on the failure it causes, as a browser that cannot receive the offered
    // codec answers without video and simply never plays anything, with no error to report.
    const unreceivableCodecs = unreceivableVideoCodecs(description.sdp)
    if (unreceivableCodecs.length > 0) {
      console.warn(
        `[WebRTC] [Session] None of the offered video codecs can be received: ${unreceivableCodecs.join(', ')}`
      )
      this.onUnreceivableVideo?.(unreceivableCodecs)
    }

    this.peerConnection
      .setRemoteDescription(description)
      .then(() => {
        console.debug(`[WebRTC] [Session] Remote description set to ${JSON.stringify(description, null, 4)}`)
        this.onRemoteDescriptionSet()
      })
      .catch((reason) =>
        console.error(`[WebRTC] [Session] Failed setting remote description ${description}. Reason: ${reason}`)
      )
  }

  /**
   * Defines the behavior for when a remote SDP is set to its RTCPeerConnection
   */
  private onRemoteDescriptionSet(): void {
    this.peerConnection
      .createAnswer()
      .then((description: RTCSessionDescriptionInit) => {
        console.debug(`[WebRTC] [Session] SDP Answer created as: ${JSON.stringify(description, null, 4)}`)
        this.onAnswerCreated(description)
      })
      .catch((reason) => console.error(`[WebRTC] [Session] Failed creating description answer. Reason: ${reason}`))
  }

  /**
   * Defines the behavior for when a local SDP is created by its RTCPeerConnection
   * @param {RTCSessionDescriptionInit} description - The local SDP created by its RTCPeerConnection
   */
  private onAnswerCreated(description: RTCSessionDescriptionInit): void {
    this.peerConnection
      .setLocalDescription(description)
      .then(() => {
        console.debug(`[WebRTC] [Session] Local description set as${JSON.stringify(description, null, 4)}`)
        this.onLocalDescriptionSet()
      })
      .catch(function (reason) {
        console.error(`[WebRTC] [Session] Failed setting local description. Reason: ${reason}`)
      })
  }

  /**
   * Defines the behavior for when a local SDP is set to its RTCPeerConnection
   */
  private onLocalDescriptionSet(): void {
    if (this.peerConnection.localDescription === null) {
      return
    }

    this.signaller.sendMediaNegotiation(this.id, this.consumerId, this.stream.id, this.peerConnection.localDescription)
  }

  /**
   * Defines the behavior for when it receives an ICE candidate from the signalling server
   * @param {RTCIceCandidateInit} candidate - The ICE candidate received from the signalling server
   */
  public onIncomingICE(candidate: RTCIceCandidateInit): void {
    // Save the candidate IP address (only accepting IPv4 for now) on a list of remote available IPs
    const ipv4Regex = /\b(?:\d{1,3}\.){3}\d{1,3}\b/g
    const extractIPv4 = (cand: string): string | undefined => {
      const matches = cand.match(ipv4Regex)
      return matches?.find((ip) => !ip.includes(':'))
    }
    const ipAddress = extractIPv4(candidate.candidate!)
    if (ipAddress && !this.availableICEIPs.includes(ipAddress) && this.onNewIceRemoteAddress) {
      this.availableICEIPs.push(ipAddress)
      this.onNewIceRemoteAddress(this.availableICEIPs)
    }

    if (!candidate.candidate) {
      console.debug(`[WebRTC] [Session] Ignoring empty ICE candidate.`)
      return
    }

    // Ignores unwanted routes, useful, for example, to prevent WebRTC to chose the wrong route, like when the OS default is WiFi but you want to receive the video via tether because of reliability
    // A server-reflexive or relayed candidate is let in by its base address too, as STUN and TURN setups rely on.
    const relatedAddress = candidate.candidate.match(/\braddr (\S+)/)?.[1]
    const isOutsideSelectedIps =
      Array.isArray(this.selectedICEIPs) &&
      !this.selectedICEIPs.isEmpty() &&
      ![ipAddress, relatedAddress].some((address) => address && this.selectedICEIPs.includes(address))
    const isFallback = isOutsideSelectedIps && !!ipAddress && this.fallbackICEIPs.includes(ipAddress)
    if (isOutsideSelectedIps && !isFallback) {
      this.onStatusChange?.(`Ignoring ICE candidate ${candidate.candidate} by IP filter`)
      console.debug(`[WebRTC] [Session] ICE candidate ignored by IP filter: ${JSON.stringify(candidate, null, 4)}`)
      return
    }

    if (
      Array.isArray(this.selectedICEIPs) &&
      !this.selectedICEProtocols.isEmpty() &&
      !this.selectedICEProtocols.some((protocol) => candidate.candidate!.toLowerCase().includes(protocol))
    ) {
      this.onStatusChange?.(`Ignoring ICE candidate ${candidate.candidate} by Protocol filter`)
      console.debug(
        `[WebRTC] [Session] ICE candidate ignored by Protocol filter: ${JSON.stringify(candidate, null, 4)}`
      )
      return
    }

    if (isFallback) {
      this.onStatusChange?.(`Holding back ICE candidate ${candidate.candidate} as a fallback`)
      console.debug(`[WebRTC] [Session] ICE candidate held back as a fallback: ${JSON.stringify(candidate, null, 4)}`)
      this.holdBackCandidate(candidate)
      return
    }

    this.peerConnection
      .addIceCandidate(candidate)
      .then(() => {
        const msg = `ICE candidate added.`
        console.debug(`[WebRTC] [Session] ${msg} ${JSON.stringify(candidate, null, 4)}`)
        this.onStatusChange?.(msg)
      })
      .catch((reason) => {
        console.error(`[WebRTC] [Session] Failed adding ICE candidate ${candidate}. Reason: ${reason}`)
        this.onStatusChange?.(`Failed adding ICE candidate ${candidate}. Reason: ${reason}`)
      })
  }

  /**
   * Keeps a fallback candidate aside, to be added only if the session has not connected after a while
   * @param {RTCIceCandidateInit} candidate - The fallback ICE candidate received from the signalling server
   */
  private holdBackCandidate(candidate: RTCIceCandidateInit): void {
    this.heldBackCandidates.push(candidate)
    // Once the fallback is in use, a candidate arriving late joins it without another wait
    if (this.fallbackReleased) {
      this.releaseHeldBackCandidates()
      return
    }
    // ponytail: a fixed delay, so an allowed route slower than this to connect has to compete with the fallback;
    // releasing on the ICE 'failed' state together with an ICE restart would avoid that.
    this.fallbackTimeout ??= setTimeout(() => this.releaseHeldBackCandidates(), fallbackICECandidateDelayMs)
  }

  /**
   * Adds the held back fallback candidates when no allowed route has connected
   */
  private releaseHeldBackCandidates(): void {
    this.fallbackTimeout = undefined
    if (this.ended || this.isConnected() || this.heldBackCandidates.isEmpty()) return

    const candidates = this.heldBackCandidates.splice(0)
    const msg = `No connection through the selected IPs, also trying ${this.fallbackICEIPs.join(', ')}`
    console.debug(`[WebRTC] [Session] ${msg}`)
    this.onStatusChange?.(msg)
    this.fallbackReleased = true
    candidates.forEach((candidate) => {
      this.peerConnection.addIceCandidate(candidate).catch((reason) => {
        console.error(`[WebRTC] [Session] Failed adding fallback ICE candidate ${candidate}. Reason: ${reason}`)
      })
    })
  }

  /**
   * Defines the behavior for when a local ICE candidate is created by its RTCPeerConnection
   * @param {RTCPeerConnectionIceEventInit} event - the ICE candidate created by its RTCPeerConnection
   */
  private onIceCandidate(event: RTCPeerConnectionIceEventInit): void {
    if (!event.candidate) {
      return
    }

    this.signaller.sendIceNegotiation(this.id, this.consumerId, this.stream.id, event.candidate)
  }

  /**
   * Defines the behavior for when a ICE negotation fails. Read more about it [here](https://developer.mozilla.org/en-US/docs/Web/API/RTCPeerConnection/icecandidateerror_event)
   * @param {Event} event - the ICE candidate created by its RTCPeerConnection
   */
  private onIceCandidateError(event: Event): void {
    const ev = event as RTCPeerConnectionIceErrorEvent
    const msg = `ICE Candidate "${ev.url}" negotiation failed.`
    console.debug(`[WebRTC] [Session] ${msg}`)
    this.onStatusChange?.(msg)
  }

  /**
   * Defines the behavior for when a track is added to its RTCPeerConnection
   * @param {RTCTrackEvent} event - The RTCTrackEvent given by its RTCPeerConnection
   */
  private onTrackAddedCallback(event: RTCTrackEvent): void {
    this.onTrackAdded?.(event)
  }

  /**
   * Defines the behavior for when a track is added to its RTCPeerConnection
   * @param {Event} _event - The RTCTrackEvent given by its RTCPeerConnection
   */
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  private onNegotiationNeeded(_event: Event): void {
    const msg = 'Peer Connection is waiting for negotiation...'
    console.debug(msg)
    this.onStatusChange?.(msg)
  }

  /**
   * Whether ICE never found a route to the vehicle: its checks all failed, or were still running when the session
   * ended, which on a vehicle whose negotiation timeout ends the session before the browser gives up is the usual case
   * @returns {boolean} Whether the session ended without any candidate pair reaching the vehicle
   */
  public iceFoundNoRoute(): boolean {
    return this.iceFailed || this.peerConnection.iceConnectionState === 'checking'
  }

  /**
   * Defines the behavior for the RTCPeerConnection's 'oniceconnectionstatechange' event
   */
  private onIceConnectionStateChange(): void {
    const msg = `ICEConnection state changed to "${this.peerConnection.iceConnectionState}"`
    console.debug('[WebRTC] [Session] ' + msg)
    this.onStatusChange?.(msg)

    if (this.peerConnection.iceConnectionState === 'failed') {
      this.iceFailed = true
      this.peerConnection.restartIce()
    }
  }

  /**
   * Defines the behavior for the RTCPeerConnection's 'onconnectionstatechange' event
   */
  private onConnectionStateChange(): void {
    const state = this.peerConnection.connectionState
    const msg = `RTCPeerConnection state changed to "${state}"`
    console.debug('[WebRTC] [Session] ' + msg)
    this.onStatusChange?.(msg)

    if (this.ended) return

    if (state === 'connected') {
      this.onPeerConnected?.()
    }

    // 'closed' is not only our own doing: a browser can close the peer connection for us, and it never reaches
    // 'failed' afterwards.
    if (state === 'failed' || state === 'closed') {
      this.reportLostConnection(`PeerConnection ${state}`)
    }
  }

  /**
   * Reports the peer connection as lost, so the consumer can renegotiate, and ends this session
   * @param {string} reason - Why the peer connection is taken for lost, forwarded to the consumer
   */
  private reportLostConnection(reason: string): void {
    if (this.ended) return

    this.onClose?.(this.id, reason)
    this.end()
  }

  /**
   * Defines the behavior for the RTCPeerConnection's 'onsignalingstatechange' event
   */
  private onSignalingStateChange(): void {
    const msg = `Signalling state changed to "${this.peerConnection.signalingState}"`
    console.debug('[WebRTC] [Session] ' + msg)

    // A browser that closes the peer connection for us, as suspending the machine does, fires no
    // 'connectionstatechange', leaving this as the only report of it
    if (this.peerConnection.signalingState === 'closed') {
      this.reportLostConnection('PeerConnection closed')
    }
  }

  /**
   * Defines the behavior for the RTCPeerConnection's 'onicegatheringstatechange' event
   */
  private onIceGatheringStateChange(): void {
    if (this.peerConnection.iceGatheringState === 'complete') {
      const msg = `ICE gathering completed for session ${this.id}`
      console.debug(`[WebRTC] [Session] ${msg}`)
      this.onStatusChange?.(msg)
    }
  }

  /**
   * Ends this Session, unregistering all its RTCPeerConnection and parents callbacks
   */
  public end(): void {
    if (this.ended) return

    // Before closing the peer connection, whose own 'closed' report would otherwise be taken for a lost session
    this.ended = true
    clearTimeout(this.fallbackTimeout)

    this.endPeerConnection()

    // Unlink parent callbacks
    this.onTrackAdded = undefined
    this.onNewIceRemoteAddress = undefined
    this.onClose = undefined

    console.debug(`[WebRTC] [Session] Session ${this.id} ended.`)
  }

  /**
   * Helper method that takes care of everything necessary to nicely close our peerConnection
   */
  private endPeerConnection(): void {
    // Cleanup event listeners
    this.peerConnection.removeEventListener('negotiationneeded', this.onNegotiationNeeded.bind(this))
    this.peerConnection.removeEventListener('track', this.onTrackAddedCallback.bind(this))
    this.peerConnection.removeEventListener('icecandidate', this.onIceCandidate.bind(this))
    this.peerConnection.removeEventListener('icecandidateerror', this.onIceCandidateError.bind(this))
    this.peerConnection.removeEventListener('iceconnectionstatechange', this.onIceConnectionStateChange.bind(this))
    this.peerConnection.removeEventListener('connectionstatechange', this.onConnectionStateChange.bind(this))
    this.peerConnection.removeEventListener('signalingstatechange', this.onSignalingStateChange.bind(this))
    this.peerConnection.removeEventListener('icegatheringstatechange', this.onIceGatheringStateChange.bind(this))

    // Close peer connection
    this.peerConnection.close()
  }
}
