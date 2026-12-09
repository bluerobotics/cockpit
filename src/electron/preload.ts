import { contextBridge, ipcRenderer } from 'electron'

import type { RtpSourceConfig } from '@/libs/rtp-source'
import type { OpenCellIdBboxRequest } from '@/types/baseStation'
import type { ElectronSDLJoystickControllerStateEventData } from '@/types/joystick'
import type { McpConfig, McpToolCall, McpToolDefinition, McpToolResult } from '@/types/mcp'
import type { FileDialogOptions, FileStats } from '@/types/storage'
import type { AdsbAircraftQuery, AisStreamReport, AisStreamRequest } from '@/types/traffic'
import type { TtsDownloadProgress } from '@/types/tts'

contextBridge.exposeInMainWorld('electronAPI', {
  getInfoOnSubnets: () => ipcRenderer.invoke('get-info-on-subnets'),
  checkTcpPortOpen: (host: string, port: number, timeoutMs: number) =>
    ipcRenderer.invoke('check-tcp-port-open', host, port, timeoutMs),
  abortTcpPortProbes: () => ipcRenderer.invoke('abort-tcp-port-probes'),
  fetchNearbyOpenCellIdCells: (bbox: OpenCellIdBboxRequest) =>
    ipcRenderer.invoke('fetch-nearby-open-cell-id-cells', bbox),
  fetchNearbyAdsbAircraft: (query: AdsbAircraftQuery) => ipcRenderer.invoke('fetch-nearby-adsb-aircraft', query),
  startAisStream: (request: AisStreamRequest) => ipcRenderer.invoke('start-ais-stream', request),
  stopAisStream: () => ipcRenderer.invoke('stop-ais-stream'),
  onAisStreamReports: (callback: (reports: AisStreamReport[]) => void) =>
    ipcRenderer.on('ais-stream-reports', (_event, reports) => callback(reports)),
  onAisStreamError: (callback: (message: string) => void) =>
    ipcRenderer.on('ais-stream-error', (_event, message) => callback(message)),
  getCopernicusTerrainTile: (z: number, x: number, y: number) =>
    ipcRenderer.invoke('get-copernicus-terrain-tile', z, x, y),
  getResourceUsage: () => ipcRenderer.invoke('get-resource-usage'),
  onUpdateAvailable: (callback: (info: any) => void) =>
    ipcRenderer.on('update-available', (_event, info) => callback(info)),
  onUpdateDownloaded: (callback: (info: any) => void) =>
    ipcRenderer.on('update-downloaded', (_event, info) => callback(info)),
  onCheckingForUpdate: (callback: () => void) => ipcRenderer.on('checking-for-update', () => callback()),
  onUpdateNotAvailable: (callback: (info: any) => void) =>
    ipcRenderer.on('update-not-available', (_event, info) => callback(info)),
  onDownloadProgress: (callback: (info: any) => void) =>
    ipcRenderer.on('download-progress', (_event, info) => callback(info)),
  onUpdateError: (callback: (message: string) => void) =>
    ipcRenderer.on('update-error', (_event, message) => callback(message)),
  onElectronSDLControllerJoystickStateChange: (callback: (data: ElectronSDLJoystickControllerStateEventData) => void) =>
    ipcRenderer.on('sdl-controller-joystick-state', (_event, data) => callback(data)),
  checkSDLStatus: () => ipcRenderer.invoke('check-sdl-status'),
  checkForUpdates: () => ipcRenderer.invoke('check-for-updates'),
  downloadUpdate: () => ipcRenderer.send('download-update'),
  installUpdate: () => ipcRenderer.send('install-update'),
  cancelUpdate: () => ipcRenderer.send('cancel-update'),
  setItem: async (key: string, value: Blob, subFolders?: string[]) => {
    const arrayBuffer = await value.arrayBuffer()
    await ipcRenderer.invoke('setItem', { key, value: new Uint8Array(arrayBuffer), subFolders })
  },
  getItem: async (key: string, subFolders?: string[]) => {
    const arrayBuffer = await ipcRenderer.invoke('getItem', { key, subFolders })
    return arrayBuffer ? new Blob([arrayBuffer]) : null
  },
  removeItem: async (key: string, subFolders?: string[]) => {
    await ipcRenderer.invoke('removeItem', { key, subFolders })
  },
  clear: async (subFolders?: string[]) => {
    await ipcRenderer.invoke('clear', { subFolders })
  },
  keys: async (subFolders?: string[]) => {
    return await ipcRenderer.invoke('keys', { subFolders })
  },
  openCockpitFolder: () => ipcRenderer.invoke('open-cockpit-folder'),
  getCockpitFolderPath: (): Promise<string> => ipcRenderer.invoke('get-cockpit-folder-path'),
  getDefaultCockpitFolderPath: (): Promise<string> => ipcRenderer.invoke('get-default-cockpit-folder-path'),
  setCockpitFolderPath: (newPath: string): Promise<void> => ipcRenderer.invoke('set-cockpit-folder-path', newPath),
  selectCockpitFolder: (): Promise<string | null> => ipcRenderer.invoke('select-cockpit-folder'),
  openSnapshotFolder: () => ipcRenderer.invoke('open-snapshot-folder'),
  openAudioFolder: () => ipcRenderer.invoke('open-audio-folder'),
  openVideoFolder: () => ipcRenderer.invoke('open-video-folder'),
  openVideoFile: (fileName: string) => ipcRenderer.invoke('open-video-file', fileName),
  openVideoChunksFolder: () => ipcRenderer.invoke('open-temp-video-chunks-folder'),
  getFileStats: (pathOrKey: string, subFolders?: string[]): Promise<FileStats> =>
    ipcRenderer.invoke('get-file-stats', pathOrKey, subFolders),
  getPathsOfSelectedFiles: (options?: FileDialogOptions) => ipcRenderer.invoke('get-paths-of-selected-files', options),
  startVideoRecording: async (firstChunk: Blob, fileName: string) => {
    const chunkData = new Uint8Array(await firstChunk.arrayBuffer())
    return ipcRenderer.invoke('start-video-recording', chunkData, fileName)
  },
  appendChunkToVideoRecording: async (processId: string, chunk: Blob, chunkNumber: number) => {
    const chunkData = new Uint8Array(await chunk.arrayBuffer())
    return ipcRenderer.invoke('append-chunk-to-video-recording', processId, chunkData, chunkNumber)
  },
  finalizeVideoRecording: (processId: string) => ipcRenderer.invoke('finalize-video-recording', processId),
  go2rtcAddStream: (name: string, rtspUrl: string) => ipcRenderer.invoke('go2rtc-add-stream', name, rtspUrl),
  go2rtcAddRtpStream: (name: string, config: RtpSourceConfig) =>
    ipcRenderer.invoke('go2rtc-add-rtp-stream', name, config),
  go2rtcRemoveStream: (name: string) => ipcRenderer.invoke('go2rtc-remove-stream', name),
  go2rtcGetStreamsInfo: () => ipcRenderer.invoke('go2rtc-get-streams-info'),
  go2rtcGetPort: () => ipcRenderer.invoke('go2rtc-get-port'),
  extractVideoChunksZips: (zipFilePaths: string[]) => ipcRenderer.invoke('extract-video-chunks-zips', zipFilePaths),
  findSiblingChunkZips: (zipFilePath: string) => ipcRenderer.invoke('find-sibling-chunk-zips', zipFilePath),
  readChunkFile: (chunkPath: string) => ipcRenderer.invoke('read-chunk-file', chunkPath),
  copyTelemetryFile: (assFilePath: string, outputVideoPath: string) =>
    ipcRenderer.invoke('copy-telemetry-file', assFilePath, outputVideoPath),
  createVideoChunksZip: (hash: string, subtitlesFileName?: string) =>
    ipcRenderer.invoke('create-video-chunks-zip', hash, subtitlesFileName),
  cleanupTempDir: (tempDir: string) => ipcRenderer.invoke('cleanup-temp-dir', tempDir),
  captureWorkspace: (rect?: Electron.Rectangle) => ipcRenderer.invoke('capture-workspace', rect),
  serialListPorts: () => ipcRenderer.invoke('serial-list-ports'),
  serialOpen: (path: string, baudRate?: number) => ipcRenderer.invoke('serial-open', { path, baudRate }),
  serialWrite: (path: string, data: Uint8Array) => ipcRenderer.invoke('serial-write', { path, data }),
  serialClose: (path: string) => ipcRenderer.invoke('serial-close', { path }),
  serialIsOpen: (path: string) => ipcRenderer.invoke('serial-is-open', { path }),
  /* eslint-disable jsdoc/require-jsdoc */
  onSerialData: (callback: (data: { path: string; data: number[] }) => void) => {
    ipcRenderer.on('serial-data', (_event, data) => callback(data))
  },
  linkOpen: (path: string) => ipcRenderer.invoke('link-open', { path }),
  linkWrite: (path: string, data: Uint8Array) => ipcRenderer.invoke('link-write', { path, data }),
  linkClose: (path: string) => ipcRenderer.invoke('link-close', { path }),
  onLinkData: (callback: (data: { path: string; data: number[] }) => void) => {
    ipcRenderer.on('link-data', (_event, data) => callback(data))
  },
  systemLog: (level: string, message: string) => ipcRenderer.send('system-log', { level, message }),
  systemLogBatch: (events: { level: string; message: string }[]) => ipcRenderer.send('system-log-batch', { events }),
  getElectronLogs: () => ipcRenderer.invoke('get-electron-logs'),
  getCurrentElectronLogInfo: () => ipcRenderer.invoke('get-current-electron-log-info'),
  getElectronLogContent: (logName: string) => ipcRenderer.invoke('get-electron-log-content', logName),
  deleteElectronLog: (logName: string) => ipcRenderer.invoke('delete-electron-log', logName),
  deleteOldElectronLogs: () => ipcRenderer.invoke('delete-old-electron-logs'),
  setUserAgent: (userAgent: string) => ipcRenderer.invoke('set-user-agent', userAgent),
  restoreUserAgent: () => ipcRenderer.invoke('restore-user-agent'),
  getCurrentUserAgent: () => ipcRenderer.invoke('get-current-user-agent'),
  getSystemInfo: () => ipcRenderer.invoke('get-system-info'),
  getGpuInfo: () => ipcRenderer.invoke('get-gpu-info'),
  isBlockedByFirewall: () => ipcRenderer.invoke('firewall-is-blocked'),
  allowThroughFirewall: () => ipcRenderer.invoke('firewall-allow'),
  getHardwareTelemetryInfo: () => ipcRenderer.invoke('get-hardware-telemetry-info'),
  ttsAvailable: () => ipcRenderer.invoke('tts-available'),
  ttsListVoices: () => ipcRenderer.invoke('tts-list-voices'),
  ttsSynthesize: async (text: string, voiceKey: string) => {
    const audio: Uint8Array | null = await ipcRenderer.invoke('tts-synthesize', text, voiceKey)
    return audio ? audio.buffer.slice(audio.byteOffset, audio.byteOffset + audio.byteLength) : null
  },
  ttsDownloadVoices: () => ipcRenderer.invoke('tts-download-voices'),
  ttsCancelDownload: () => ipcRenderer.invoke('tts-cancel-download'),
  ttsDeleteVoices: () => ipcRenderer.invoke('tts-delete-voices'),
  onTtsDownloadProgress: (callback: (info: TtsDownloadProgress) => void) =>
    ipcRenderer.on('tts-download-progress', (_event, info) => callback(info)),
  getMcpState: () => ipcRenderer.invoke('mcp-get-state'),
  setMcpConfig: (changes: Partial<McpConfig>) => ipcRenderer.invoke('mcp-set-config', changes),
  regenerateMcpToken: () => ipcRenderer.invoke('mcp-regenerate-token'),
  registerMcpTools: (tools: McpToolDefinition[]) => ipcRenderer.invoke('mcp-register-tools', tools),
  onMcpToolCall: (callback: (call: McpToolCall) => void) => {
    const listener = (_event: Electron.IpcRendererEvent, call: McpToolCall): void => callback(call)
    ipcRenderer.on('mcp-tool-call', listener)
    return () => ipcRenderer.removeListener('mcp-tool-call', listener)
  },
  sendMcpToolResult: (result: McpToolResult) => ipcRenderer.send('mcp-tool-result', result),
})
