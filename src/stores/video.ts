import { useStorage, useThrottleFn } from '@vueuse/core'
import { BlobReader, BlobWriter, ZipWriter } from '@zip.js/zip.js'
import { differenceInSeconds } from 'date-fns'
import { saveAs } from 'file-saver'
import { defineStore } from 'pinia'
import { msgid, ngettext, t } from 'ttag'
import { v4 as uuid } from 'uuid'
import { computed, markRaw, ref, watch } from 'vue'
import adapter from 'webrtc-adapter'

import { Go2RTCManager } from '@/composables/go2rtc'
import { useInteractionDialog } from '@/composables/interactionDialog'
import { goToMenuPage } from '@/composables/menuRouting'
import { useBlueOsStorage } from '@/composables/settingsSyncer'
import { useSnackbar } from '@/composables/snackbar'
import { WebRTCManager } from '@/composables/webRTC'
import {
  type ProcessedStreamInfo,
  getIpsInformationFromVehicle,
  getStreamInformationFromVehicle,
  isTetheredInterfaceType,
} from '@/libs/blueos'
import eventTracker from '@/libs/external-telemetry/event-tracking'
import { availableCockpitActions, registerActionCallback } from '@/libs/joystick/protocols/cockpit-actions'
import {
  LiveVideoProcessor,
  LiveVideoProcessorChunkAppendingError,
  LiveVideoProcessorInitializationError,
} from '@/libs/live-video-processor'
import { type RtpSourceConfig, buildRtpUrl, parseRtpUrl, rtpConfigError } from '@/libs/rtp-source'
import { datalogger } from '@/libs/sensors-logging'
import { StreamActivationBackoff } from '@/libs/stream-activation-backoff'
import {
  isElectron,
  isEqual,
  isValidIpv4Address,
  messageFromError,
  sanitizeFilenameComponent,
  sleep,
} from '@/libs/utils'
import { protocolFromExternalId, streamProtocolChips } from '@/libs/video-stream-protocol'
import { telemetryOverlayWindowCandidates } from '@/libs/video-telemetry'
import { tempVideoStorage, videoStorage } from '@/libs/videoStorage'
import type { Stream } from '@/libs/webrtc/signalling_protocol'
import { readableVideoCodecName } from '@/libs/webrtc/video-codec-support'
import { useMainVehicleStore } from '@/stores/mainVehicle'
import { useMissionStore } from '@/stores/mission'
import { Alert, AlertLevel } from '@/types/alert'
import { SubMenuComponentName } from '@/types/general'
import { cockpitLastConnectedVehicleKey, fallbackVehicleId } from '@/types/settings-management'
import {
  type DownloadProgressCallback,
  type Go2RTCStreamInfo,
  type StreamData,
  type StreamPeerConnectionInfo,
  type UnprocessedVideoInfo,
  type VideoStreamProtocol,
  FilesToZip,
  VideoExtensionContainer,
  VideoStreamCorrespondency,
} from '@/types/video'
import { videoChunkName, videoFilename, videoSubtitlesFilename, videoThumbnailFilename } from '@/utils/video'

import { useAlertStore } from './alert'
const { openSnackbar, closeSnackbar } = useSnackbar()

// How long a recording cut by a video outage waits for its stream before the stop is reported as final
const secondsToWaitForStreamToResumeRecording = 120

// How a stream is reaching the vehicle when it is not through the allowed IPs
type IceRouteIssue = 'fallback' | 'unreachable'
// Resumes of the same stream in a row, after which a link that keeps flapping stops spawning a file per outage
const maxSequentialRecordingResumes = 3
// A take that lasted this long is a new incident rather than another bounce of a link that was already flapping
const secondsRecordedToForgetPreviousResumes = 120
// Long enough for the operator to read why their recording is splitting, which a glance at a short one misses
const secondsToShowRecordingResumeNotice = 15
// How long a start waits for a stream that is still connecting, as the one just switched to, before refusing
const secondsToWaitForVideoToStartRecording = 10
// Longer than the default, as the operator is usually looking at the video rather than the corner a snackbar sits in
const secondsToShowWaitForVideoNotice = 5
// How long a stopped recording waits for its last chunks, so a stalled write costs those chunks, not the finalization
const secondsToWaitForLastChunks = 5

