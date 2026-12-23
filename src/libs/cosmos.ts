import { isBrowser } from 'browser-or-node'

import type { ElectronGpuReport } from '@/libs/graphics-info'
import type { NearbyOpenCellIdCell, OpenCellIdBboxRequest } from '@/types/baseStation'
import { type ElectronLog } from '@/types/electron-general'
import { ElectronStorageDB } from '@/types/general'
import type { ElectronSDLJoystickControllerStateEventData } from '@/types/joystick'
import type { McpConfig, McpState, McpToolCall, McpToolDefinition, McpToolResult } from '@/types/mcp'
import { NetworkInfo } from '@/types/network'
import type { TelemetrySystemHardwareInfo } from '@/types/platform'
import { SDLStatus } from '@/types/sdl'
import type { SerialData, SerialPortInfo } from '@/types/serial'
import type { FileDialogOptions, FileStats } from '@/types/storage'
import type { AdsbAircraftQuery, AdsbLolAircraft, AisStreamReport, AisStreamRequest } from '@/types/traffic'
import type { PiperVoiceStatus, TtsDownloadProgress, TtsDownloadResult } from '@/types/tts'
import type { Go2RTCStreamInfo } from '@/types/video'

import {
  createDataLakeVariable,
  dataLakeVariableData,
  deleteDataLakeVariable,
  getAllDataLakeVariablesInfo,
  getDataLakeVariableData,
  getDataLakeVariableInfo,
  getDataLakeVariableLastUpdateTimestamp,
  listenDataLakeVariable,
  setDataLakeVariableData,
  unlistenDataLakeVariable,
  updateDataLakeVariableInfo,
} from './actions/data-lake'
import {
  availableCockpitActions,
  deleteAction,
  executeActionCallback,
  registerActionCallback,
  registerNewAction,
  unregisterActionCallback,
} from './joystick/protocols/cockpit-actions'

