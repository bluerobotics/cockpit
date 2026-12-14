import { afterEach, beforeEach, expect, test, vi } from 'vitest'

import { Go2RTCManager } from '@/composables/go2rtc'

// go2rtc's answer to Chrome's offer, the same for an H.264 and an H.265 camera, as it lists every codec both share
const go2rtcAnswer = [
  'm=video 9 UDP/TLS/RTP/SAVPF 102 108 118 49 51',
  'a=rtpmap:102 H264/90000',
  'a=rtpmap:108 H264/90000',
  'a=rtpmap:118 H264/90000',
  'a=rtpmap:49 H265/90000',
  'a=rtpmap:51 H265/90000',
].join('\r\n')

const originalPeerConnection = globalThis.RTCPeerConnection
const originalWebSocket = globalThis.WebSocket
let receivedCodec: string | undefined

const elapse = async (ms: number): Promise<void> => {
  for (let elapsed = 0; elapsed < ms; elapsed += 100) {
    vi.advanceTimersByTime(100)
    for (let i = 0; i < 10; i++) await Promise.resolve()
  }
}

/**
 * Stats of a connection, holding an inbound video stream only once a codec is being received
 * @returns {Map<string, Record<string, unknown>>} The stats report
 */
const statsReport = (): Map<string, Record<string, unknown>> => {
  const report = new Map<string, Record<string, unknown>>([
    ['C102', { type: 'codec', mimeType: 'video/H264' }],
    ['C49', { type: 'codec', mimeType: 'video/H265' }],
  ])
  const codecId = receivedCodec === 'video/H265' ? 'C49' : 'C102'
  if (receivedCodec) report.set('IT01V', { type: 'inbound-rtp', kind: 'video', codecId })
  return report
}

/**
 * Minimal RTCPeerConnection, which reaches 'connected' when told to
 */
type FakePeerConnection = EventTarget & {
  /**
   * State the connection reports
   */
  connectionState: string
  /**
   * Answer the connection was given
   */
  remoteDescription: RTCSessionDescriptionInit | null
  /**
   * Set the answer and report the connection as connected
   */
  connect: (answer: string) => void
}

let peerConnections: FakePeerConnection[] = []

/**
 * Create a fake peer connection and keep it, standing in for the RTCPeerConnection constructor
 * @returns {FakePeerConnection} The new connection
 */
function createPeerConnection(): FakePeerConnection {
  const pc: FakePeerConnection = Object.assign(new EventTarget(), {
    connectionState: 'new',
    remoteDescription: null as FakePeerConnection['remoteDescription'],
    ontrack: null,
    onicecandidate: null,
    addTransceiver: vi.fn(),
    close: vi.fn(),
    getStats: async (): Promise<Map<string, Record<string, unknown>>> => statsReport(),
    connect: (answer: string): void => {
      pc.remoteDescription = { type: 'answer', sdp: answer }
      pc.connectionState = 'connected'
      pc.dispatchEvent(new Event('connectionstatechange'))
    },
  })
  peerConnections.push(pc)
  return pc
}

beforeEach(() => {
  vi.useFakeTimers()
  vi.stubGlobal('RTCPeerConnection', createPeerConnection)
  // A WebSocket that never opens, as the tests drive the peer connection directly
  vi.stubGlobal(
    'WebSocket',
    Object.assign(
      function () {
        return { readyState: 0, onopen: null, onmessage: null, onerror: null, onclose: null, close: vi.fn() }
      },
      { OPEN: 1, CONNECTING: 0 }
    )
  )
  vi.spyOn(console, 'log').mockImplementation(() => undefined)
  vi.spyOn(console, 'warn').mockImplementation(() => undefined)
  peerConnections = []
  receivedCodec = undefined
})

afterEach(() => {
  vi.clearAllTimers()
  vi.useRealTimers()
  globalThis.RTCPeerConnection = originalPeerConnection
  globalThis.WebSocket = originalWebSocket
  vi.restoreAllMocks()
})

test('Keeps an H.264 stream connected when the answer also lists H.265', async () => {
  const registerSource = vi.fn(async () => true)
  const manager = new Go2RTCManager(1984, 'cam', 0, registerSource)
  manager.start()

  peerConnections[0].connect(go2rtcAnswer)
  await elapse(1000)
  receivedCodec = 'video/H264'
  await elapse(1000)

  expect(registerSource).not.toHaveBeenCalled()
  expect(peerConnections).toHaveLength(1)
  manager.close()
})

test('Registers an H.265 stream again once its first packets arrive', async () => {
  const registerSource = vi.fn(async () => true)
  const manager = new Go2RTCManager(1984, 'cam', 0, registerSource)
  manager.start()

  peerConnections[0].connect(go2rtcAnswer)
  await elapse(1000)
  expect(registerSource).not.toHaveBeenCalled()

  receivedCodec = 'video/H265'
  await elapse(1000)

  expect(registerSource).toHaveBeenCalledTimes(1)
  expect(peerConnections).toHaveLength(2)
  manager.close()
})

test('Leaves a stream closed before its codec was known', async () => {
  const registerSource = vi.fn(async () => true)
  const manager = new Go2RTCManager(1984, 'cam', 0, registerSource)
  manager.start()

  peerConnections[0].connect(go2rtcAnswer)
  await elapse(500)
  manager.close()
  receivedCodec = 'video/H265'
  await elapse(2000)

  expect(registerSource).not.toHaveBeenCalled()
})