export const useVideoStore = defineStore('video', () => {
  const missionStore = useMissionStore()
  const alertStore = useAlertStore()
  const { showDialog, closeDialog } = useInteractionDialog()

  const mainVehicleStore = useMainVehicleStore()
  const {
    globalAddress,
    rtcConfiguration,
    webRTCSignallingURI,
    sendStartVideoCaptureCommand,
    sendStopVideoCaptureCommand,
    sendStartImageCaptureCommand,
  } = mainVehicleStore
  console.debug('[WebRTC] Using webrtc-adapter for', adapter.browserDetails)

  const streamsCorrespondency = useBlueOsStorage<VideoStreamCorrespondency[]>('cockpit-streams-correspondency', [])
  const persistedIgnoredStreamExternalIds = useBlueOsStorage<string[]>('cockpit-ignored-stream-external-ids', [])
  // Kept per vehicle, since the routes that reach each one differ, with the last connected one used until it is known
  const allowedIceIpsPerVehicle = useStorage<Record<string, string[]>>('cockpit-allowed-stream-ips-per-vehicle', {})
  const lastConnectedVehicleId = localStorage.getItem(cockpitLastConnectedVehicleKey) || fallbackVehicleId
  const allowedIceIpsVehicleId = computed(() => mainVehicleStore.currentlyConnectedVehicleId ?? lastConnectedVehicleId)
  const allowedIceIps = computed<string[]>({
    get: () => allowedIceIpsPerVehicle.value[allowedIceIpsVehicleId.value] ?? [],
    set: (ips) => {
      allowedIceIpsPerVehicle.value = { ...allowedIceIpsPerVehicle.value, [allowedIceIpsVehicleId.value]: ips }
    },
  })
  // The address Cockpit reached the vehicle through, tried only when none of the allowed IPs connects
  // ponytail: a hostname address cannot match a candidate, so it gets no fallback; resolving it would need the vehicle
  // to report which of its interfaces carries that name.
  const fallbackIceIps = computed(() =>
    isValidIpv4Address(mainVehicleStore.globalAddress) ? [mainVehicleStore.globalAddress] : []
  )
  const enableAutoIceIpFetch = useBlueOsStorage('cockpit-enable-auto-ice-ip-fetch', true)
  const allowedIceProtocols = useBlueOsStorage<string[]>('cockpit-allowed-stream-protocols', [])
  const jitterBufferTarget = useBlueOsStorage<number>('cockpit-jitter-buffer-target', 0)
  const activeStreams = ref<{ [key in string]: StreamData | undefined }>({})
  // Tracks which consumers (widgets, snapshot captures, etc.) currently need each external stream active, so it
  // can be torn down once nothing references it anymore. Intentionally not reactive/persisted, it's just bookkeeping.
  const streamConsumers = new Map<string, Set<string>>()
  // A malformed custom URI leaves this undefined; the signaller catches the failed connect and only logs it
  const mainWebRTCManager = new WebRTCManager(webRTCSignallingURI!, rtcConfiguration)
  const availableIceIps = ref<string[]>([])
  const unprocessedVideos = useStorage<{ [key in string]: UnprocessedVideoInfo }>('cockpit-unprocessed-video-info', {})
  const lastRenamedStreamName = ref('')
  const liveProcessors = ref<{ [key: string]: LiveVideoProcessor }>({})
  const enableLiveProcessing = useBlueOsStorage('cockpit-enable-live-processing', true)
  const keepRawVideoChunksAsBackup = useBlueOsStorage('cockpit-keep-raw-video-chunks-as-backup', true)
  const userRestoredStreamIds = useBlueOsStorage<string[]>('cockpit-user-restored-stream-ids', [])
  // The ignored list mixes the streams the user chose to hide with the ones an automatic rule hid for them, so this
  // records which of those ids the user asked for, letting a client the rule does not apply to disregard the rest.
  const userIgnoredStreamIds = useBlueOsStorage<string[]>('cockpit-user-ignored-stream-ids', [])
  const recordingMonitors: { [key: string]: ReturnType<typeof setInterval> | undefined } = {}
  // Streams whose recording a video outage cut, each holding the teardown of its wait for the stream to come back,
  // alongside the tally that stops a flapping link from resuming forever. Bookkeeping, like the monitors above.
  const pendingRecordingResumes: { [key: string]: () => void } = {}
  const sequentialRecordingResumes: { [key: string]: number } = {}
  // Streams whose recording start is waiting for their video to arrive, which a stop takes them out of
  const recordingStartsWaitingForVideo = new Set<string>()
  const broadcastCameraActionsOverMavlink = useBlueOsStorage('cockpit-broadcast-camera-actions-over-mavlink', false)
  // Streams whose recording start we mirrored over MAVLink. The broadcast fires only on the 0->1 and 1->0
  // transitions, so recording several streams at once does not repeat the same commands.
  const mirroredRecordingStreams = new Set<string>()
  // Keyed by the warning message, so silencing one recording health warning doesn't silence the others.
  const suppressedRecordingHealthMessages = new Set<string>()
  type RecordingHealthWarning = {
    /**
     * Text of the warning, shown in the dialog and used as the key of the session opt-out.
     */
    message: string
    /**
     * Whether the warning means the recording may already be lost, which lets it take the surface from a milder one.
     */
    meansDataLoss: boolean
  }
  // Shared by the monitors of all recording streams, since they all warn through the same single dialog surface.
  let openRecordingHealthWarning: RecordingHealthWarning | undefined

  const releaseRecordingHealthDialog = (warning: RecordingHealthWarning): void => {
    // Compared by identity, not by text: closing the dialog leaves its promise pending, so the release can run a
    // tick later, once a warning with the very same wording has claimed the surface again.
    if (openRecordingHealthWarning === warning) openRecordingHealthWarning = undefined
  }
  const suppressRecordingHealthDialog = (warning: RecordingHealthWarning): void => {
    logUserAction(`Silenced the recording health warning "${warning.message}" for this session`)
    suppressedRecordingHealthMessages.add(warning.message)
    releaseRecordingHealthDialog(warning)
    closeDialog()
  }
  const closeRecordingHealthDialog = (warning: RecordingHealthWarning): void => {
    logUserAction(`Closed the recording health warning "${warning.message}"`)
    releaseRecordingHealthDialog(warning)
    closeDialog()
  }
  const showRecordingHealthDialog = (message: string, meansDataLoss = false): void => {
    if (suppressedRecordingHealthMessages.has(message)) return
    // The warning on screen owns the single dialog surface until it is settled, be it by the actions below or by an
    // unrelated dialog replacing it. Nothing but the user settles it, so a warning about a recording that may
    // already be lost takes the surface from a milder one instead of waiting behind it forever.
    // ponytail: warnings that mean the same for the recording queue behind whichever showed first, so a second
    // unhealthy stream can wait as long as the user leaves the first dialog up. Queue the surface if that bites.
    if (openRecordingHealthWarning && (openRecordingHealthWarning.meansDataLoss || !meansDataLoss)) return
    const warning = { message, meansDataLoss }
    openRecordingHealthWarning = warning
    const release = (): void => releaseRecordingHealthDialog(warning)
    showDialog({
      message,
      variant: 'error',
      // Persistent so it can only be closed via the actions below. The monitor re-checks every 15 seconds, so the
      // opt-out action is the only way for the user to stop being told about a problem they already know about.
      persistent: true,
      actions: [
        {
          text: t`Don't show again during this session`,
          size: 'small',
          action: () => suppressRecordingHealthDialog(warning),
        },
        { text: t`Close`, size: 'small', action: () => closeRecordingHealthDialog(warning) },
      ],
    }).then(release, release)
  }

  const streamInformation = ref<ProcessedStreamInfo[]>([])
  const go2rtcStreamInfo = ref<Record<string, Go2RTCStreamInfo>>({})

  const fetchStreamInformation = async (): Promise<void> => {
    if (!globalAddress) return
    try {
      streamInformation.value = await getStreamInformationFromVehicle(globalAddress)
    } catch (error) {
      console.error('Failed to fetch stream information:', error)
    }
  }

  const fetchGo2rtcStreamInfo = async (): Promise<void> => {
    if (!window.electronAPI) return
    try {
      const streamsInfo = await window.electronAPI.go2rtcGetStreamsInfo()
      // go2rtc reads the frame size out of the source's stream description, which only carries it for H.264, so
      // H.265 sources take theirs from the track the renderer decodes. Filled here so every consumer of this
      // payload sees it, rather than at each place that displays a resolution.
      Object.entries(streamsInfo).forEach(([externalId, info]) => {
        if (info.width !== undefined) return
        const trackSettings = activeStreams.value[externalId]?.mediaStream?.getVideoTracks()[0]?.getSettings()
        info.width = trackSettings?.width
        info.height = trackSettings?.height
      })
      go2rtcStreamInfo.value = streamsInfo
    } catch (error) {
      console.error('Failed to fetch go2rtc stream info:', error)
    }
  }

  setInterval(() => {
    fetchStreamInformation()
    fetchGo2rtcStreamInfo()
  }, 5000)
  fetchStreamInformation()
  fetchGo2rtcStreamInfo()

  const namesAvailableWebRTCStreams = computed(() =>
    mainWebRTCManager.availableStreams.value.map((stream) => stream.name)
  )

  const namesAvailableStreams = computed(() => {
    const go2rtcStreams = streamsCorrespondency.value
      .filter((stream) => (stream.protocol ?? 'webrtc') !== 'webrtc')
      .map((stream) => stream.externalId)
    return [...new Set([...namesAvailableWebRTCStreams.value, ...go2rtcStreams])]
  })

  const namessAvailableAbstractedStreams = computed(() => {
    return streamsCorrespondency.value.map((stream) => stream.name)
  })

  const externalStreamId = (internalName: string): string | undefined => {
    const corr = streamsCorrespondency.value.find((stream) => stream.name === internalName)
    return corr ? corr.externalId : undefined
  }

  const internalStreamNameFromExternal = (externalId: string): string | undefined => {
    const corr = streamsCorrespondency.value.find((stream) => stream.externalId === externalId)
    return corr ? corr.name : undefined
  }

  const streamDisplayName = (externalId: string): string => internalStreamNameFromExternal(externalId) ?? externalId

  const getStreamCorrespondency = (externalId: string): VideoStreamCorrespondency | undefined => {
    return streamsCorrespondency.value.find((stream) => stream.externalId === externalId)
  }

  const getStreamProtocol = (externalId: string): VideoStreamProtocol => {
    return getStreamCorrespondency(externalId)?.protocol ?? 'webrtc'
  }

  const getRtspUrl = (externalId: string): string | undefined => {
    if (getStreamProtocol(externalId) !== 'rtsp') return undefined
    return getStreamCorrespondency(externalId)?.rtspUrl
  }

  /**
   * Get display information for a stream (source, resolution, fps, protocol label)
   * @param {string} externalId - External stream identifier
   * @returns {{ source: string, resolution: string, fps: string, protocolLabel: string, protocolColor: string }}
   */
  const getStreamDisplayInfo = (
    externalId: string
  ): {
    /** Video source description (e.g. "RTSP (H264)" or camera source name) */
    source: string
    /** Resolution string (e.g. "1920x1080") */
    resolution: string
    /** FPS string (e.g. "30fps") or empty if unknown */
    fps: string
    /** Protocol type label ("WebRTC", "RTSP" or "UDP") */
    protocolLabel: string
    /** Colour the protocol is shown in */
    protocolColor: string
  } => {
    if (getStreamProtocol(externalId) === 'rtp') {
      const go2rtcInfo = go2rtcStreamInfo.value[externalId]
      const config = parseRtpUrl(externalId)
      // The configured codec is preferred because go2rtc only reports one once a consumer starts the stream.
      const encode = config?.codec.toUpperCase() ?? go2rtcInfo?.codec ?? '...'
      const port = config?.port ?? '?'

      return {
        source: t`UDP port ${port} (${encode})`,
        resolution: go2rtcInfo?.width ? `${go2rtcInfo.width}x${go2rtcInfo.height}` : '...',
        fps: go2rtcInfo?.fps ? `${go2rtcInfo.fps}fps` : '',
        protocolLabel: streamProtocolChips.rtp.label,
        protocolColor: streamProtocolChips.rtp.color,
      }
    }

    if (getStreamProtocol(externalId) === 'rtsp') {
      const mcmInfo = streamInformation.value.find((i) => i.rtspSourceUrl === externalId)
      const go2rtcInfo = go2rtcStreamInfo.value[externalId]

      const encode = go2rtcInfo?.codec || mcmInfo?.encode
      const width = go2rtcInfo?.width || mcmInfo?.width
      const height = go2rtcInfo?.height || mcmInfo?.height
      const fps = go2rtcInfo?.fps || (mcmInfo?.fps ? `${mcmInfo.fps}` : undefined)

      return {
        source: mcmInfo?.sourceName ?? (encode ? `RTSP (${encode})` : 'RTSP (...)'),
        resolution: width ? `${width}x${height}` : '...',
        fps: fps ? `${fps}fps` : '',
        protocolLabel: streamProtocolChips.rtsp.label,
        protocolColor: streamProtocolChips.rtsp.color,
      }
    }

    const info = streamInformation.value.find((i) => i.name === externalId)
    return {
      source: info?.sourceName ?? 'Unknown',
      resolution: info ? `${info.width}x${info.height}` : 'Unknown',
      fps: info?.fps ? `${info.fps}fps` : '',
      protocolLabel: streamProtocolChips.webrtc.label,
      protocolColor: streamProtocolChips.webrtc.color,
    }
  }

  const uniqueInternalName = (baseName: string, takenNames: string[]): string => {
    let name = baseName
    let suffix = 2
    while (takenNames.includes(name)) {
      name = `${baseName} [${suffix}]`
      suffix++
    }
    return name
  }

  // A bare RTSP URL tells the user nothing, so name the stream after the host serving it. Dropping
  // the credentials keeps them out of the name, and out of the filenames and stored options derived
  // from it. Not URL(): cameras are not consistent about the '//', and a scheme without it parses
  // as an opaque path, leaving the hostname empty and the stream named after nothing.
  const rtspBaseName = (rtspUrl: string): string => {
    const [authority, ...pathSegments] = rtspUrl
      .trim()
      .replace(/^rtsps?:\/{0,2}/i, '')
      .split('/')
    const host = (authority.split('@').pop() ?? '').replace(/:\d+$/, '')

    // The path is what tells two feeds of the same camera apart, like an ONVIF main and sub profile
    // ponytail: feeds differing only in the URL query still fall back to '[2]'; keep the query here if one shows up
    const feed = pathSegments.filter(Boolean).pop()?.split('?')[0] ?? ''

    // Blue Robotics 4K Cams announce themselves over ONVIF as "UnderwaterCam", which MCM hands us as the source name
    const sourceName = streamInformation.value.find((info) => info.rtspSourceUrl === rtspUrl)?.sourceName ?? ''
    const prefix = sourceName.toLowerCase().includes('underwatercam') ? 'BR 4K Cam RTSP' : 'RTSP'

    return [prefix, host, feed].filter(Boolean).join(' ')
  }

  // The Blue Robotics 4K Cam's manager extension names its streams '<brand> <host>/<feed>', with 'Blue Robotics 4K Cam' as the brand
  const isBlueRobotics4kCamStreamName = (name: string): boolean => /^4k cam /.test(name.trim().toLowerCase())

  // Dropping the WebRTC feed only makes sense where the camera's direct RTSP one can take its place, and RTSP is
  // Standalone-only, so on Lite the very same rule leaves the user with no stream at all.
  const shouldAutoIgnore4kCamStream = (externalId: string): boolean =>
    isElectron() && isBlueRobotics4kCamStreamName(externalId) && !userRestoredStreamIds.value.includes(externalId)

  // The ignored list is vehicle-synced, so the rule's decision reaches Lite anyway, written by an earlier version or
  // by a Standalone client of the same vehicle. Honouring it there would leave the camera with no stream at all, so
  // Lite keeps only what the user asked to ignore.
  const isDisregarded4kCamIgnore = (id: string): boolean =>
    isBlueRobotics4kCamStreamName(id) && !userIgnoredStreamIds.value.includes(id)

  const ignoredStreamExternalIds = computed(() =>
    isElectron()
      ? persistedIgnoredStreamExternalIds.value
      : persistedIgnoredStreamExternalIds.value.filter((id) => !isDisregarded4kCamIgnore(id))
  )

  // The one case where the camera comes back on its own: Lite is disregarding an ignore it cannot attribute to the user
  const hasDisregarded4kCamIgnore = computed(
    () => !isElectron() && persistedIgnoredStreamExternalIds.value.some(isDisregarded4kCamIgnore)
  )

  const initializeStreamsCorrespondency = (): void => {
    // Move already-mapped Blue Robotics 4K Cam WebRTC streams to the ignored list
    // TODO: This whole logic around auto-ignoring Blue Robotics 4K Cam WebRTC streams should be removed once the MCM stutter problem is fixed
    const fourKCamMapped = streamsCorrespondency.value.filter(
      (corr) => (corr.protocol ?? 'webrtc') === 'webrtc' && shouldAutoIgnore4kCamStream(corr.externalId)
    )
    if (fourKCamMapped.length > 0) {
      const idsToMove = fourKCamMapped.map((corr) => corr.externalId)
      streamsCorrespondency.value = streamsCorrespondency.value.filter((corr) => !idsToMove.includes(corr.externalId))
      const newIgnored = idsToMove.filter((id) => !persistedIgnoredStreamExternalIds.value.includes(id))
      if (newIgnored.length > 0) {
        persistedIgnoredStreamExternalIds.value = [...persistedIgnoredStreamExternalIds.value, ...newIgnored]
      }
    }

    // Get list of external streams that are already mapped
    const alreadyMappedExternalIds = streamsCorrespondency.value.map((corr) => corr.externalId)

    const fourKCamToIgnore: string[] = []
    const unmappedExternalStreams = namesAvailableWebRTCStreams.value.filter((streamName) => {
      if (alreadyMappedExternalIds.includes(streamName)) return false
      if (ignoredStreamExternalIds.value.includes(streamName)) return false
      if (shouldAutoIgnore4kCamStream(streamName)) {
        fourKCamToIgnore.push(streamName)
        return false
      }
      return true
    })

    if (fourKCamToIgnore.length > 0) {
      persistedIgnoredStreamExternalIds.value = [...persistedIgnoredStreamExternalIds.value, ...fourKCamToIgnore]
    }

    if (unmappedExternalStreams.length === 0) return

    // Generate internal names for new streams, making sure they don't conflict with existing ones
    const existingInternalNames = streamsCorrespondency.value.map((corr) => corr.name)
    const newCorrespondencies: VideoStreamCorrespondency[] = []

    unmappedExternalStreams.forEach((streamName) => {
      const internalName = uniqueInternalName(streamName.trim() || 'Stream', existingInternalNames)

      newCorrespondencies.push({
        name: internalName,
        externalId: streamName,
      })
      existingInternalNames.push(internalName) // Track this name to avoid duplicates
    })

    // Add new correspondences to the existing ones instead of replacing them
    streamsCorrespondency.value = [...streamsCorrespondency.value, ...newCorrespondencies]
  }

  const initializeRtspStreamsCorrespondency = (): void => {
    if (!isElectron()) return

    const allRtspSourceUrls: string[] = []
    for (const stream of streamInformation.value) {
      if (stream.rtspSourceUrl) {
        allRtspSourceUrls.push(stream.rtspSourceUrl)
      }
    }

    const alreadyMappedRtspUrls = streamsCorrespondency.value
      .filter((corr) => corr.protocol === 'rtsp')
      .map((corr) => corr.rtspUrl)

    const unmappedRtspUrls = allRtspSourceUrls.filter((url) => {
      return !alreadyMappedRtspUrls.includes(url) && !ignoredStreamExternalIds.value.includes(url)
    })

    if (unmappedRtspUrls.length === 0) return

    const existingInternalNames = streamsCorrespondency.value.map((corr) => corr.name)
    const newCorrespondencies: VideoStreamCorrespondency[] = []

    for (const rtspUrl of unmappedRtspUrls) {
      const internalName = uniqueInternalName(rtspBaseName(rtspUrl), existingInternalNames)

      newCorrespondencies.push({
        name: internalName,
        externalId: rtspUrl,
        protocol: 'rtsp',
        rtspUrl,
        autoDiscovered: true,
      })
      existingInternalNames.push(internalName)
    }

    streamsCorrespondency.value = [...streamsCorrespondency.value, ...newCorrespondencies]
  }

  watch(namesAvailableStreams, () => {
    initializeStreamsCorrespondency()
  })

  watch(streamInformation, () => {
    initializeRtspStreamsCorrespondency()
  })

  // If the allowed ICE IPs are updated, all WebRTC streams should be reconnected (not RTSP/go2rtc)
  watch([allowedIceIps, allowedIceProtocols], () => {
    iceRouteIssues.clear()
    updateIceWarning()
    Object.keys(activeStreams.value).forEach((streamName) => {
      if (getStreamProtocol(streamName) !== 'webrtc') return
      // The entry is dropped below without going through teardown, so a wait would outlive the stream it waits on
      // and resume onto its replacement
      forgetRecordingResumes(streamName)
      activeStreams.value[streamName]?.webRtcManager?.close('Allowed ICE IPs or protocols changed')
      activeStreams.value[streamName] = undefined
    })
  })

  /**
   * Check if a stream's configuration has meaningfully changed
   * Ignores the stream ID and timestamps which change on server restart
   * @param {Stream | undefined} oldStream - The old stream configuration
   * @param {Stream | undefined} newStream - The new stream configuration
   * @returns {boolean} True if the stream configuration has changed, false otherwise
   */
  const hasStreamConfigChanged = (oldStream: Stream | undefined, newStream: Stream | undefined): boolean => {
    // If both are undefined/null, no change
    if (!oldStream && !newStream) return false

    // If only one exists, it's a change only if the new one appeared (not if it disappeared temporarily)
    if (!oldStream && newStream) return true

    // If the stream is temporarily unavailable, don't consider it a change till a new one appears
    if (oldStream && !newStream) return false

    // Compare only the meaningful properties
    return (
      oldStream!.name !== newStream!.name ||
      oldStream!.encode !== newStream!.encode ||
      oldStream!.height !== newStream!.height ||
      oldStream!.width !== newStream!.width ||
      oldStream!.source !== newStream!.source ||
      oldStream!.interval !== newStream!.interval
    )
  }

  // Streams update routine. Responsible for starting and updating the streams.
  setInterval(() => {
    Object.keys(activeStreams.value).forEach((streamName) => {
      if (activeStreams.value[streamName] === undefined) return

      // If the stream is an RTSP stream, skip the update
      if (getStreamProtocol(streamName) === 'rtsp') return
      if (!activeStreams.value[streamName]?.webRtcManager) return

      // Update the list of available remote ICE Ips with those available for each stream
      const newIps = activeStreams.value[streamName]!.webRtcManager!.availableICEIPs.value.filter(
        (ip: string) => !availableIceIps.value.includes(ip)
      )
      availableIceIps.value = [...availableIceIps.value, ...newIps]

      const oldStream = activeStreams.value[streamName]!.stream
      const updatedStream = mainWebRTCManager.availableStreams.value.find((s) => s.name === streamName)

      // If the stream configuration has not changed, skip the update
      if (!hasStreamConfigChanged(oldStream, updatedStream)) return

      // If the stream configuration has actually changed, we need to recreate the manager
      const oldStreamData = activeStreams.value[streamName]
      if (oldStreamData && oldStreamData.webRtcManager) {
        // A wait for the old stream counts as recording here, or it would resume onto the replacement, under the
        // settings the user has just changed and without the warning this branch gives a recording user
        if (isRecording(streamName) || isWaitingToResumeRecording(streamName)) {
          const displayName = streamDisplayName(streamName)
          showDialog({ message: t`Stream '${displayName}' has changed. Stopping recording...`, variant: 'error' })
          stopRecording(streamName)
        }

        console.log(`Stream '${streamName}' has changed. Stopping its WebRTC session...`)
        // Closed rather than merely ended, as the manager is replaced on the next lines and an open one would keep
        // its signaller, its streams poll and its own reconnections running with nothing rendering them
        oldStreamData.webRtcManager.close(`Stream '${streamName}' has changed`)
      }

      // The stop above may have released a stream no consumer wanted, taking its entry with it. The next consumer
      // to register builds it again with the new configuration.
      if (activeStreams.value[streamName] === undefined) return

      if (isEqual(updatedStream, activeStreams.value[streamName]!.stream)) return

      // Whenever the stream is to be updated we first reset it's variables (activateStream method), so
      // consumers can be updated as well.
      console.log(`New stream for '${streamName}':`)
      console.log(JSON.stringify(updatedStream, null, 2))
      activateStream(streamName)
      activeStreams.value[streamName]!.stream = updatedStream
    })
  }, 300)

  const go2rtcActivating = new Set<string>()
  const go2rtcActivationBackoff = new StreamActivationBackoff()
  let go2rtcUnsupportedWarned = false
  const unreceivableVideoWarned = new Set<string>()
  let unreceivableVideoDialogOpened = false
  // Streams that are not reaching the vehicle through the allowed IPs, and how: one warning stands for the worse of
  // the two, whatever the number of streams or retries, and goes once every stream connects through them
  const iceRouteIssues = new Map<string, IceRouteIssue>()
  let shownIceWarningKind: IceRouteIssue | undefined
  let shownIceWarningId: number | undefined

  const openIceWarning = (kind: IceRouteIssue): number => {
    if (kind === 'unreachable') {
      return offerVideoStreamingWarning(
        t`Video could not connect through the allowed IP addresses.`,
        issueAllowedIpsUnreachableWarning
      )
    }
    const addresses = fallbackIceIps.value.join(', ')
    return openSnackbar({
      message: t`Video could not connect through the allowed IP addresses, so it is using ${addresses}, the address Cockpit is connected to. Check the allowed IP addresses in the video settings.`,
      variant: 'warning',
      persistent: true,
      action: { label: t`Open video settings`, handler: openVideoSettings },
    })
  }

  const updateIceWarning = (): void => {
    const issues = [...iceRouteIssues.values()]
    const kind = issues.includes('unreachable') ? 'unreachable' : issues.includes('fallback') ? 'fallback' : undefined
    if (kind === shownIceWarningKind) return
    if (shownIceWarningId !== undefined) closeSnackbar(shownIceWarningId)
    shownIceWarningKind = kind
    shownIceWarningId = kind === undefined ? undefined : openIceWarning(kind)
  }

  /**
   * Activates a stream by starting it and storing it's variables inside a common object.
   * This way multiple consumers will always access the same resource, so we don't consume unnecessary
   * bandwith or stress the stream provider more than we need to.
   * @param {string} streamName - Unique name for the stream, common between the multiple consumers
   */
  const activateStream = (streamName: string): void => {
    const protocol = getStreamProtocol(streamName)
    if (protocol !== 'webrtc') {
      if (go2rtcActivating.has(streamName)) return
      if (activeStreams.value[streamName]?.go2rtcManager) return
      if (go2rtcActivationBackoff.isBackingOff(streamName)) return

      // The external id of an RTSP stream is its URL, credentials included, so never show it to the user
      const displayName = streamDisplayName(streamName)

      const rtspUrl = protocol === 'rtsp' ? getRtspUrl(streamName) : undefined
      const rtpConfig = protocol === 'rtp' ? parseRtpUrl(streamName) : undefined
      if (!rtspUrl && !rtpConfig) {
        if (go2rtcActivationBackoff.registerFailure(streamName)) {
          const msg = t`Video stream '${displayName}' has no address configured. Delete it and add it again in the video configuration page.`
          showDialog({ message: msg, variant: 'error' })
        }
        return
      }
      if (!window.electronAPI) {
        // Activation is attempted repeatedly (e.g. via VideoPlayer's 1s polling), so guard the dialog
        // to a single notification per session to avoid spamming the user during boot.
        if (!go2rtcUnsupportedWarned) {
          go2rtcUnsupportedWarned = true
          const unsupportedNotice = [
            t`Some of your video-related widgets (e.g.: video player, mini video recorder, snapshot tool) are connected to RTSP or UDP video streams.`,
            t`Those streams are not supported in Cockpit Lite.`,
            t`To make sure those widgets work, re-configure them to only use WebRTC, or install Cockpit Standalone, which supports all of them.`,
          ]
          showDialog({ message: unsupportedNotice.join(' '), variant: 'error' })
        }
        return
      }

      go2rtcActivating.add(streamName)

      void (async () => {
        try {
          const port = await window.electronAPI!.go2rtcGetPort()
          // What a UDP stream carries is told by its configuration, so only an RTSP one can need registering again
          const registerSource = (): Promise<boolean> => window.electronAPI!.go2rtcAddStream(streamName, rtspUrl!)
          let readThroughFfmpeg = true
          if (rtpConfig) {
            await window.electronAPI!.go2rtcAddRtpStream(streamName, rtpConfig)
          } else {
            readThroughFfmpeg = await registerSource()
          }

          // A camera that is away cannot be told to be H.265, so the manager is left the means to find out later
          const registerAgain = readThroughFfmpeg ? undefined : registerSource
          const manager = new Go2RTCManager(port, streamName, jitterBufferTarget.value, registerAgain)
          const { mediaStream, connected } = manager.start()

          activeStreams.value[streamName] = {
            stream: undefined,
            // A reactive-proxied manager gets its internal refs unwrapped, breaking its own '.value' writes.
            go2rtcManager: markRaw(manager),
            // @ts-ignore: This is actually not reactive
            mediaStream: mediaStream,
            // @ts-ignore: This is actually not reactive
            connected: connected,
            mediaRecorder: undefined,
            timeRecordingStart: undefined,
          }
          go2rtcActivationBackoff.forget(streamName)
          console.debug(`Activated ${protocol.toUpperCase()} stream '${streamName}' via go2rtc.`)
          // Whoever asked for the stream may have left while its camera was being asked what it carries, when
          // there was no entry yet for their teardown to find
          deactivateStreamIfUnused(streamName)
        } catch (error) {
          console.error(`Failed to activate ${protocol.toUpperCase()} stream '${streamName}':`, error)
          if (go2rtcActivationBackoff.registerFailure(streamName)) {
            // Nothing in the try above reaches the camera, so a failure here is always local to Cockpit
            let msg = t`Could not start video stream '${displayName}'. Cockpit's video service is not responding. Restart Cockpit and try again.`
            if (String(error).includes('EADDRINUSE')) {
              msg = t`Could not start video stream '${displayName}', as another program is already using its port. Close that program, or pick another port for the stream.`
            }
            openSnackbar({ message: msg, variant: 'error', persistent: true })
          }
        } finally {
          go2rtcActivating.delete(streamName)
        }
      })()
      return
    }

    const stream = ref()
    const webRtcManager = new WebRTCManager(webRTCSignallingURI!, rtcConfiguration)

    webRtcManager.onUnreceivableVideo = (codecs: string[]): void => {
      // The camera keeps offering the same codec on every reconnection, so warn once per stream.
      if (unreceivableVideoWarned.has(streamName)) return
      unreceivableVideoWarned.add(streamName)

      const codecNames = codecs.map(readableVideoCodecName).join(' or ')
      const message = t`Stream '${streamName}' sends video as ${codecNames}, which Cockpit cannot play. Set the camera to H.264 to watch it.`
      alertStore.pushAlert(new Alert(AlertLevel.Error, message))

      // A second camera would replace the dialog of the first, leaving only one of the two ever read, so only
      // the first one opens it. The alerts above keep an entry per stream either way.
      if (unreceivableVideoDialogOpened) return
      unreceivableVideoDialogOpened = true
      showDialog({ message, variant: 'error' })
    }

    webRtcManager.onConnected = (throughFallback: boolean): void => {
      if (throughFallback) iceRouteIssues.set(streamName, 'fallback')
      else iceRouteIssues.delete(streamName)
      updateIceWarning()
    }
    webRtcManager.onAllowedIpsUnreachable = (): void => {
      // None of them offered at all is the blocked-IPs warning's case
      if (!webRtcManager.availableICEIPs.value.some((ip) => allowedIceIps.value.includes(ip))) return
      iceRouteIssues.set(streamName, 'unreachable')
      updateIceWarning()
    }

    const { mediaStream, connected } = webRtcManager.startStream(
      stream,
      allowedIceIps,
      allowedIceProtocols,
      jitterBufferTarget,
      fallbackIceIps
    )
    activeStreams.value[streamName] = {
      // @ts-ignore: This is actually not reactive
      stream: stream,
      webRtcManager: markRaw(webRtcManager),
      // @ts-ignore: This is actually not reactive
      mediaStream: mediaStream,
      // @ts-ignore: This is actually not reactive
      connected: connected,
      mediaRecorder: undefined,
      timeRecordingStart: undefined,
    }
    console.debug(`Activated stream '${streamName}'.`)
  }

  /**
   * Tear down all resources tied to an active stream (WebRTC/go2rtc connections, media tracks, recorder), and
   * remove it from the active streams map.
   * @param {string} externalId - External stream identifier
   * @param {string} reason - Human-readable reason, forwarded to the underlying stream managers on close
   */
  const teardownStreamResources = (externalId: string, reason: string): void => {
    const externalStreamData = activeStreams.value[externalId]
    if (!externalStreamData) return

    // The stream is going away, so nothing should be left waiting for it to come back
    forgetRecordingResumes(externalId)

    // A stream left in the map after a failed teardown is unrecoverable: its manager is already
    // half-closed, and registerStreamConsumer skips activation for a key that exists.
    try {
      // Stop recording if it's active
      if (externalStreamData.mediaRecorder?.state === 'recording') {
        externalStreamData.mediaRecorder.stop()
      }

      // Stop all tracks in the media stream
      if (externalStreamData.mediaStream) {
        externalStreamData.mediaStream.getTracks().forEach((track) => {
          track.stop()
          console.log(`Stopped track: ${track.kind} for external stream '${externalId}'`)
        })
      }

      // Close WebRTC connection
      if (externalStreamData.webRtcManager) {
        try {
          externalStreamData.webRtcManager.close(reason)
          console.log(`Stopped WebRTC manager for external stream '${externalId}'`)
        } catch (error) {
          console.warn(`Error stopping WebRTC manager for external stream '${externalId}':`, error)
        }
      }

      if (externalStreamData.go2rtcManager) {
        try {
          externalStreamData.go2rtcManager.close(reason)
        } catch (error) {
          console.warn(`Error stopping go2rtc manager for external stream '${externalId}':`, error)
        }
        if (window.electronAPI) {
          void window.electronAPI.go2rtcRemoveStream(externalId).catch((error) => {
            console.warn(`Error removing go2rtc stream '${externalId}':`, error)
          })
        }
      }
    } finally {
      iceRouteIssues.delete(externalId)
      updateIceWarning()
      delete activeStreams.value[externalId]
      console.log(`Cleaned up all resources for external stream '${externalId}'`)
    }
  }

  /**
   * Tear down an external stream if it has no remaining consumers and no recorder attached to it (i.e. neither
   * recording nor finalizing a just-stopped recording)
   * @param {string} externalId - External stream identifier
   */
  const deactivateStreamIfUnused = (externalId: string): void => {
    const consumers = streamConsumers.get(externalId)
    if (consumers && consumers.size > 0) return

    streamConsumers.delete(externalId)

    // A recording waiting out a video outage still needs the stream, and tearing it down here would keep it from
    // ever coming back
    if (isWaitingToResumeRecording(externalId)) return

    // Same for a recording start waiting for the stream's video, which a widget switching away would otherwise cut
    if (recordingStartsWaitingForVideo.has(externalId)) return

    // Never tear down a stream while a recorder is attached, even if no widget references it: mediaRecorder stays
    // set through recording and the async stop() finalizer (telemetry/processing), and onstop clears it when done.
    if (activeStreams.value[externalId]?.mediaRecorder !== undefined) return

    teardownStreamResources(externalId, `External stream '${externalId}' is no longer used by any consumer`)
  }

  /**
   * Register a consumer (e.g. a widget) as actively needing an external stream, activating it if needed
   * @param {string} externalId - External stream identifier
   * @param {string} consumerId - Unique identifier for the consumer (e.g. widget hash)
   */
  const registerStreamConsumer = (externalId: string, consumerId: string): void => {
    if (!streamConsumers.has(externalId)) {
      streamConsumers.set(externalId, new Set())
    }
    streamConsumers.get(externalId)!.add(consumerId)

    if (activeStreams.value[externalId] === undefined) {
      activateStream(externalId)
    }
  }

  /**
   * Release a consumer's reference to an external stream, tearing it down if it becomes unused
   * @param {string} externalId - External stream identifier
   * @param {string} consumerId - Unique identifier for the consumer (e.g. widget hash)
   */
  const unregisterStreamConsumer = (externalId: string, consumerId: string): void => {
    streamConsumers.get(externalId)?.delete(consumerId)
    deactivateStreamIfUnused(externalId)
  }

  /**
   * Get all data related to a given stream, if available
   * @param {string} streamName - Name of the stream
   * @returns {StreamData | undefined} The StreamData object, if available
   */
  const getStreamData = (streamName: string): StreamData | undefined => {
    if (activeStreams.value[streamName] === undefined) {
      activateStream(streamName)
    }
    return activeStreams.value[streamName]
  }

  /**
   * Get the signaller/connection status string for a stream, abstracting over manager type
   * @param {string} streamName - Name of the stream
   * @returns {string} Human-readable signaller status
   */
  const getSignallerStatus = (streamName: string): string => {
    const data = getStreamData(streamName)
    return data?.go2rtcManager?.signallerStatus.value ?? data?.webRtcManager?.signallerStatus.value ?? t`Unknown.`
  }

  /**
   * Get the stream status string for a stream, abstracting over manager type
   * @param {string} streamName - Name of the stream
   * @returns {string} Human-readable stream status
   */
  const getStreamStatus = (streamName: string): string => {
    const data = getStreamData(streamName)
    if (data?.go2rtcManager) return data.go2rtcManager.streamStatus.value ?? t`Unknown.`
    return data?.webRtcManager?.streamStatus.value ?? t`Unknown.`
  }

  /**
   * Get the RTCPeerConnection for stats monitoring, if available
   * @param {string} streamName - Name of the stream
   * @returns {StreamPeerConnectionInfo | undefined}
   */
  const getStreamPeerConnection = (streamName: string): StreamPeerConnectionInfo | undefined => {
    const data = activeStreams.value[streamName]
    const session = data?.webRtcManager?.session
    if (session?.peerConnection) {
      return { peerConnection: session.peerConnection, peerId: session.consumerId, sessionId: session.id }
    }

    const go2rtcManager = data?.go2rtcManager
    if (go2rtcManager?.peerConnection) {
      // Fresh id per connection, so a reconnect registers the new peer connection and drops the monitor of the old one.
      const { peerConnection, connectionId } = go2rtcManager
      return { peerConnection, peerId: connectionId, sessionId: connectionId }
    }

    return undefined
  }

  /**
   * Generate .ass telemetry overlay file for a video recording
   * @param {string} recordingHash - The hash of the recording
   */
  const generateTelemetryOverlay = async (recordingHash: string): Promise<void> => {
    try {
      const recordingData = unprocessedVideos.value[recordingHash]
      if (!recordingData) {
        throw new Error(`Recording '${recordingHash}' not found.`)
      }

      console.info(`Generating telemetry overlay for recording '${recordingHash}'...`)

      const [overlayWindow] = telemetryOverlayWindowCandidates(recordingData)
      if (!overlayWindow) {
        throw new Error(`Recording '${recordingHash}' has no known start and finish times.`)
      }

      const telemetryLog = await datalogger.generateLog(overlayWindow.start, overlayWindow.end)

      if (telemetryLog !== undefined) {
        const assLog = datalogger.toAssOverlay(
          telemetryLog,
          overlayWindow.width,
          overlayWindow.height,
          overlayWindow.start.getTime()
        )
        const logBlob = new Blob([assLog], { type: 'text/plain' })

        const subtitlesFileName = videoSubtitlesFilename(recordingData.fileName)
        await videoStorage.setItem(subtitlesFileName, logBlob)
        console.info(`Telemetry overlay saved as '${subtitlesFileName}' (${logBlob.size} bytes).`)
      }
    } catch (error) {
      throw new Error(`Failed to generate telemetry for recording '${recordingHash}': ${error}`)
    }
  }

  /**
   * Get the MediaStream object related to a given stream, if available
   * @param {string} streamName - Name of the stream
   * @returns {MediaStream | undefined} MediaStream that is running, if available
   */
  const getMediaStream = (streamName: string): MediaStream | undefined => {
    return getStreamData(streamName)?.mediaStream
  }

  /**
   * Wether or not the stream is currently being recorded
   * @param {string} streamName - Name of the stream
   * @returns {boolean}
   */
  const isRecording = (streamName: string): boolean => {
    // Not 'mediaRecorder.state': Vue does not proxy a MediaRecorder, so its flip to 'inactive' dirties nothing
    return getStreamData(streamName)?.timeRecordingStart !== undefined
  }

  /**
   * Whether the stream has a recording waiting out a video outage, which reports itself as neither recording nor
   * finalizing and yet is about to record again
   * @param {string} streamName - Name of the stream
   * @returns {boolean} True while a recording of the stream waits for it to come back
   */
  const isWaitingToResumeRecording = (streamName: string): boolean => {
    return pendingRecordingResumes[streamName] !== undefined
  }

  /**
   * Whether the stream is back for a recording to start on it, which an active media stream alone does not mean, as it
   * exists from the moment a session adds its track, before that session has connected or decoded a single frame
   * @param {string} streamName - Name of the stream
   * @returns {boolean} True when the stream is listed, its peer is connected and its video track is carrying frames
   */
  const isStreamReadyToRecord = (streamName: string): boolean => {
    if (!namesAvailableStreams.value.includes(streamName)) return false

    const streamData = getStreamData(streamName)
    if (streamData?.mediaStream?.active !== true) return false
    if (!streamData.connected) return false

    // A remote track stays muted until its first frame arrives, and a recorder built on it before that never
    // receives one, writing an empty file for as long as it runs
    return streamData.mediaStream.getVideoTracks()[0]?.muted === false
  }

  /**
   * Whether or not the stream's last recording has stopped but is still being written and processed
   * @param {string} streamName - Name of the stream
   * @returns {boolean}
   */
  const isFinalizingRecording = (streamName: string): boolean => {
    const streamData = getStreamData(streamName)
    return streamData?.mediaRecorder !== undefined && streamData.timeRecordingStart === undefined
  }

  // Recording outlives the recorder widget, so the close warning has to live here rather than on it.
  watch(
    () => {
      // Read the map directly: getStreamData would activate blanked streams.
      const streams = Object.values(activeStreams.value)
      if (streams.some((s) => s?.timeRecordingStart !== undefined)) return 'recording'
      // Closing while the last chunk is still being written loses the file just the same.
      if (streams.some((s) => s?.mediaRecorder !== undefined)) return 'finalizing'
      return 'idle'
    },
    (state) => {
      if (state === 'idle') {
        window.onbeforeunload = null
        return
      }
      const alertMsg =
        state === 'recording'
          ? t`You have a video recording ongoing. Remember to stop it before closing Cockpit, or the record will be lost.`
          : t`Your last video recording is still being saved. Wait for it to finish before closing Cockpit, or the record will be lost.`
      window.onbeforeunload = () => {
        showDialog({ message: alertMsg, variant: 'warning' })
        return 'I hope the user does not click on the leave button.'
      }
    }
  )

  // Best-effort MAVLink broadcast of recording actions, so systems like BlueOS can mirror the recording state.
  const broadcastRecordingStart = (streamName: string): void => {
    if (!broadcastCameraActionsOverMavlink.value) return
    const alreadyMirroring = mirroredRecordingStreams.size > 0
    mirroredRecordingStreams.add(streamName)
    // Recording several streams still means one vehicle-side recording, so broadcast only on the first one.
    if (alreadyMirroring) return
    sendStartVideoCaptureCommand()
  }

  const broadcastRecordingStop = (streamName: string): void => {
    // Only close a broadcast we actually opened; the toggle gates new broadcasts, not outstanding stops.
    if (!mirroredRecordingStreams.delete(streamName)) return
    if (mirroredRecordingStreams.size > 0) return
    sendStopVideoCaptureCommand()
  }

  // Best-effort MAVLink broadcast of a snapshot capture, sharing the recording path's broadcast rules.
  const broadcastSnapshotCapture = (): void => {
    if (!broadcastCameraActionsOverMavlink.value) return
    sendStartImageCaptureCommand()
  }

  /**
   * Stops a recording's wait for its video stream to come back, if one was waiting
   * @param {string} streamName - Name of the stream
   */
  const cancelRecordingResume = (streamName: string): void => {
    pendingRecordingResumes[streamName]?.()
    delete pendingRecordingResumes[streamName]
  }

  /**
   * Stops a recording's wait for its video stream and clears the tally of how often it has already been resumed,
   * for when the stream is done being recorded rather than merely between takes
   * @param {string} streamName - Name of the stream
   */
  const forgetRecordingResumes = (streamName: string): void => {
    cancelRecordingResume(streamName)
    delete sequentialRecordingResumes[streamName]
  }

  /**
   * Waits for a stream that dropped mid-recording to come back and records it again, so an outage costs the
   * operator a second file rather than the rest of the take. The recording itself cannot span the outage: a
   * MediaRecorder is bound to the MediaStream it was built with, and a renewed session delivers a new one.
   * @param {string} streamName - Name of the stream whose recording was cut
   * @param {string} streamLabel - Name of the stream as it is shown to the user
   * @param {number} secondsRecorded - How long the take that was cut lasted
   * @param {(interruptWithDialog?: boolean) => void} reportStopAsFinal - Called instead of resuming when the
   * recording will not be resumed
   */
  const resumeRecordingWhenStreamReturns = (
    streamName: string,
    streamLabel: string,
    secondsRecorded: number,
    reportStopAsFinal: (interruptWithDialog?: boolean) => void
  ): void => {
    if (secondsRecorded >= secondsRecordedToForgetPreviousResumes) delete sequentialRecordingResumes[streamName]

    const resumesSoFar = sequentialRecordingResumes[streamName] ?? 0
    if (resumesSoFar >= maxSequentialRecordingResumes) {
      const keepsDropping = t`Video stream '${streamLabel}' keeps dropping, so Cockpit stopped recording it again on its own. The next recording has to be started by hand.`
      alertStore.pushAlert(new Alert(AlertLevel.Warning, keepsDropping))
      // This bout of flapping is over as far as Cockpit is concerned, so a recording started from here is given its
      // own budget rather than inheriting a spent one
      forgetRecordingResumes(streamName)
      reportStopAsFinal()
      return
    }
    sequentialRecordingResumes[streamName] = resumesSoFar + 1

    // The monitor of the take that was cut would otherwise warn about a recording that stopped growing
    clearInterval(recordingMonitors[streamName])
    delete recordingMonitors[streamName]

    const recordAgain = (): void => {
      startRecording(streamName)
        .then(() => {
          // startRecording reports its own refusals, so the stream is only announced back once a recorder attached
          if (!isRecording(streamName)) return
          openSnackbar({
            message: t`Video stream '${streamLabel}' is back. Recording continues in a new file.`,
            duration: secondsToShowRecordingResumeNotice * 1000,
            variant: 'success',
          })
        })
        .catch((error) => {
          openSnackbar({ message: t`Could not record '${streamLabel}' again: ${error}`, variant: 'error' })
        })
    }

    const recordIfReady = (): void => {
      if (isStreamReadyToRecord(streamName)) recordAgain()
    }

    // The last step of becoming ready is a track event, which no reactive source reports, so the track of whichever
    // session is current has to be listened to directly
    let followedTrack: MediaStreamTrack | undefined
    const stopFollowingTrack = (): void => {
      followedTrack?.removeEventListener('unmute', recordIfReady)
      followedTrack = undefined
    }
    const followTrackOfCurrentSession = (): void => {
      const track = activeStreams.value[streamName]?.mediaStream?.getVideoTracks()[0]
      if (track === followedTrack) return
      stopFollowingTrack()
      followedTrack = track
      track?.addEventListener('unmute', recordIfReady)
    }

    const stopWaiting = watch(
      [() => activeStreams.value[streamName]?.mediaStream, () => activeStreams.value[streamName]?.connected],
      () => {
        followTrackOfCurrentSession()
        recordIfReady()
      }
    )

    const giveUp = setTimeout(() => {
      // Says what the generic report below cannot: the recording that stopped is the one the drop message promised
      const stoppedWaiting = t`Video stream '${streamLabel}' did not come back within ${secondsToWaitForStreamToResumeRecording} seconds, so Cockpit stopped waiting to record it again.`
      alertStore.pushAlert(new Alert(AlertLevel.Warning, stoppedWaiting))
      forgetRecordingResumes(streamName)
      // Without the dialog: the stop was announced minutes ago, and a modal about it now interrupts the operator
      // over something they were already told
      reportStopAsFinal(false)
      // Nothing waits for the stream any more, so the guard that kept it alive for this wait is spent
      deactivateStreamIfUnused(streamName)
    }, secondsToWaitForStreamToResumeRecording * 1000)

    pendingRecordingResumes[streamName] = () => {
      stopWaiting()
      stopFollowingTrack()
      clearTimeout(giveUp)
    }

    // A recorder can also stop while its stream is still live, which no later write to the stream would report,
    // so the wait above would never end
    followTrackOfCurrentSession()
    if (isStreamReadyToRecord(streamName)) {
      recordAgain()
      return
    }

    // The snackbar is gone in seconds, so the alert is what is left to tell the operator later why a take of
    // theirs is split across two files
    const dropped = t`Video stream '${streamLabel}' dropped. The recording was saved, and a new one starts if the stream comes back within ${secondsToWaitForStreamToResumeRecording} seconds.`
    alertStore.pushAlert(new Alert(AlertLevel.Info, dropped))
    openSnackbar({ message: dropped, duration: secondsToShowRecordingResumeNotice * 1000, variant: 'info' })
  }

  /**
   * Stop recording the stream
   * @param {string} streamName - Name of the stream
   */
  const stopRecording = (streamName: string): void => {
    const streamLabel = streamDisplayName(streamName)
    // A stop the user asked for during an outage must not be undone by the resume that outage armed
    const wasWaitingToResume = isWaitingToResumeRecording(streamName)
    forgetRecordingResumes(streamName)
    recordingStartsWaitingForVideo.delete(streamName)

    // Stop the recording monitor so there's no risk of receiving alerts after the recording is stopped.
    console.info(`Stopping recording monitor for stream '${streamName}'.`)
    clearInterval(recordingMonitors[streamName])
    delete recordingMonitors[streamName]

    const streamData = getStreamData(streamName)

    // A failed recorder detaches itself, so a chunk arriving after that reaches here with nothing left to stop, and
    // reporting a successful stop would contradict the failure the user was just told about.
    if (streamData?.mediaRecorder === undefined) {
      console.debug(`No recorder attached to stream '${streamName}'. Nothing to stop.`)
      if (wasWaitingToResume) {
        alertStore.pushAlert(new Alert(AlertLevel.Success, t`Stopped waiting to record stream '${streamLabel}' again.`))
        // The wait cancelled above was the only thing holding this stream open, and no recorder will attach to it now
        deactivateStreamIfUnused(streamName)
      }
      return
    }

    const timeRecordingStart = streamData.timeRecordingStart
    const durationInSeconds = timeRecordingStart ? differenceInSeconds(new Date(), timeRecordingStart) : undefined
    eventTracker.capture('Video recording stop', { streamName, durationInSeconds })

    streamData.timeRecordingStart = undefined

    // A recorder that already stopped itself, on a dropped stream or a failed chunk, throws on a second stop, and
    // nothing here stopped the recording it is finishing, so no success is reported for it either.
    if (streamData.mediaRecorder.state === 'inactive') {
      console.debug(`Recorder of stream '${streamName}' had already stopped on its own. Nothing to stop.`)
      return
    }

    streamData.mediaRecorder.stop()

    alertStore.pushAlert(new Alert(AlertLevel.Success, t`Stopped recording stream ${streamLabel}.`))
  }

  const getVideoThumbnail = async (videoFileNameOrHash: string, isProcessed: boolean): Promise<Blob | null> => {
    const db = isProcessed ? videoStorage : tempVideoStorage
    const thumbnail = await db.getItem(videoThumbnailFilename(videoFileNameOrHash))
    return thumbnail || null
  }

  /**
   * Wait for a stream that is still connecting, such as one just switched to, to be ready for a recording to start on it
   * @param {string} streamName - Name of the stream
   * @returns {Promise<boolean>} True once the stream is ready, false if the wait timed out, a stop cancelled it, or
   * another start is already waiting on the stream
   */
  const waitForStreamReadyToRecord = async (streamName: string): Promise<boolean> => {
    const streamLabel = streamDisplayName(streamName)
    // Before the repeated-start check too, so a second press is answered rather than dropped without a word
    const waitingMsg = t`Recording of '${streamLabel}' starts once its video arrives...`
    openSnackbar({ message: waitingMsg, duration: secondsToShowWaitForVideoNotice * 1000, variant: 'info' })
    if (recordingStartsWaitingForVideo.has(streamName)) return false

    recordingStartsWaitingForVideo.add(streamName)
    // Polled, as the track unmuting that completes the readiness is reported by no reactive source
    const deadline = Date.now() + secondsToWaitForVideoToStartRecording * 1000
    while (recordingStartsWaitingForVideo.has(streamName) && !isStreamReadyToRecord(streamName)) {
      if (Date.now() > deadline) break
      await sleep(100)
    }

    // A stop during the wait already took the stream out of the set, and nothing should start after it
    const wasCancelled = !recordingStartsWaitingForVideo.delete(streamName)
    if (!wasCancelled && isStreamReadyToRecord(streamName)) return true

    if (!wasCancelled) {
      alertStore.pushAlert(new Alert(AlertLevel.Error, t`Stream '${streamLabel}' did not start sending video.`))
      // Streams time out together, and a dialog naming one would replace the dialog of the one before it
      const msg = t`A video stream did not start sending video, so it was not recorded. Check its connection.`
      showDialog({ message: msg, variant: 'error' })
    }
    // Only the wait was holding a stream nothing shows, and no recorder is going to attach to it now
    deactivateStreamIfUnused(streamName)
    return false
  }

  /**
   * Start recording the stream
   * @param {string} streamName - Name of the stream
   */
  const startRecording = async (streamName: string): Promise<void> => {
    eventTracker.capture('Video recording start', { streamName: streamName })

    if (namesAvailableStreams.value.isEmpty()) {
      showDialog({ message: t`No streams available.`, variant: 'error' })
      return
    }

    const hadToWaitForVideo = !isStreamReadyToRecord(streamName)
    if (hadToWaitForVideo && !(await waitForStreamReadyToRecord(streamName))) return

    const streamData = getStreamData(streamName)!

    // Below the guards above, so that only a start that goes on to attach a recorder takes over a wait for the
    // stream, rather than one that is about to bail leaving nothing recording
    cancelRecordingResume(streamName)

    await sleep(100)

    // Generate a unique recording hash
    let recordingHash = ''
    let refreshHash = true
    const namesCurrentChunksOnDB = await tempVideoStorage.keys()
    while (refreshHash) {
      recordingHash = uuid().slice(0, 8)
      const hashOnDB = namesCurrentChunksOnDB.some((chunkName) => chunkName.includes(recordingHash))
      const hashOnRegistry = unprocessedVideos.value[recordingHash] !== undefined
      refreshHash = hashOnDB || hashOnRegistry
    }

    // A second recorder on the same stream detaches the first without stopping it, leaving it writing chunks
    // for a recording nothing can finish, so a stream already being recorded takes no new recorder.
    // Checked below the last await, as nothing can attach one between here and where this start attaches its own.
    if (streamData.mediaRecorder !== undefined && streamData.mediaRecorder.state !== 'inactive') {
      console.warn(`Stream '${streamDisplayName(streamName)}' is already being recorded. Ignoring the request.`)
      return
    }

    const safeMissionName = sanitizeFilenameComponent(missionStore.missionName) || 'Cockpit'
    const timeRecordingStart = new Date()
    const fileName = videoFilename(recordingHash, timeRecordingStart, safeMissionName)

    const recorder = new MediaRecorder(streamData.mediaStream!)
    const recorderIsStillAttached = (): boolean => activeStreams.value[streamName]?.mediaRecorder === recorder

    // Registered before starting, as a recorder can fail on the very first frame it is handed
    recorder.onerror = (event) => {
      const error: DOMException | undefined = (event as ErrorEvent).error
      console.error(`Recorder of stream '${streamName}' failed: ${error?.message ?? 'unknown error'}`)
      reportUnexpectedStop()

      // Vue does not proxy a MediaRecorder, so clearing the start time here is what drops the interface out of the
      // recording state, and detaching the recorder is what drops it out of the finalizing one.
      activeStreams.value[streamName]!.timeRecordingStart = undefined
      activeStreams.value[streamName]!.mediaRecorder = undefined
    }

    const videoTrack = streamData.mediaStream!.getVideoTracks()[0]
    const vWidth = videoTrack.getSettings().width || 1920
    const vHeight = videoTrack.getSettings().height || 1080

    // Register the video as unprocessed so we can recover latter if needed
    const videoInfo: UnprocessedVideoInfo = {
      dateStart: timeRecordingStart,
      dateLastRecordingUpdate: timeRecordingStart,
      dateFinish: undefined,
      dateLastProcessingUpdate: undefined,
      fileName,
      vWidth,
      vHeight,
      lastKnownFileSize: 0,
      lastKnownNumberOfChunks: 0,
    }
    unprocessedVideos.value = { ...unprocessedVideos.value, ...{ [recordingHash]: videoInfo } }

    // On Electron, we can get the size of the video output file in real time
    // This is useful to detect if the output file is growing, which is an indication that the recording is still ongoing.
    // On Web, we can only know if the number of chunks is growing, which is an indication that the recording is still ongoing.
    // We also need to clear the interval if it already exists, to avoid multiple intervals running at the same time.
    clearInterval(recordingMonitors[streamName])
    delete recordingMonitors[streamName]
    // The internal name, since the external id of an RTSP stream is its URL, credentials included, and these warnings
    // are both shown to the user and written to the logs they share with us.
    const streamLabel = streamDisplayName(streamName)

    // Shared by the two ways a recording ends without anyone asking, a failed recorder and a lost video connection
    const reportUnexpectedStop = (interruptWithDialog = true): void => {
      const footageKept = t`The video recorded until then was kept and is available in the Video Library.`
      alertStore.pushAlert(
        new Alert(AlertLevel.Error, t`Recording of stream '${streamLabel}' stopped unexpectedly. ${footageKept}`)
      )

      // One lost link stops every recording it was serving, and a dialog naming a stream would replace the dialog of
      // the stream before it, so the streams are named in the alerts above and the dialog stays the same for all
      if (interruptWithDialog) {
        showDialog({ message: t`A recording stopped unexpectedly. ${footageKept}`, variant: 'error' })
      }

      // The recording is over, so the monitor would otherwise nag about a file that stopped growing
      clearInterval(recordingMonitors[streamName])
      delete recordingMonitors[streamName]
    }

    if (window.electronAPI) {
      console.info(`Starting electron recording monitor for stream '${streamName}'.`)
      recordingMonitors[streamName] = setInterval(async () => {
        // Check if the stream is still recording before proceeding with checks
        if (!activeStreams.value[streamName] || !activeStreams.value[streamName]!.mediaRecorder) {
          const msg = t`Recording for stream '${streamLabel}' has stopped. Stopping health monitor for this stream.`
          showDialog({ message: msg, variant: 'warning' })
          clearInterval(recordingMonitors[streamName])
          delete recordingMonitors[streamName]
          return
        }
        const fileStats = await window.electronAPI?.getFileStats(fileName, ['videos'])
        if (!fileStats || !fileStats.exists) {
          showRecordingHealthDialog(
            t`Cockpit cannot find the file for the recording of stream '${streamLabel}', which means the recording may be lost. We recommend stopping it and starting a new one.`,
            true
          )
          return
        }
        const lastKnownFileSize = unprocessedVideos.value[recordingHash].lastKnownFileSize
        if (fileStats.size! <= lastKnownFileSize!) {
          showRecordingHealthDialog(
            t`The video output file for stream '${streamLabel}' is not growing. This can indicate a problem with the recording.`
          )
          return
        }
        unprocessedVideos.value[recordingHash].lastKnownFileSize = fileStats.size
        console.debug(`Size of video output file for stream '${streamName}' growed to ${fileStats.size} bytes.`)
      }, 15000)
    } else {
      console.info(`Starting web recording monitor for stream '${streamName}'.`)
      recordingMonitors[streamName] = setInterval(async () => {
        // Check if the stream is still recording before proceeding with checks
        if (!activeStreams.value[streamName] || !activeStreams.value[streamName]!.mediaRecorder) {
          const msg = t`Recording for stream '${streamLabel}' has stopped. Stopping health monitor for this stream.`
          showDialog({ message: msg, variant: 'warning' })
          clearInterval(recordingMonitors[streamName])
          delete recordingMonitors[streamName]
          return
        }
        // @ts-ignore: localForage is not defined on the StorageDB interface
        const numberOfChunks = await tempVideoStorage.localForage.length()
        const lastKnownNumberOfChunks = unprocessedVideos.value[recordingHash].lastKnownNumberOfChunks
        if (numberOfChunks <= lastKnownNumberOfChunks!) {
          showRecordingHealthDialog(
            `The number of video chunks for stream '${streamLabel}' is not growing. This can indicate a problem with the recording.`
          )
          return
        }
        unprocessedVideos.value[recordingHash].lastKnownNumberOfChunks = numberOfChunks
        console.debug(`Number of video chunks for stream '${streamName}' growed to ${numberOfChunks}.`)
      }, 15000)
    }

    recorder.start(1000)

    // The stream becomes busy at this single point, with a recorder already running, so nothing that throws on the way
    // here can leave it marked as recording or as still being saved.
    activeStreams.value[streamName]!.mediaRecorder = recorder
    activeStreams.value[streamName]!.timeRecordingStart = timeRecordingStart

    // Initialize live processor if enabled and on Electron
    if (enableLiveProcessing.value && window.electronAPI) {
      try {
        const liveProcessor = new LiveVideoProcessor(recordingHash, fileName, keepRawVideoChunksAsBackup.value)
        await liveProcessor.startProcessing()
        liveProcessors.value[recordingHash] = liveProcessor

        console.debug(`Live processing started for ${recordingHash}`)
      } catch (error) {
        // Stop recording and release all resources tied to the stream (WebRTC/go2rtc, tracks, recorder)
        teardownStreamResources(streamName, `Live processing failed to start for external stream '${streamName}'`)

        // Stop live processing if it's running
        if (liveProcessors.value[recordingHash]) {
          delete liveProcessors.value[recordingHash]
        }

        throw new Error(`Failed to start live processing for recording '${recordingHash}': ${error}`)
      }
    }
    let losingChunksWarningIssued = false
    const unsavedChunkAlerts: { [key in string]: ReturnType<typeof setTimeout> } = {}

    const warnAboutChunkLoss = (): void => {
      const chunkLossWarningMsg = `A part of your video recording could not be saved.
        This usually happens when the device's storage is full or the performance is low.
        We recommend stopping the recording and trying again, as the video may be incomplete or corrupted
        on several parts.`
      const sequentialChunksLossMessage = t`Warning: Several video chunks could not be saved. The video recording may be impacted.`
      const fivePercentChunksLossMessage = t`Warning: More than 5% of the video chunks could not be saved. The video recording may be impacted.`

      console.error(chunkLossWarningMsg)

      openSnackbar({
        message: t`Oops, looks like a video chunk could not be saved. Retrying...`,
        duration: 2000,
        variant: 'info',
        closeButton: false,
      })

      sequentialLostChunks++
      totalLostChunks++

      // Check for 5 or more sequential lost chunks
      if (sequentialLostChunks >= 5 && losingChunksWarningIssued === false) {
        showDialog({
          message: sequentialChunksLossMessage,
          variant: 'error',
        })
        sequentialLostChunks = 0
        losingChunksWarningIssued = true
      }

      // Check if more than 5% of total video chunks are lost
      const lostChunkPercentage = (totalLostChunks / totalChunks) * 100
      if (totalChunks > 10 && lostChunkPercentage > 5 && losingChunksWarningIssued === false) {
        showDialog({
          message: fivePercentChunksLossMessage,
          variant: 'error',
        })
        losingChunksWarningIssued = true
      }
    }

    Object.keys(unsavedChunkAlerts).forEach((key) => {
      clearTimeout(unsavedChunkAlerts[key])
      delete unsavedChunkAlerts[key]
    })

    let sequentialLostChunks = 0
    let totalChunks = 0
    let totalLostChunks = 0
    let unexpectedProcessorErrorWarned = false

    // The recorder hands over its last chunk right before it stops, and finalizing the video before that chunk reaches
    // the live processor drops the end of the recording
    const chunksInFlight = new Set<Promise<void>>()

    let chunksCount = -1
    const handleChunk = async (e: BlobEvent): Promise<void> => {
      chunksCount++
      totalChunks++
      const chunkName = videoChunkName(recordingHash, chunksCount)

      try {
        await tempVideoStorage.setItem(chunkName, e.data)
        sequentialLostChunks = 0
      } catch {
        if (chunksCount === 0) {
          const msg = t`Failed to initiate recording. First chunk was lost. Try again.`
          showDialog({ message: msg, variant: 'error' })
          alertStore.pushAlert(new Alert(AlertLevel.Error, msg))
          if (recorderIsStillAttached()) stopRecording(streamName)
        }

        sequentialLostChunks++
        totalLostChunks++

        warnAboutChunkLoss()
        return
      }

      // Send chunk to live processor if active
      const processor = liveProcessors.value[recordingHash]
      if (processor && e.data.size > 0) {
        try {
          await processor.addChunk(e.data, chunksCount)
        } catch (error) {
          if (error instanceof LiveVideoProcessorChunkAppendingError) {
            if (!isRecording(streamName)) {
              // eslint-disable-next-line
              console.warn(`Failed to add chunk ${chunksCount} to live video processor but stream ${streamName} was already not recording. This usually happens when stopping the recording, so it's expected and should not be a problem.`)
              return
            }
            const msg = t`Failed to add chunk ${chunksCount} to live processor: ${error.message}`
            openSnackbar({ message: msg, variant: 'error' })
          } else if (error instanceof LiveVideoProcessorInitializationError) {
            const msg = t`Failed to initialize live processor for stream ${streamLabel}: ${error.message}`
            showDialog({ message: msg, variant: 'error' })
            alertStore.pushAlert(new Alert(AlertLevel.Error, msg))
            if (recorderIsStillAttached()) stopRecording(streamName)
          } else {
            console.warn(`Unexpected live-processor error on chunk ${chunksCount} for stream ${streamName}:`, error)
            if (!unexpectedProcessorErrorWarned) {
              unexpectedProcessorErrorWarned = true
              openSnackbar({
                message: t`Something went wrong while assembling the recorded video. Recording is still running; the saved file may be incomplete.`,
                variant: 'error',
              })
            }
          }
        }
      }

      const updatedInfo = unprocessedVideos.value[recordingHash]
      updatedInfo.dateLastRecordingUpdate = new Date()
      unprocessedVideos.value = { ...unprocessedVideos.value, ...{ [recordingHash]: updatedInfo } }

      // If the chunk was saved, remove it from the unsaved list
      clearTimeout(unsavedChunkAlerts[chunkName])
      delete unsavedChunkAlerts[chunkName]
    }

    recorder.ondataavailable = async (e) => {
      const handling = handleChunk(e)
      chunksInFlight.add(handling)
      try {
        await handling
      } finally {
        chunksInFlight.delete(handling)
      }
    }

    recorder.onstop = async () => {
      // Every way a recording ends reaches onstop (Stop button, stream teardown, dropped link), so mirror the stop
      // here rather than in stopRecording, otherwise the vehicle keeps recording and mirroring stays wedged off.
      broadcastRecordingStop(streamName)

      // Only a stop nobody asked for still has its start time set, as both the Stop button and the error handler
      // clear it before the recorder gets here
      const startedAt = recorderIsStillAttached() ? activeStreams.value[streamName]!.timeRecordingStart : undefined
      if (startedAt !== undefined) {
        const secondsRecorded = differenceInSeconds(new Date(), startedAt)
        resumeRecordingWhenStreamReturns(streamName, streamLabel, secondsRecorded, reportUnexpectedStop)
      }

      // A recording that ended on its own leaves the recording state here, so no consumer waits on the finalization
      // below, which takes as long as the video processing and the telemetry overlay need.
      if (recorderIsStillAttached()) activeStreams.value[streamName]!.timeRecordingStart = undefined

      const info = unprocessedVideos.value[recordingHash]
      if (!info) {
        const errorMessage = t`Failed to generate telemetry overlay: recording metadata for '${recordingHash}' not found.`
        openSnackbar({ message: errorMessage, variant: 'error' })
        delete liveProcessors.value[recordingHash]
        if (recorderIsStillAttached()) {
          activeStreams.value[streamName]!.mediaRecorder = undefined
        }
        return
      }

      // Register that the recording finished
      info.dateFinish = new Date()
      unprocessedVideos.value = { ...unprocessedVideos.value, ...{ [recordingHash]: info } }

      await Promise.race([Promise.allSettled(chunksInFlight), sleep(secondsToWaitForLastChunks * 1000)])

      // Finalize live processing if active (Electron only)
      const processor = liveProcessors.value[recordingHash]
      if (processor) {
        try {
          await processor.stopProcessing()
          openSnackbar({
            message: t`Video processing completed.`,
            duration: 2000,
            variant: 'success',
            closeButton: false,
          })
        } catch (error) {
          console.error('Failed to process video:', error)
          alertStore.pushAlert(new Alert(AlertLevel.Error, t`Failed to process video for stream ${streamLabel}.`))
        } finally {
          delete liveProcessors.value[recordingHash]
        }
      }

      // Generate telemetry overlay after video processing is complete
      try {
        await generateTelemetryOverlay(recordingHash)
      } catch (telemetryError) {
        openSnackbar({ message: t`Failed to generate telemetry overlay: ${telemetryError}`, variant: 'error' })
      }

      if (activeStreams.value[streamName]) {
        // The error handler detaches a failed recorder right away, so by now the slot can already hold a newer
        // recorder that is still running. Only the recorder that stopped may clear it.
        if (recorderIsStillAttached()) {
          activeStreams.value[streamName]!.mediaRecorder = undefined
        }
        // The recording guard may have kept this stream alive after its last consumer left (e.g. the recorder
        // widget was unmounted mid-recording); now that recording is done, release it if nothing needs it.
        deactivateStreamIfUnused(streamName)
      } else {
        console.warn(`Stream '${streamName}' was removed during video processing finalization.`)
      }
    }

    // Mirror only after the recorder and its handlers are fully set up, so a start that throws (e.g. live-processing
    // init failing) never leaves the stream marked as mirrored.
    broadcastRecordingStart(streamName)

    alertStore.pushAlert(new Alert(AlertLevel.Success, t`Started recording stream ${streamLabel}.`))
    // Closes the wait the operator was told about, which the alert above does not show on its own
    if (hadToWaitForVideo) {
      const arrivedMsg = t`Video of '${streamLabel}' arrived. Recording started.`
      openSnackbar({ message: arrivedMsg, duration: secondsToShowWaitForVideoNotice * 1000, variant: 'success' })
    }
  }

  // Used to discard a file from the video recovery database
  const discardProcessedFilesFromVideoDB = async (fileNames: string[]): Promise<void> => {
    console.debug(`Discarding files from the video recovery database: ${fileNames.join(', ')}`)
    for (const filename of fileNames) {
      await videoStorage.removeItem(filename)
    }
  }

  const createZipAndDownload = async (
    files: FilesToZip[],
    zipFilename: string,
    progressCallback?: DownloadProgressCallback
  ): Promise<void> => {
    const zipWriter = new ZipWriter(new BlobWriter('application/zip'), { level: 0 })
    const zipAddingPromises = files.map(({ file, lastModDate }) => {
      zipWriter.add(file.filename, new BlobReader(file.blob), {
        lastModDate: lastModDate,
        onprogress: progressCallback,
      })
    })
    Promise.all(zipAddingPromises)
    const blob = await zipWriter.close()
    saveAs(blob, zipFilename)
  }

  const isVideoFilename = (filename: string): boolean => {
    for (const ext of Object.values(VideoExtensionContainer)) {
      if (filename.endsWith(ext)) return true
    }
    return false
  }

  const openVideoSettings = (): void => {
    logUserAction('Opened the video settings from a video streaming warning')
    closeDialog()
    goToMenuPage(SubMenuComponentName.SettingsVideo)
  }

  const dismissVideoStreamingWarning = (): void => {
    logUserAction('Dismissed a video streaming warning')
    closeDialog()
  }

  // The settings the warnings are about are what they exist to offer, so that action carries the committing fill both
  // of them use.
  const videoStreamingWarningActions = [
    { text: t`Close`, action: dismissVideoStreamingWarning },
    { text: t`Open video settings`, class: 'bg-[#FFFFFF33] text-white', action: openVideoSettings },
  ]

  const issueSelectedIpNotAvailableWarning = (): void => {
    showDialog({
      maxWidth: 600,
      title: t`All available video stream IPs are being blocked`,
      message: [
        t`Cockpit detected that none of the IPs that are streaming video from your server are in the allowed list. This will lead to no video being streamed.`,
        t`This can happen if you changed your network or the IP of your vehicle.`,
        t`To solve this problem, please open the video settings and clear the selected IPs. Then, select an available IP from the list.`,
      ],
      variant: 'warning',
      actions: videoStreamingWarningActions,
    })
  }

  const issueAllowedIpsUnreachableWarning = (): void => {
    const allowedIps = availableIceIps.value.filter((ip) => allowedIceIps.value.includes(ip)).join(', ')
    showDialog({
      maxWidth: 600,
      title: t`Video could not connect through the allowed IP addresses`,
      message: [
        t`The vehicle is streaming video on the allowed IP addresses (${allowedIps}), but Cockpit could not connect through any of them from this computer. This will lead to no video being streamed.`,
        t`This can happen if you changed your network or the IP of your vehicle.`,
        t`To solve this problem, please open the video settings and select a different IP address from the list, one this computer can reach, or check the network route to the addresses above.`,
        // Over an IP the address Cockpit is connected to is already tried as a fallback
        ...(fallbackIceIps.value.isEmpty()
          ? [
              t`When Cockpit is connected to the vehicle by name (like blueos-avahi.local) instead of by IP address, it cannot fall back to the address it is connected to, so connect by IP address or edit the allowed IP addresses on this computer.`,
            ]
          : []),
      ],
      variant: 'warning',
      actions: videoStreamingWarningActions,
    })
  }

  const issueNoIpSelectedWarning = (): void => {
    showDialog({
      maxWidth: 600,
      title: t`Video being routed from multiple IPs`,
      message: [
        t`Cockpit detected that the video streams are being routed from multiple IPs. This often leads to video stuttering, especially if one of the IPs is from a non-wired connection.`,
        t`To prevent issues and achieve an optimal streaming experience, please open the video settings and select the IP address that should be used for the video streaming.`,
      ],
      variant: 'warning',
      actions: videoStreamingWarningActions,
    })
  }

  const offerVideoStreamingWarning = (message: string, showDetails: () => void): number => {
    return openSnackbar({
      message,
      variant: 'warning',
      persistent: true,
      action: { label: t`Details`, handler: showDetails },
    })
  }

  if (enableAutoIceIpFetch.value) {
    // Routine to make sure the user has chosen the allowed ICE candidate IPs, so the stream works as expected
    let noIpSelectedWarningIssued = false
    let selectedIpNotAvailableWarningIssued = false
    const iceIpCheckInterval = setInterval(async (): Promise<void> => {
      // Pass if there are no available IPs yet
      if (availableIceIps.value.isEmpty()) return

      if (!allowedIceIps.value.isEmpty()) {
        // If the user has selected IPs, but none of them are available, warn about it, since no video will be streamed.
        // Otherwise, if IPs are selected and available, clear the check routine.
        const availableSelectedIps = availableIceIps.value.filter(
          (ip) => allowedIceIps.value.includes(ip) || fallbackIceIps.value.includes(ip)
        )
        if (availableSelectedIps.isEmpty() && !selectedIpNotAvailableWarningIssued) {
          offerVideoStreamingWarning(
            t`None of the allowed IPs are streaming video, so no video will be shown.`,
            issueSelectedIpNotAvailableWarning
          )
          selectedIpNotAvailableWarningIssued = true
        }
        // Until the vehicle is identified the list in effect can be the previous one's, so the check goes on
        if (mainVehicleStore.currentlyConnectedVehicleId !== undefined) clearInterval(iceIpCheckInterval)
      }

      // If the user has not selected any IPs and there's more than one IP candidate available, try getting information
      // about them from BlueOS. If that fails, send a warning an clear the check routine.
      if (allowedIceIps.value.isEmpty() && availableIceIps.value.length >= 1) {
        // Wait for the vehicle to be identified, so the routes fetched are kept under its own id
        if (mainVehicleStore.currentlyConnectedVehicleId === undefined) return
        // Try to select the IP automatically if it's a wired connection (based on BlueOS data).
        let currentlyOnWirelessConnection = false
        try {
          const ipsInfo = await getIpsInformationFromVehicle(globalAddress)
          const newAllowedIps: string[] = []
          ipsInfo.forEach((ipInfo) => {
            const isIceIp = availableIceIps.value.includes(ipInfo.ipv4Address)
            const alreadyAllowedIp = [...allowedIceIps.value, ...newAllowedIps].includes(ipInfo.ipv4Address)
            const isTethered = isTetheredInterfaceType(ipInfo.interfaceType)
            if (globalAddress === ipInfo.ipv4Address && !isTethered) {
              currentlyOnWirelessConnection = true
            }
            if (!isTethered || alreadyAllowedIp || !isIceIp) return
            newAllowedIps.push(ipInfo.ipv4Address)
          })
          // A computer that reaches the vehicle over another link may not reach its tether at all, so it keeps every route
          if (!currentlyOnWirelessConnection) {
            newAllowedIps.forEach((ip) =>
              console.info(`Adding the wired address '${ip}' to the list of allowed ICE IPs.`)
            )
            allowedIceIps.value = newAllowedIps
          }
          if (!allowedIceIps.value.isEmpty()) {
            openSnackbar({
              message: t`Preferred video stream routes fetched from BlueOS.`,
              variant: 'success',
              duration: 5000,
            })
          }
        } catch (error) {
          console.error('Failed to get IP information from the vehicle:', error)
        }

        // If the system was still not able to populate the allowed IPs list yet, warn the user.
        // Otherwise, clear the check routine.
        if (allowedIceIps.value.isEmpty() && !noIpSelectedWarningIssued && !currentlyOnWirelessConnection) {
          offerVideoStreamingWarning(
            t`Video is coming from multiple IPs, which can make it stutter.`,
            issueNoIpSelectedWarning
          )
          noIpSelectedWarningIssued = true
        }
        clearInterval(iceIpCheckInterval)
      }
    }, 5000)
  }

  // Video recording actions
  // From the map directly, as isRecording would activate every stream it is asked about just to say it is not recording
  const isRecordingOrAboutTo = (streamName: string): boolean => {
    return (
      activeStreams.value[streamName]?.timeRecordingStart !== undefined ||
      isWaitingToResumeRecording(streamName) ||
      recordingStartsWaitingForVideo.has(streamName)
    )
  }

  const startRecordingAllStreams = async (): Promise<void> => {
    const streamsToStart: string[] = []
    const streamsWaitingForVideo: string[] = []
    // RTSP and UDP are Standalone-only, yet their streams reach Lite through the synced correspondency list, and
    // would only hold the batch for the whole wait before failing
    const isRecordable = (streamName: string): boolean => isElectron() || getStreamProtocol(streamName) === 'webrtc'

    namesAvailableStreams.value.filter(isRecordable).forEach((streamName) => {
      // A stream waiting out an outage is already going to be recorded, and starting it now would only fail on its
      // released media stream
      if (isWaitingToResumeRecording(streamName)) {
        streamsWaitingForVideo.push(streamName)
      } else if (!isRecordingOrAboutTo(streamName)) {
        streamsToStart.push(streamName)
      }
    })

    if (!streamsWaitingForVideo.isEmpty()) {
      // The internal names, since the external id of an RTSP stream is its URL, credentials included
      const waitingLabels = streamsWaitingForVideo.map(streamDisplayName).join(', ')
      const waiting = t`Recording of ${waitingLabels} starts again when the video comes back.`
      alertStore.pushAlert(new Alert(AlertLevel.Info, waiting))
    }

    if (streamsToStart.isEmpty()) {
      // A stream waiting for its video is neither started here nor unavailable, and is already reported above
      if (!streamsWaitingForVideo.isEmpty()) return
      if (namesAvailableStreams.value.some(isRecordingOrAboutTo)) {
        alertStore.pushAlert(new Alert(AlertLevel.Info, t`All streams are already being recorded.`))
        return
      }
      alertStore.pushAlert(new Alert(AlertLevel.Error, t`No streams available to be recorded.`))
      return
    }

    // startRecording reports its own refusals, and a stop can cancel a start that is waiting, so what started is
    // read from the streams rather than from the starts that returned. From the map directly, as isRecording would
    // activate again a stream a timed-out start just released.
    await Promise.allSettled(streamsToStart.map((streamName) => startRecording(streamName)))
    const streamsThatStarted = streamsToStart.filter(
      (name) => activeStreams.value[name]?.timeRecordingStart !== undefined
    )
    if (streamsThatStarted.isEmpty()) return

    const streamLabels = streamsThatStarted.map(streamDisplayName).join(', ')
    const count = streamsThatStarted.length
    const msg = ngettext(
      msgid`Started recording all ${count} stream: ${streamLabels}.`,
      `Started recording all ${count} streams: ${streamLabels}.`,
      count
    )
    alertStore.pushAlert(new Alert(AlertLevel.Success, msg))
  }

  const stopRecordingAllStreams = (): void => {
    const streamsThatStopped: string[] = []

    namesAvailableStreams.value.forEach((streamName) => {
      // A stream waiting out an outage counts as recording here, or the stop leaves the wait to start a recording
      // moments after the user asked for everything to stop
      if (isRecordingOrAboutTo(streamName)) {
        stopRecording(streamName)
        streamsThatStopped.push(streamName)
      }
    })

    if (streamsThatStopped.isEmpty()) {
      alertStore.pushAlert(new Alert(AlertLevel.Error, t`No streams were being recorded.`))
      return
    }
    const streamLabels = streamsThatStopped.map(streamDisplayName).join(', ')
    const count = streamsThatStopped.length
    const msg = ngettext(
      msgid`Stopped recording all ${count} stream: ${streamLabels}.`,
      `Stopped recording all ${count} streams: ${streamLabels}.`,
      count
    )
    alertStore.pushAlert(new Alert(AlertLevel.Success, msg))
  }

  const toggleRecordingAllStreams = (): void => {
    // Read from the streams rather than kept as a flag, which a recording started or stopped elsewhere, or a start
    // refused by its stream, would leave stale for the next press
    if (namesAvailableStreams.value.some(isRecordingOrAboutTo)) {
      stopRecordingAllStreams()
    } else {
      startRecordingAllStreams()
    }
  }

  const renameStreamInternalNameById = (streamID: string, newInternalName: string): void => {
    // Check if the new internal name is already taken
    const isNameTaken = streamsCorrespondency.value.some((stream) => stream.name === newInternalName)
    if (isNameTaken) {
      throw new Error(`The internal name '${newInternalName}' is already taken.`)
    }

    const streamCorr = streamsCorrespondency.value.find((stream) => stream.externalId === streamID)

    if (streamCorr) {
      streamCorr.name = newInternalName
      lastRenamedStreamName.value = newInternalName
    } else {
      throw new Error(`Stream with ID '${streamID}' not found.`)
    }
  }

  const deleteStreamCorrespondency = (externalId: string): void => {
    const streamIndex = streamsCorrespondency.value.findIndex((stream) => stream.externalId === externalId)

    if (streamIndex !== -1) {
      const stream = streamsCorrespondency.value[streamIndex]

      // Add to ignored list and clear user-restored status so auto-ignore can re-apply
      if (!persistedIgnoredStreamExternalIds.value.includes(externalId)) {
        persistedIgnoredStreamExternalIds.value = [...persistedIgnoredStreamExternalIds.value, externalId]
      }
      if (!userIgnoredStreamIds.value.includes(externalId)) {
        userIgnoredStreamIds.value = [...userIgnoredStreamIds.value, externalId]
      }
      userRestoredStreamIds.value = userRestoredStreamIds.value.filter((id) => id !== externalId)

      // Remove from correspondency list
      streamsCorrespondency.value.splice(streamIndex, 1)

      // Clean up all resources for the stream, and any consumer bookkeeping tied to it
      streamConsumers.delete(externalId)
      go2rtcActivationBackoff.forget(externalId)
      if (activeStreams.value[externalId]) {
        teardownStreamResources(externalId, `External stream '${externalId}' was ignored by user`)
      }

      openSnackbar({ variant: 'success', message: t`Stream '${stream.name}' deleted and added to ignored list.` })
    } else {
      openSnackbar({ variant: 'warning', message: t`Stream with external ID '${externalId}' not found.` })
    }
  }

  const restoreIgnoredStream = (externalId: string): void => {
    const ignoredIndex = persistedIgnoredStreamExternalIds.value.indexOf(externalId)

    if (ignoredIndex !== -1) {
      const protocol = protocolFromExternalId(externalId)
      // Nothing rediscovers a UDP stream, but its id fully describes it, so it can be rebuilt from scratch. Before
      // the lists below are touched, as a stream that could not be brought back has to stay ignored.
      if (protocol === 'rtp') {
        const rtpConfig = parseRtpUrl(externalId)!
        try {
          addRtpStreamCorrespondency(rtpConfig)
        } catch (error) {
          const { port } = rtpConfig
          const reason = messageFromError(error)
          openSnackbar({
            variant: 'error',
            message: t`Could not restore the UDP video stream on port ${port}: ${reason}`,
          })
          return
        }
      }

      // Remove from ignored list
      persistedIgnoredStreamExternalIds.value.splice(ignoredIndex, 1)
      userIgnoredStreamIds.value = userIgnoredStreamIds.value.filter((id) => id !== externalId)

      // Track that the user explicitly restored this stream so auto-ignore won't re-ignore it
      if (!userRestoredStreamIds.value.includes(externalId)) {
        userRestoredStreamIds.value = [...userRestoredStreamIds.value, externalId]
      }

      if (protocol === 'rtsp') {
        initializeRtspStreamsCorrespondency()
      } else if (protocol === 'rtp') {
        // Already back in the list
      } else if (namesAvailableStreams.value.includes(externalId)) {
        initializeStreamsCorrespondency()
      } else {
        openSnackbar({ variant: 'warning', message: t`Stream '${externalId}' not available anymore.` })
      }

      openSnackbar({ variant: 'success', message: t`Stream '${externalId}' restored from ignored list.` })
    } else {
      openSnackbar({ variant: 'warning', message: t`Stream with external ID '${externalId}' not on ignored list.` })
    }
  }

  /**
   * Add a new RTSP stream to the correspondency list (Electron/standalone only)
   * @param {string} rtspUrl - Full RTSP URL
   * @returns {VideoStreamCorrespondency} The created correspondency entry
   */
  const addRtspStreamCorrespondency = (rtspUrl: string): VideoStreamCorrespondency => {
    if (!window.electronAPI) {
      throw new Error('RTSP streams are only available in Cockpit standalone.')
    }

    let parsedUrl: URL
    try {
      parsedUrl = new URL(rtspUrl)
    } catch {
      throw new Error('Invalid RTSP URL.')
    }

    if (!['rtsp:', 'rtsps:'].includes(parsedUrl.protocol)) {
      throw new Error('RTSP URL must start with rtsp:// or rtsps://')
    }

    const normalizedRtspUrl = rtspUrl.trim()
    const duplicate = streamsCorrespondency.value.find((stream) => stream.rtspUrl === normalizedRtspUrl)
    if (duplicate) {
      throw new Error('This RTSP URL is already added.')
    }

    const existingInternalNames = streamsCorrespondency.value.map((corr) => corr.name)
    const internalName = uniqueInternalName(rtspBaseName(normalizedRtspUrl), existingInternalNames)

    const newCorrespondency: VideoStreamCorrespondency = {
      name: internalName,
      externalId: normalizedRtspUrl,
      protocol: 'rtsp',
      rtspUrl: normalizedRtspUrl,
    }
    streamsCorrespondency.value = [...streamsCorrespondency.value, newCorrespondency]
    return newCorrespondency
  }

  /**
   * Add a new raw RTP over UDP stream to the correspondency list (Electron/standalone only)
   * @param {RtpSourceConfig} config - Port to listen on, and the codec to expect there
   * @returns {VideoStreamCorrespondency} The created correspondency entry
   */
  const addRtpStreamCorrespondency = (config: RtpSourceConfig): VideoStreamCorrespondency => {
    if (!window.electronAPI) {
      throw new Error(t`UDP video streams are only available in Cockpit Standalone.`)
    }

    const configError = rtpConfigError(config)
    if (configError) {
      throw new Error(configError)
    }

    // Two listeners on one port would fight over the socket
    const { port } = config
    const conflict = streamsCorrespondency.value.find((stream) => {
      return stream.protocol === 'rtp' && parseRtpUrl(stream.externalId)?.port === port
    })
    if (conflict) {
      const conflictName = conflict.name
      throw new Error(t`Port ${port} is already used by '${conflictName}'.`)
    }

    const existingInternalNames = streamsCorrespondency.value.map((corr) => corr.name)
    const newCorrespondency: VideoStreamCorrespondency = {
      name: uniqueInternalName(`UDP ${port}`, existingInternalNames),
      externalId: buildRtpUrl(config),
      protocol: 'rtp',
    }
    streamsCorrespondency.value = [...streamsCorrespondency.value, newCorrespondency]
    return newCorrespondency
  }

  registerActionCallback(
    availableCockpitActions.start_recording_all_streams,
    useThrottleFn(startRecordingAllStreams, 3000)
  )
  registerActionCallback(
    availableCockpitActions.stop_recording_all_streams,
    useThrottleFn(stopRecordingAllStreams, 3000)
  )
  registerActionCallback(
    availableCockpitActions.toggle_recording_all_streams,
    useThrottleFn(toggleRecordingAllStreams, 3000)
  )

  return {
    availableIceIps,
    allowedIceIps,
    fallbackIceIps,
    enableAutoIceIpFetch,
    allowedIceProtocols,
    jitterBufferTarget,
    namesAvailableStreams,
    namesAvailableWebRTCStreams,
    videoStorage,
    tempVideoStorage,
    streamsCorrespondency,
    ignoredStreamExternalIds,
    hasDisregarded4kCamIgnore,
    isBlueRobotics4kCamStreamName,
    namessAvailableAbstractedStreams,
    externalStreamId,
    internalStreamNameFromExternal,
    getStreamProtocol,
    getStreamDisplayInfo,
    getRtspUrl,
    streamInformation,
    go2rtcStreamInfo,
    discardProcessedFilesFromVideoDB,
    getMediaStream,
    getStreamData,
    registerStreamConsumer,
    unregisterStreamConsumer,
    getSignallerStatus,
    getStreamStatus,
    getStreamPeerConnection,
    isRecording,
    isFinalizingRecording,
    stopRecording,
    startRecording,
    unprocessedVideos,
    createZipAndDownload,
    isVideoFilename,
    getVideoThumbnail,
    activeStreams,
    renameStreamInternalNameById,
    lastRenamedStreamName,
    deleteStreamCorrespondency,
    restoreIgnoredStream,
    addRtspStreamCorrespondency,
    addRtpStreamCorrespondency,
    enableLiveProcessing,
    keepRawVideoChunksAsBackup,
    broadcastCameraActionsOverMavlink,
    broadcastSnapshotCapture,
  }
})