declare global {
  /**
   * Running time assert for development
   * @param {boolean} result
   * @param {string?} message
   * @returns {void}
   */
  function assert(result: boolean, message?: string): void

  /**
   * Warn developer when something is not implemented
   * @param {string} message
   * @returns {void}
   */
  function unimplemented(message?: string): void

  /**
   * Helper to avoid unused warnings
   * @template T
   * @param {T} variable
   * @returns {void}
   */
  function unused<T>(variable: T): void

  /**
   * Log a user-initiated interaction to the system log with a standard prefix
   * @param {string} message - Description of the action the user performed
   * @returns {void}
   */
  function logUserAction(message: string): void

  /**
   * Expand Array interface for internal usage
   */
  interface Array<T> {
    /**
     * Return the first element of array
     * @returns T | undefined
     */
    first(): T | undefined

    /**
     * Check if array is empty
     * @returns boolean
     */
    isEmpty(): boolean

    /**
     * Return the last element of array
     * @returns T | undefined
     */
    last(): T | undefined

    /**
     * Return a random element if available
     * @returns T | undefined
     */
    random(): T | undefined

    /**
     * Return the sum of all ements
     * @returns number
     */
    sum(): number
  }

  /**
   * Extended Window interface with custom dedicated dedicated APIs.
   */
  interface Window {
    /**
     * Exposed Cockpit APIs
     * E.g. data-lake, cockpit actions, etc.
     */
    cockpit: {
      // Data lake:

      /**
       * The object that holds the data-lake variables data
       */
      dataLakeVariableData: typeof dataLakeVariableData
      /**
       * Get data from an specific data lake variable
       * @param id - The id of the data to retrieve
       * @returns The data or undefined if not available
       */
      getDataLakeVariableData: typeof getDataLakeVariableData
      /**
       * Listen to data changes on a specific data lake variable
       * @param id - The id of the data to listen to
       * @param listener - The listener callback
       */
      listenDataLakeVariable: typeof listenDataLakeVariable
      /**
       * Stop listening to data changes on a specific data lake variable
       * @param id - The id of the data to stop listening to
       */
      unlistenDataLakeVariable: typeof unlistenDataLakeVariable
      /**
       * Get info about all variables in the data lake
       * @returns Data lake data
       */
      getAllDataLakeVariablesInfo: typeof getAllDataLakeVariablesInfo
      /**
       * Get info about a specific variable in the data lake
       * @param id - The id of the data to retrieve
       * @returns The data info or undefined if not available
       */
      getDataLakeVariableInfo: typeof getDataLakeVariableInfo
      /**
       * Set the value of an specific data lake variable
       * @param id - The id of the data to set
       * @param value - The value to set
       */
      setDataLakeVariableData: typeof setDataLakeVariableData
      /**
       * Create a new variable in the data lake
       * @param variable - The variable to create
       * @param initialValue - The initial value for the variable
       */
      createDataLakeVariable: typeof createDataLakeVariable
      /**
       * Update information about an specific data lake variable
       * @param variable - The variable to update
       */
      updateDataLakeVariableInfo: typeof updateDataLakeVariableInfo
      /**
       * Delete a variable from the data lake
       * @param id - The id of the variable to delete
       */
      deleteDataLakeVariable: typeof deleteDataLakeVariable
      /**
       * Get the timestamp of the last update for a data lake variable
       * @param id - The id of the variable
       * @returns The timestamp (from performance.now()) or undefined if the variable has never been set
       */
      getDataLakeVariableLastUpdateTimestamp: typeof getDataLakeVariableLastUpdateTimestamp

      // Cockpit actions:

      /**
       * Get all available cockpit actions
       * @returns Available cockpit actions
       */
      availableCockpitActions: typeof availableCockpitActions
      /**
       * Register a new cockpit action
       * @param action - The action to register
       */
      registerNewAction: typeof registerNewAction
      /**
       * Delete a cockpit action
       * @param id - The id of the action to delete
       */
      deleteAction: typeof deleteAction
      /**
       * Register a callback for a cockpit action
       * @param action - The action to register the callback for
       * @param callback - The callback to register
       */
      registerActionCallback: typeof registerActionCallback
      /**
       * Unregister a callback for a cockpit action
       * @param id - The id of the action to unregister the callback for
       */
      unregisterActionCallback: typeof unregisterActionCallback
      /**
       * Execute the callback for a cockpit action
       * @param id - The id of the action to execute the callback for
       */
      executeActionCallback: typeof executeActionCallback
    }
    /**
     * Electron API exposed through preload script
     */
    electronAPI?: ElectronStorageDB & {
      /**
       * Get network information from the main process
       * @returns Promise containing subnet information
       */
      getInfoOnSubnets: () => Promise<NetworkInfo[]>
      // The IPC handler does not currently accept an `AbortSignal`, so the renderer cannot
      // cancel an in-flight call — wait for it to settle and discard the result if needed.
      /**
       * Fetch nearby OpenCellID cells from the main process, bypassing browser CORS limits.
       * @param {OpenCellIdBboxRequest} bbox Geographic bounding box plus an optional API key.
       * @returns {Promise<NearbyOpenCellIdCell[]>} Cells inside `bbox`, possibly empty.
       */
      fetchNearbyOpenCellIdCells: (bbox: OpenCellIdBboxRequest) => Promise<NearbyOpenCellIdCell[]>
      /**
       * Fetch the aircraft a public ADS-B feed reports around a point, bypassing browser CORS limits.
       * @param {AdsbAircraftQuery} query Center and radius of the area to search.
       * @returns {Promise<AdsbLolAircraft[]>} Aircraft inside the area, possibly empty.
       */
      fetchNearbyAdsbAircraft: (query: AdsbAircraftQuery) => Promise<AdsbLolAircraft[]>
      /**
       * Open the public AIS feed over an area, replacing any stream already open.
       * @param {AisStreamRequest} request Area to stream vessels from, and the key to stream it with.
       * @returns {Promise<void>} Resolves once the stream has been asked for, before the first report arrives.
       */
      startAisStream: (request: AisStreamRequest) => Promise<void>
      /**
       * Close the public AIS feed, which does nothing when no stream is open.
       * @returns {Promise<void>} Resolves once the stream is closed.
       */
      stopAisStream: () => Promise<void>
      /**
       * Register a callback for the vessel reports the open AIS stream coalesces, handed over about once a second.
       * @param {(reports: AisStreamReport[]) => void} callback - Receives the reports gathered since the last batch.
       * @returns {void}
       */
      onAisStreamReports: (callback: (reports: AisStreamReport[]) => void) => void
      /**
       * Register a callback for the reason the AIS stream could not be opened or was dropped.
       * @param {(message: string) => void} callback - Receives the reason, as the feed phrased it.
       * @returns {void}
       */
      onAisStreamError: (callback: (message: string) => void) => void
      /**
       * Build one Terrarium tile from the Copernicus surface model, which has no CORS headers.
       * @param {number} z Tile zoom
       * @param {number} x Tile column
       * @param {number} y Tile row
       * @returns {Promise<Uint8Array>} The tile as a Terrarium-encoded PNG
       */
      getCopernicusTerrainTile: (z: number, x: number, y: number) => Promise<Uint8Array>
      /**
       * Fast TCP port probe used as a pre-filter during vehicle discovery
       * @param host IPv4 address to probe
       * @param port TCP port to probe
       * @param timeoutMs Time to wait before giving up, in milliseconds
       * @returns Promise resolving to true if the port accepted the connection
       */
      checkTcpPortOpen: (host: string, port: number, timeoutMs: number) => Promise<boolean>
      /**
       * Tear down every still-open `checkTcpPortOpen` socket in the main
       * process. Used to short-circuit the discovery pre-filter when the user
       * presses "Stop" or closes the dialog mid-scan.
       * @returns Promise resolving when the in-flight set has been cleared
       */
      abortTcpPortProbes: () => Promise<void>
      /**
       * Get memory usage information from the main process
       * @returns Promise containing memory usage data
       */
      getResourceUsage: () => Promise<{
        /**
         * The total memory usage of the application in MB
         */
        totalMemoryMB: number
        /**
         * The main process memory usage in MB
         */
        mainMemoryMB: number
        /**
         * The total renderer processes memory usage in MB
         */
        renderersMemoryMB: number
        /**
         * The GPU process memory usage in MB
         */
        gpuMemoryMB: number
        /**
         * The CPU usage percentage
         */
        cpuUsagePercent: number
      }>
      /**
       * Register callback for update available event
       */
      onUpdateAvailable: (callback: (info: any) => void) => void
      /**
       * Register callback for update downloaded event
       */
      onUpdateDownloaded: (callback: (info: any) => void) => void
      /**
       * Ask the main process to look for a new version right away
       * @returns {Promise<boolean>} True when the check started, false when this platform gets no automatic updates
       */
      checkForUpdates: () => Promise<boolean>
      /**
       * Trigger update download
       */
      downloadUpdate: () => void
      /**
       * Trigger update installation
       */
      installUpdate: () => void
      /**
       * Cancel ongoing update
       */
      cancelUpdate: () => void
      /**
       * Register callback for checking for update event
       */
      onCheckingForUpdate: (callback: () => void) => void
      /**
       * Register callback for update not available event
       */
      onUpdateNotAvailable: (callback: (info: any) => void) => void
      /**
       * Register callback for download progress event
       */
      onDownloadProgress: (callback: (info: any) => void) => void
      /**
       * Register callback for update error event
       */
      onUpdateError: (callback: (message: string) => void) => void
      /**
       * Register callback for joystick state updates
       */
      onElectronSDLControllerJoystickStateChange: (
        callback: (data: ElectronSDLJoystickControllerStateEventData) => void
      ) => void
      /**
       * Check if SDL was loaded successfully
       * @returns Promise with SDL load status
       */
      checkSDLStatus: () => Promise<SDLStatus>
      /**
       * Open cockpit folder
       */
      openCockpitFolder: () => void
      /**
       * Get the current Cockpit folder path
       * @returns {Promise<string>} The current folder path
       */
      getCockpitFolderPath: () => Promise<string>
      /**
       * Get the default Cockpit folder path
       * @returns {Promise<string>} The default folder path
       */
      getDefaultCockpitFolderPath: () => Promise<string>
      /**
       * Set a new Cockpit folder path
       * @param {string} newPath - The new folder path
       * @returns {Promise<void>}
       */
      setCockpitFolderPath: (newPath: string) => Promise<void>
      /**
       * Open a native folder picker to select a Cockpit folder
       * @returns {Promise<string | null>} The selected path, or null if cancelled
       */
      selectCockpitFolder: () => Promise<string | null>
      /**
       * Open the snapshots folder in the system file manager
       */
      openSnapshotFolder: () => void
      /**
       * Open the audio recordings folder in the system file manager
       */
      openAudioFolder: () => void
      /**
       * Open video folder
       */
      openVideoFolder: () => void
      /**
       * Open a video file in the system's default video player
       * @param fileName - The name of the video file to open
       */
      openVideoFile: (fileName: string) => void
      /**
       * Open temporary chunks folder
       */
      openVideoChunksFolder: () => void
      /**
       * Get file stats for a file
       * @param pathOrKey - Either a full file path, or a key (filename) if subFolders is provided
       * @param subFolders - Optional subfolders under cockpit folder (if provided, pathOrKey is treated as a key)
       */
      getFileStats: (pathOrKey: string, subFolders?: string[]) => Promise<FileStats>
      /**
       * Show a file dialog to select one or more files. Multi-selection is enabled
       * by default; pass `allowMultiple: false` to restrict the dialog to a single file.
       * @param options - Optional dialog configuration
       * @returns The selected file paths, or null if cancelled
       */
      getPathsOfSelectedFiles: (options?: FileDialogOptions) => Promise<string[] | null>
      /**
       * Capture the workspace area of the application
       */
      captureWorkspace(rect?: Electron.Rectangle): Promise<Uint8Array>
      /**
       * List the serial ports available on the system
       * @returns The list of available serial ports
       */
      serialListPorts: () => Promise<SerialPortInfo[]>
      /**
       * Open a link connection
       */
      linkOpen: (path: string) => Promise<boolean>
      /**
       * Write data to a link connection
       */
      linkWrite: (path: string, data: Uint8Array) => Promise<boolean>
      /**
       * Close a link connection
       */
      linkClose: (path: string) => Promise<boolean>
      /**
       * Register callback for link data events
       */
      onLinkData: (callback: (data: SerialData) => void) => void
      /**
       * Send a log message to electron-log
       * @param level - The log level (error, warn, info, debug, trace, log)
       * @param message - The message to log
       */
      systemLog: (level: string, message: string) => void
      /**
       * Send a batch of log messages to electron-log in a single IPC call
       * @param events - The log events to send, each with a level and message
       */
      systemLogBatch: (
        events: {
          /** The log level (error, warn, info, debug, trace, log) */
          level: string
          /** The message to log */
          message: string
        }[]
      ) => void
      /**
       * Get a list of all electron logs
       */
      getElectronLogs: () => Promise<ElectronLog[]>
      /**
       * Get the current session's electron log file name and size
       * @returns The file name and size of the current session's log file
       */
      getCurrentElectronLogInfo: () => Promise<{
        /**
         * The name of the current session's log file
         */
        fileName: string
        /**
         * The size in bytes of the current session's log file
         */
        size: number
      }>
      /**
       * Get specific electron log content
       * @param logName - The name of the log file
       */
      getElectronLogContent: (logName: string) => Promise<string>
      /**
       * Delete a specific electron log
       * @param logName - The name of the log file to delete
       */
      deleteElectronLog: (logName: string) => Promise<boolean>
      /**
       * Delete old electron logs (older than 1 day)
       */
      deleteOldElectronLogs: () => Promise<string[]>
      /**
       * Set a custom User-Agent for HTTP requests
       * @param userAgent - The custom User-Agent string
       */
      setUserAgent: (userAgent: string) => void
      /**
       * Restore the original User-Agent
       */
      restoreUserAgent: () => void
      /**
       * Get the current User-Agent
       * @returns The current User-Agent string
       */
      getCurrentUserAgent: () => string
      /**
       * Tell whether Windows Firewall holds a rule that blocks what is sent to Cockpit
       * @returns Promise of true if blocked, always false outside Windows
       */
      isBlockedByFirewall: () => Promise<boolean>
      /**
       * Replace the Windows Firewall rules blocking Cockpit with one allowing it, after the user confirms it as an
       * administrator
       * @returns Promise of true if Cockpit is let through
       */
      allowThroughFirewall: () => Promise<boolean>
      /**
       * Get system information including platform and architecture
       * @returns Promise containing system information
       */
      getSystemInfo: () => Promise<{
        /**
         * The platform of the system. Possibilities can be found in the Platform enum.
         */
        platform: string
        /**
         * The architecture of the system. Possibilities can be found in the Architecture enum.
         */
        arch: string
        /**
         * The architecture of the process. Possibilities can be found in the Architecture enum.
         */
        processArch: string
        /**
         * Information about all connected displays
         */
        displays: Array<{
          /**
           * The width of the display in pixels
           */
          width: number
          /**
           * The height of the display in pixels
           */
          height: number
          /**
           * The scale factor of the display (DPI scaling)
           */
          scaleFactor: number
        }>
      }>
      /**
       * Get the GPU devices, drivers and Chromium's GPU feature status
       * @returns {Promise<ElectronGpuReport>} The GPU report from the main process
       */
      getGpuInfo: () => Promise<ElectronGpuReport>
      /**
       * Hardware snapshot for telemetry (main process / systeminformation)
       * @returns {Promise<TelemetrySystemHardwareInfo>} Serializable hardware fields
       */
      getHardwareTelemetryInfo: () => Promise<TelemetrySystemHardwareInfo>
      /**
       * Whether the bundled Piper synthesizer is available for offline alert speech
       * @returns {Promise<boolean>} True when the runtime and the default voice are present
       */
      ttsAvailable: () => Promise<boolean>
      /**
       * Availability of each curated Piper voice on disk (bundled or downloaded)
       * @returns {Promise<PiperVoiceStatus[]>} One status entry per curated voice
       */
      ttsListVoices: () => Promise<PiperVoiceStatus[]>
      /**
       * Synthesize speech for a text using a curated Piper voice
       * @param {string} text - Text to speak
       * @param {string} voiceKey - The Piper speaker key to synthesize with
       * @returns {Promise<ArrayBuffer | null>} WAV audio bytes, or null when unavailable or synthesis failed
       */
      ttsSynthesize: (text: string, voiceKey: string) => Promise<ArrayBuffer | null>
      /**
       * Download the higher-quality model for every curated Piper voice
       * @returns {Promise<TtsDownloadResult>} How the download ended
       */
      ttsDownloadVoices: () => Promise<TtsDownloadResult>
      /**
       * Abort the higher-quality voice download currently in progress, if any
       * @returns {Promise<void>} Resolves once the abort was requested
       */
      ttsCancelDownload: () => Promise<void>
      /**
       * Delete every downloaded higher-quality Piper voice, reverting to the bundled model
       * @returns {Promise<boolean>} True when the downloaded voices were removed
       */
      ttsDeleteVoices: () => Promise<boolean>
      /**
       * Subscribe to progress updates while the higher-quality voices download
       * @param {(info: TtsDownloadProgress) => void} callback - Receives the voice counts and the current voice's progress
       * @returns {void}
       */
      onTtsDownloadProgress: (callback: (info: TtsDownloadProgress) => void) => void
      /**
       * Start live video streaming process with FFmpeg
       * @param firstChunk - The first video chunk blob
       * @param fileName - The name of the video file
       * @returns Promise resolving to process ID and output path
       */
      startVideoRecording: (
        firstChunk: Blob,
        fileName: string
      ) => Promise<import('@/types/video').LiveConcatProcessResult>
      /**
       * Append chunk to live video stream (pipes to FFmpeg stdin)
       * @param processId - The ID of the live streaming process
       * @param chunk - The video chunk blob to append
       * @param chunkNumber - Sequential number of this chunk
       */
      appendChunkToVideoRecording: (processId: string, chunk: Blob, chunkNumber: number) => Promise<void>
      /**
       * Finalize live video streaming by closing FFmpeg stdin
       * @param processId - The ID of the streaming process
       */
      finalizeVideoRecording: (processId: string) => Promise<void>
      /**
       * Register an RTSP stream with the go2rtc sidecar for WebRTC consumption
       * @param name - Unique stream name used for WebRTC signaling
       * @param rtspUrl - Full RTSP URL including optional credentials
       * @returns True if the stream is read through FFmpeg, as H.265 cameras are once they answer
       */
      go2rtcAddStream: (name: string, rtspUrl: string) => Promise<boolean>
      /**
       * Register a raw RTP over UDP stream with the go2rtc sidecar for WebRTC consumption
       * @param name - Unique stream name used for WebRTC signaling
       * @param config - Port to listen on, and the codec to expect there
       */
      go2rtcAddRtpStream: (name: string, config: import('@/libs/rtp-source').RtpSourceConfig) => Promise<void>
      /**
       * Remove an RTSP stream from the go2rtc sidecar
       * @param name - The stream name to remove
       */
      go2rtcRemoveStream: (name: string) => Promise<void>
      /**
       * Query go2rtc for parsed info about all registered streams
       * @returns {Promise<Record<string, Go2RTCStreamInfo>>} Stream name to info map
       */
      go2rtcGetStreamsInfo: () => Promise<Record<string, Go2RTCStreamInfo>>
      /**
       * Get the port the go2rtc sidecar is listening on, starting it if necessary
       * @returns {Promise<number>} The port number
       */
      go2rtcGetPort: () => Promise<number>
      /**
       * Extract video chunks from one or more ZIP files into a single temp directory.
       * Pass a single-element array to process a standalone chunk-group archive, or
       * multiple paths (typically the part-zips of the same recording) to merge them.
       * @param zipFilePaths - Paths to the ZIP files
       * @returns Promise resolving to a unified extraction result with all chunk paths and metadata
       */
      extractVideoChunksZips: (zipFilePaths: string[]) => Promise<import('@/types/video').ZipExtractionResult>
      /**
       * Find sibling chunk-group ZIP files in the same folder as the provided ZIP.
       * Sibling ZIPs share the same recording hash and follow the
       * `chunks_<hash>_part<N>.zip` (or `chunks_<hash>.zip`) naming convention.
       * @param zipFilePath - Path to a chunk-group ZIP file
       * @returns Promise resolving to all sibling ZIP paths, including the input path
       */
      findSiblingChunkZips: (zipFilePath: string) => Promise<string[]>
      /**
       * Read chunk file and return as Uint8Array
       * @param chunkPath - Path to the chunk file
       * @returns Promise resolving to chunk data
       */
      readChunkFile: (chunkPath: string) => Promise<Uint8Array>
      /**
       * Copy telemetry file to video output directory
       * @param assFilePath - Path to the .ass telemetry file
       * @param outputVideoPath - Path to the output video file
       */
      copyTelemetryFile: (assFilePath: string, outputVideoPath: string) => Promise<void>
      /**
       * Create a ZIP file containing video chunks and telemetry file
       * @param hash - The hash identifier for the chunk group
       * @param subtitlesFileName - Name for the telemetry file inside the ZIP, the recording's own
       * @returns Promise resolving to the path to the created ZIP file
       */
      createVideoChunksZip: (hash: string, subtitlesFileName?: string) => Promise<string>
      /**
       * Clean up temporary directory
       * @param tempDir - Path to the temporary directory to remove
       */
      cleanupTempDir: (tempDir: string) => Promise<void>
      /**
       * Get the MCP server configuration and whether it is running
       * @returns {Promise<McpState>} The configuration and the server state
       */
      getMcpState: () => Promise<McpState>
      /**
       * Change the MCP server configuration, restarting the server to apply it
       * @param changes - The settings to change
       * @returns {Promise<McpState>} The new configuration and the server state
       */
      setMcpConfig: (changes: Partial<Pick<McpConfig, 'enabled' | 'allowCode' | 'port'>>) => Promise<McpState>
      /**
       * Replace the MCP bearer token, cutting off every agent using the old one
       * @returns {Promise<McpState>} The new configuration and the server state
       */
      regenerateMcpToken: () => Promise<McpState>
      /**
       * Register the tools this window offers to agents over MCP
       * @param tools - The tool definitions
       */
      registerMcpTools: (tools: McpToolDefinition[]) => Promise<void>
      /**
       * Listen to tool calls agents make over MCP
       * @param callback - Called with each tool call
       * @returns {() => void} Stops listening
       */
      onMcpToolCall: (callback: (call: McpToolCall) => void) => () => void
      /**
       * Answer a tool call made over MCP
       * @param result - The outcome of the call
       */
      sendMcpToolResult: (result: McpToolResult) => void
    }
  }
}

