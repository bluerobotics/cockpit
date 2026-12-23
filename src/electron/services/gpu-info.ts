import { app, ipcMain } from 'electron'

// Relative path: the Electron main build does not resolve the @ alias for runtime imports
import { type ElectronGpuInfo, type ElectronGpuReport, withTimeout } from '../../libs/graphics-info'

const completeGpuInfoTimeoutMs = 3000

/**
 * Get Chromium's GPU info, falling back to the basic set when the complete one cannot be collected
 * @returns {Promise<ElectronGpuInfo | null>} The GPU info, or null when Chromium reports none
 */
const getGpuInfo = async (): Promise<ElectronGpuInfo | null> => {
  try {
    const completeInfo = await withTimeout(
      app.getGPUInfo('complete') as Promise<ElectronGpuInfo | null>,
      completeGpuInfoTimeoutMs,
      null
    )
    if (completeInfo) return completeInfo
    console.warn('Timed out getting complete GPU info, falling back to basic')
  } catch (completeError) {
    console.warn('Failed to get complete GPU info, falling back to basic:', completeError)
  }
  try {
    return (await app.getGPUInfo('basic')) as ElectronGpuInfo
  } catch (basicError) {
    console.error('Failed to get basic GPU info:', basicError)
    return null
  }
}

/**
 * Setup GPU info service
 * Exposes IPC handler for getting the GPU devices, drivers and Chromium's GPU feature status
 */
export const setupGpuInfoService = (): void => {
  // Only reachable from the renderer, so the app is ready by the time app.getGPUInfo() runs
  ipcMain.handle('get-gpu-info', async (): Promise<ElectronGpuReport> => {
    return { gpuInfo: await getGpuInfo(), featureStatus: { ...app.getGPUFeatureStatus() } }
  })
}
