import './services/firewall-elevated-run'

import { app, BrowserWindow, powerSaveBlocker, protocol, screen, shell } from 'electron'
import { join } from 'path'

import { setupAutoUpdater } from './services/auto-update'
import store from './services/config-store'
import { setupElectronLogService } from './services/electron-log'
import { setupFirewallService } from './services/firewall'
import { setupGo2RTCService } from './services/go2rtc'
import { setupGpuInfoService } from './services/gpu-info'
import { setupHardwareTelemetryService } from './services/hardware-telemetry'
import { setupJoystickMonitoring } from './services/joystick'
import { linkService } from './services/link'
import { setupMcpService } from './services/mcp'
import { setupNetworkService } from './services/network'
import { setupOpenCellIdService } from './services/openCellId'
import { setupOsmRefererService } from './services/osm-referer'
import { setupResourceMonitoringService } from './services/resource-monitoring'
import { setupFilesystemStorage } from './services/storage'
import { setupSystemInfoService } from './services/system-info'
import { setupTerrainService } from './services/terrain'
import { setTrafficServiceMainWindow, setupTrafficService } from './services/traffic'
import { setupTTSService } from './services/tts'
import { setupUserAgentService } from './services/user-agent'
import { setupVideoRecordingService } from './services/video-recording'
import { setupWorkspaceService } from './services/workspace'

// Setup the logger service as soon as possible to avoid different behaviors across runtime
setupElectronLogService()

// On Linux, Chromium gates its Web Speech API backend (used by the voice-alerts feature) behind
// the `--enable-speech-dispatcher` switch, and it must be set before `app.whenReady()` to take effect.
// Harmless when speech-dispatcher / libspeechd is not available on the host.
if (process.platform === 'linux') {
  app.commandLine.appendSwitch('enable-speech-dispatcher')
}

// Enable Chromium features required to decode/encode H.265 (HEVC) streams.
// `PlatformHEVCDecoderSupport` enables hardware HEVC decoding for HTMLVideoElement, while
// `WebRtcAllowH265Receive`/`WebRtcAllowH265Send` allow HEVC to be negotiated over WebRTC
// (used by go2rtc when bridging RTSP streams into the renderer).
// These switches must be appended before the `ready` event fires.
app.commandLine.appendSwitch('enable-features', 'PlatformHEVCDecoderSupport,WebRtcAllowH265Receive,WebRtcAllowH265Send')

export const ROOT_PATH = {
  dist: join(__dirname, '..'),
}

let mainWindow: BrowserWindow | null

let appSuspensionPowerSaveBlockerId: number | undefined
let displaySleepPowerSaveBlockerId: number | undefined

/**
 * Stamps this userData folder with the Chromium and Cockpit versions that opened it.
 *
 * Neither Chromium nor Electron leaves a version marker behind, so an older build has no way to tell that the profile
 * it is about to open was written by a newer one - a downgrade Chromium answers by dropping the affected stores.
 * config.json is plain JSON at the userData root, so a future build can read it before Chromium touches the profile.
 *
 * Runs once the renderer has loaded, so the stamp reflects a profile Chromium really opened rather than a launch that
 * died on the way there, and so it stays below the module scope where a guard would have to read the previous value.
 * @returns {void}
 */
const recordProfileOpenerVersions = (): void => {
  try {
    if (store.get('chromeVersion') !== process.versions.chrome) store.set('chromeVersion', process.versions.chrome)
    if (store.get('cockpitVersion') !== app.getVersion()) store.set('cockpitVersion', app.getVersion())
  } catch (error) {
    // A marker nothing reads yet must never be the reason the app fails to start
    console.error('Could not record the Chromium and Cockpit versions in the config file.', error)
  }
}

/**
 * Create electron window
 */