// Use global as window when running for browsers
if (isBrowser) {
  var global = window /* eslint-disable-line */
}

// Expose data-lake and cockpit action methods to the global scope under a "cockpit" property
window.cockpit = {
  // Data lake:
  dataLakeVariableData: dataLakeVariableData,
  getDataLakeVariableData: getDataLakeVariableData,
  listenDataLakeVariable: listenDataLakeVariable,
  unlistenDataLakeVariable: unlistenDataLakeVariable,
  getAllDataLakeVariablesInfo: getAllDataLakeVariablesInfo,
  getDataLakeVariableInfo: getDataLakeVariableInfo,
  setDataLakeVariableData: setDataLakeVariableData,
  // Only user scripts reach this API, so the variables they create are the user's, which DIY widgets may then change.
  createDataLakeVariable: (variable, initialValue) =>
    createDataLakeVariable({ systemOwned: false, ...variable }, initialValue),
  updateDataLakeVariableInfo: updateDataLakeVariableInfo,
  deleteDataLakeVariable: deleteDataLakeVariable,
  getDataLakeVariableLastUpdateTimestamp: getDataLakeVariableLastUpdateTimestamp,
  // Cockpit actions:
  availableCockpitActions: availableCockpitActions,
  registerNewAction: registerNewAction,
  deleteAction: deleteAction,
  registerActionCallback: registerActionCallback,
  unregisterActionCallback: unregisterActionCallback,
  executeActionCallback: executeActionCallback,
}