function createWindow(): void {
  // A monitor that was unplugged or rearranged leaves saved bounds that no display shows anymore
  const savedBounds = store.get('windowBounds')
  const minVisiblePx = 100
  // Windows places maximized windows a few pixels outside the work area, behind their invisible resize border
  const frameTolerancePx = 20
  const isSavedBoundsVisible =
    !!savedBounds &&
    screen.getAllDisplays().some(({ workArea }) => {
      const overlapWidth =
        Math.min(savedBounds.x + savedBounds.width, workArea.x + workArea.width) - Math.max(savedBounds.x, workArea.x)
      const isTitleBarReachable =
        savedBounds.y >= workArea.y - frameTolerancePx && savedBounds.y <= workArea.y + workArea.height - minVisiblePx
      return overlapWidth >= minVisiblePx && isTitleBarReachable
    })
  const restoredBounds = isSavedBoundsVisible ? savedBounds : undefined
  const primaryWorkAreaSize = screen.getPrimaryDisplay().workAreaSize

  mainWindow = new BrowserWindow({
    icon: join(ROOT_PATH.dist, 'pwa-512x512.png'),
    backgroundColor: '#333333',
    webPreferences: {
      preload: join(ROOT_PATH.dist, 'electron/preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      backgroundThrottling: false,
      webSecurity: !process.env.VITE_DEV_SERVER_URL, // Disable CORS in dev mode so we don't have to deal with per-system workarounds
    },
    autoHideMenuBar: true,
    width: restoredBounds?.width ?? Math.min(savedBounds?.width ?? Infinity, primaryWorkAreaSize.width),
    height: restoredBounds?.height ?? Math.min(savedBounds?.height ?? Infinity, primaryWorkAreaSize.height),
    x: restoredBounds?.x ?? screen.getPrimaryDisplay().bounds.x,
    y: restoredBounds?.y ?? screen.getPrimaryDisplay().bounds.y,
    title: `Cockpit (${app.getVersion()})`,
  })

  linkService.setMainWindow(mainWindow)
  setTrafficServiceMainWindow(mainWindow)

  // Route external links to the OS preferred browser instead of opening them inside Electron
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith('http:') || url.startsWith('https:') || url.startsWith('mailto:')) {
      shell.openExternal(url)
      return { action: 'deny' }
    }
    // A new window would inherit the preload, so a sandboxed DIY widget's popup must never become one.
    return { action: 'deny' }
  })

  // Keep in-app navigation inside Cockpit, but hand external links off to the OS browser
  mainWindow.webContents.on('will-navigate', (event, url) => {
    const appUrl = process.env.VITE_DEV_SERVER_URL
    const isInternal = appUrl ? url.startsWith(appUrl) : url.startsWith('file:')
    if (!isInternal && (url.startsWith('http:') || url.startsWith('https:'))) {
      event.preventDefault()
      shell.openExternal(url)
    }
  })

  // Linux caps a new window at the display Electron guesses it is on (the primary one under Wayland), so resize once open,
  // then maximize, since a resize after the maximize would undo it
  setTimeout(() => {
    if (restoredBounds) mainWindow?.setSize(restoredBounds.width, restoredBounds.height)
    if (store.get('windowMaximized')) mainWindow?.maximize()
  })

  // Saving on close catches resizes and maximizes, which Wayland never reports as a move
  mainWindow.on('close', () => {
    const { x, y, width, height } = mainWindow!.getNormalBounds()
    store.set('windowBounds', { x, y, width, height })
    store.set('windowMaximized', mainWindow!.isMaximized())
  })

  // Don't use the browser page title
  mainWindow.on('page-title-updated', (event) => {
    event.preventDefault()
  })

  mainWindow.webContents.on('did-finish-load', () => {
    mainWindow?.setTitle(`Cockpit (${app.getVersion()})`)
    recordProfileOpenerVersions()
  })

  if (process.env.VITE_DEV_SERVER_URL) {
    mainWindow.loadURL(process.env.VITE_DEV_SERVER_URL)
  } else {
    mainWindow.loadFile(join(ROOT_PATH.dist, 'index.html'))
  }
}

app.on('window-all-closed', () => {
  console.log('Closing application.')
  mainWindow = null
  app.quit()
})

protocol.registerSchemesAsPrivileged([
  {
    scheme: 'file',
    privileges: {
      secure: true,
      standard: true,
      supportFetchAPI: true,
      allowServiceWorkers: true,
    },
  },
])

setupFilesystemStorage()
setupNetworkService()
setupOpenCellIdService()
setupTrafficService()
setupTerrainService()
setupResourceMonitoringService()
setupSystemInfoService()
setupGpuInfoService()
setupFirewallService()
setupHardwareTelemetryService()
setupUserAgentService()
setupWorkspaceService()
setupJoystickMonitoring()
setupVideoRecordingService()
setupGo2RTCService()
setupTTSService()
setupMcpService()

app.whenReady().then(async () => {
  console.log('Electron app is ready.')
  console.log(`Cockpit version: ${app.getVersion()}`)

  // Inject a Referer header for OSM tile requests before the first tile is fetched, so the
  // standalone build (loaded from file://) complies with the OSM tile usage policy.
  setupOsmRefererService()

  console.log('Creating window...')
  createWindow()

  appSuspensionPowerSaveBlockerId = powerSaveBlocker.start('prevent-app-suspension')
  displaySleepPowerSaveBlockerId = powerSaveBlocker.start('prevent-display-sleep')

  setTimeout(() => {
    setupAutoUpdater(mainWindow as BrowserWindow)
  }, 5000)
})

app.on('before-quit', () => {
  if (appSuspensionPowerSaveBlockerId !== undefined && powerSaveBlocker.isStarted(appSuspensionPowerSaveBlockerId)) {
    powerSaveBlocker.stop(appSuspensionPowerSaveBlockerId)
    appSuspensionPowerSaveBlockerId = undefined
  }
  if (displaySleepPowerSaveBlockerId !== undefined && powerSaveBlocker.isStarted(displaySleepPowerSaveBlockerId)) {
    powerSaveBlocker.stop(displaySleepPowerSaveBlockerId)
    displaySleepPowerSaveBlockerId = undefined
  }

  // @ts-ignore: import.meta.env does not exist in the types
  if (import.meta.env.DEV) {
    app.exit()
  }
})