/* c8 ignore start */

// Global functions
// Global is defined to support both node and browser
global!.assert = function (result: boolean, message?: string) {
  if (!result) throw new Error(message ?? 'Assert failed')
}

global!.unimplemented = function (message?: string) {
  console.debug(new Error(message ?? 'Not implemented'))
}

// eslint-disable-next-line
global!.unused = function <T>(variable: T) { } // eslint-disable-line

/* c8 ignore stop */

// Standardized logging for user-initiated interactions. Centralizing the prefix here lets call sites just
// describe the action (e.g. logUserAction('Opened joystick calibration dialog')) without importing anything.
global!.logUserAction = function (message: string) {
  console.info(`[UserAction] ${message}`)
}

// Extend types
Array.prototype.first = function <T>(this: T[]): T | undefined {
  return this.isEmpty() ? undefined : this[0]
}

Array.prototype.last = function <T>(this: T[]): T | undefined {
  return this.isEmpty() ? undefined : this[this.length - 1]
}

Array.prototype.isEmpty = function <T>(this: T[]): boolean {
  return this.length === 0
}

Array.prototype.random = function <T>(this: T[]): T | undefined {
  return this[Math.floor(Math.random() * this.length)]
}

Array.prototype.sum = function (this: number[]): number {
  return this.reduce((a, b) => a + b, 0)
}

declare const __APP_VERSION__: string
declare const __APP_VERSION_DATE__: string
declare const __APP_VERSION_LINK__: string

/**
 * Interface representing version information for the application
 */
export interface AppVersionInfo {
  /**
   * @property {string} version - The version number or commit hash of the application, or 'unknown' in last case.
   * If the version is a tag prefixed with "v", it is stripped.
   * If a tag is not found, the commit hash is used.
   * If a commit hash is not found, 'unknown' is used.
   */
  version: string
  /**
   * @property {string} date - The release date for tags or commit date for commits
   */
  date: string
  /**
   * @property {string} link - URL to the GitHub release page for tags or commit page for commits
   */
  link: string
}
export const app_version: AppVersionInfo = {
  version: __APP_VERSION__,
  date: __APP_VERSION_DATE__,
  link: __APP_VERSION_LINK__,
}

export default global!
