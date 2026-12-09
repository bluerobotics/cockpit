/**
 * What a WebGL context reports about the renderer behind it
 */
export interface WebGLRendererInfo {
  /**
   * Vendor as exposed by `gl.VENDOR`, usually masked by the browser (e.g. "WebKit")
   */
  vendor: string
  /**
   * Renderer as exposed by `gl.RENDERER`, usually masked by the browser (e.g. "WebKit WebGL")
   */
  renderer: string
  /**
   * Real vendor, when the browser exposes `WEBGL_debug_renderer_info`
   */
  unmaskedVendor?: string
  /**
   * Real renderer, when the browser exposes `WEBGL_debug_renderer_info`
   */
  unmaskedRenderer?: string
  /**
   * WebGL version string (e.g. "WebGL 2.0 (OpenGL ES 3.0 Chromium)")
   */
  version: string
  /**
   * GLSL version string
   */
  shadingLanguageVersion: string
  /**
   * Which context could be created
   */
  contextType: 'webgl2' | 'webgl'
}

/**
 * Graphics API the browser draws with, as far as the renderer string tells
 */
export type RendererBackend = 'Vulkan' | 'OpenGL' | 'OpenGL ES' | 'D3D11' | 'D3D9' | 'Metal' | 'SwiftShader' | 'Unknown'

/**
 * Renderer string broken down into the parts worth showing
 */
export interface ParsedRenderer {
  /**
   * Graphics API behind the renderer
   */
  backend: RendererBackend
  /**
   * GPU vendor, when known
   */
  gpuVendor?: string
  /**
   * GPU description from the renderer string, without PCI ids
   */
  gpuName?: string
  /**
   * Whether the browser translates WebGL through ANGLE
   */
  isAngle: boolean
  /**
   * Whether the renderer runs on the CPU
   */
  isSoftware: boolean
  /**
   * Name of the software renderer, when {@link ParsedRenderer.isSoftware} is true
   */
  softwareReason?: string
}

/**
 * What the WebGPU adapter reports about the GPU
 */
export interface WebGPUAdapterInfo {
  /**
   * GPU vendor (e.g. "nvidia")
   */
  vendor: string
  /**
   * GPU architecture family (e.g. "ampere")
   */
  architecture: string
  /**
   * Vendor-specific device identifier
   */
  device: string
  /**
   * Human-readable adapter description, often empty
   */
  description: string
  /**
   * Whether the adapter is a fallback (usually software) one
   */
  isFallbackAdapter?: boolean
}

/**
 * A GPU device as reported by Electron's `app.getGPUInfo()`
 */
export interface ElectronGpuDevice {
  /**
   * PCI vendor id
   */
  vendorId: number
  /**
   * PCI device id
   */
  deviceId: number
  /**
   * Whether this is the GPU Chromium uses
   */
  active: boolean
  /**
   * Vendor name, often empty
   */
  vendorString?: string
  /**
   * Device name, often empty
   */
  deviceString?: string
  /**
   * Driver vendor
   */
  driverVendor?: string
  /**
   * Driver version
   */
  driverVersion?: string
}

/**
 * Subset of Electron's `app.getGPUInfo()` result, whose shape Chromium does not document
 */
export interface ElectronGpuInfo {
  /**
   * GPUs found in the system
   */
  gpuDevice?: ElectronGpuDevice[]
  /**
   * Loose GL and ANGLE attributes (glRenderer, glImplementationParts, displayType, ...)
   */
  auxAttributes?: Record<string, unknown>
}

/**
 * Electron's `app.getGPUFeatureStatus()`, feature name to Chromium status (e.g. "enabled_on")
 */
export type GpuFeatureStatus = Record<string, string>

/**
 * What the Electron main process reports about the GPU
 */
export interface ElectronGpuReport {
  /**
   * GPU info, or null when Chromium could not collect it
   */
  gpuInfo: ElectronGpuInfo | null
  /**
   * Chromium's per-feature acceleration status
   */
  featureStatus: GpuFeatureStatus
}

/**
 * How a Chromium GPU feature is being served
 */
export type GpuFeatureStatusClass = 'hardware' | 'software' | 'disabled' | 'unknown'

/**
 * GL details Chromium reports in `auxAttributes`
 */
export interface ElectronGlDetails {
  /**
   * GL renderer string
   */
  glRenderer?: string
  /**
   * GL vendor string
   */
  glVendor?: string
  /**
   * GL version string
   */
  glVersion?: string
  /**
   * GL implementation (e.g. "egl-angle")
   */
  glImplementation?: string
  /**
   * Backend ANGLE runs on (e.g. "vulkan")
   */
  angleBackend?: string
  /**
   * Display type (e.g. "ANGLE_OPENGL")
   */
  displayType?: string
}

/**
 * Everything the plain-text graphics summary is built from
 */
export interface GraphicsInfoSummaryData {
  /**
   * Cockpit version
   */
  cockpitVersion?: string
  /**
   * Browser user agent
   */
  userAgent?: string
  /**
   * WebGL renderer info, or null when WebGL is unavailable
   */
  webgl: WebGLRendererInfo | null
  /**
   * WebGPU adapter info, or null when WebGPU is unavailable
   */
  webgpu: WebGPUAdapterInfo | null
  /**
   * Electron GPU report, absent outside Electron
   */
  electron?: ElectronGpuReport | null
}

const backendPatterns: [RegExp, RendererBackend][] = [
  [/SwiftShader/i, 'SwiftShader'],
  [/Vulkan/i, 'Vulkan'],
  [/OpenGL ES|\bGLES/i, 'OpenGL ES'],
  [/OpenGL/i, 'OpenGL'],
  [/D3D11|Direct3D11/i, 'D3D11'],
  [/D3D9|Direct3D9/i, 'D3D9'],
  [/Metal/i, 'Metal'],
]

const softwareRenderers: [RegExp, string][] = [
  [/SwiftShader/i, 'SwiftShader'],
  [/llvmpipe/i, 'llvmpipe'],
  [/softpipe/i, 'softpipe'],
  [/lavapipe/i, 'lavapipe'],
  [/Basic Render Driver/i, 'Microsoft Basic Render Driver'],
  [/Software Rasterizer/i, 'Software Rasterizer'],
]

const pciVendorNames: Record<number, string> = {
  0x1002: 'AMD',
  0x106b: 'Apple',
  0x10de: 'NVIDIA',
  0x13b5: 'ARM',
  0x1414: 'Microsoft',
  0x1ae0: 'Google',
  0x5143: 'Qualcomm',
  0x8086: 'Intel',
}

/**
 * Text inside the outer parentheses of an ANGLE renderer string
 * @param {string} renderer Renderer string
 * @returns {string | undefined} The inner text, or undefined when the string is not an ANGLE one
 */
const angleInnerText = (renderer: string): string | undefined => {
  const prefix = /^ANGLE\s*\(/.exec(renderer)
  if (!prefix) return undefined
  const start = prefix[0].length
  let depth = 1
  for (let index = start; index < renderer.length; index++) {
    if (renderer[index] === '(') depth++
    if (renderer[index] === ')') depth--
    if (depth === 0) return renderer.slice(start, index)
  }
  return renderer.slice(start)
}

const splitTopLevelCommas = (text: string): string[] => {
  const parts: string[] = []
  let depth = 0
  let current = ''
  for (const char of text) {
    if (char === '(') depth++
    if (char === ')') depth = Math.max(0, depth - 1)
    if (char === ',' && depth === 0) {
      parts.push(current.trim())
      current = ''
      continue
    }
    current += char
  }
  parts.push(current.trim())
  return parts.filter((part) => part !== '')
}

/**
 * Named parts of an ANGLE renderer string
 */
interface AngleParts {
  /**
   * GPU vendor, the first part
   */
  vendor?: string
  /**
   * GPU or driver description, the middle part
   */
  renderer: string
  /**
   * Graphics API ANGLE translates to, the last part (e.g. "D3D11", "OpenGL ES 3.2")
   */
  backendHint?: string
}

/**
 * Split ANGLE's "<vendor>, <renderer>, <backend>", also accepting the older forms without vendor or backend
 * @param {string[]} parts Top-level comma-separated parts of the ANGLE string
 * @returns {AngleParts} The named parts
 */
const angleParts = (parts: string[]): AngleParts => {
  if (parts.length >= 3) {
    return { vendor: parts[0], renderer: parts.slice(1, -1).join(', '), backendHint: parts[parts.length - 1] }
  }
  if (parts.length === 2) return { vendor: parts[0], renderer: parts[1] }
  return { renderer: parts[0] ?? '' }
}

const detectBackend = (...candidates: (string | undefined)[]): RendererBackend => {
  for (const candidate of candidates) {
    const match = candidate ? backendPatterns.find(([pattern]) => pattern.test(candidate)) : undefined
    if (match) return match[1]
  }
  return 'Unknown'
}

/**
 * Break a WebGL renderer string down into backend, GPU and software-rendering details
 * @param {string} renderer Renderer string, preferably the unmasked one
 * @param {string} vendor Vendor string, used when the renderer string carries none
 * @returns {ParsedRenderer} The parsed renderer
 */
export const parseRendererString = (renderer: string, vendor?: string): ParsedRenderer => {
  // Firefox appends this to the renderers it sanitizes
  const trimmed = renderer.trim().replace(/,? or similar$/i, '')
  const angleInner = angleInnerText(trimmed)
  const parts = angleInner === undefined ? { renderer: trimmed } : angleParts(splitTopLevelCommas(angleInner))
  const software = softwareRenderers.find(([pattern]) => pattern.test(`${trimmed} ${vendor ?? ''}`))
  return {
    backend: detectBackend(parts.backendHint, parts.renderer),
    gpuVendor: (parts.vendor ?? vendor)?.trim() || undefined,
    gpuName: parts.renderer.replace(/\s*\(0x[0-9a-f]+\)/gi, '') || undefined,
    isAngle: angleInner !== undefined,
    isSoftware: software !== undefined,
    softwareReason: software?.[1],
  }
}

/**
 * Parse the renderer a WebGL context reports, preferring the unmasked strings
 * @param {WebGLRendererInfo} info WebGL renderer info
 * @returns {ParsedRenderer} The parsed renderer
 */
export const parseWebGLRenderer = (info: WebGLRendererInfo): ParsedRenderer => {
  return parseRendererString(info.unmaskedRenderer || info.renderer, info.unmaskedVendor || info.vendor)
}

const readRendererInfo = (
  gl: WebGLRenderingContextBase,
  contextType: WebGLRendererInfo['contextType']
): WebGLRendererInfo => {
  const debugInfo = gl.getExtension('WEBGL_debug_renderer_info')
  return {
    vendor: String(gl.getParameter(gl.VENDOR)),
    renderer: String(gl.getParameter(gl.RENDERER)),
    unmaskedVendor: debugInfo ? String(gl.getParameter(debugInfo.UNMASKED_VENDOR_WEBGL)) : undefined,
    unmaskedRenderer: debugInfo ? String(gl.getParameter(debugInfo.UNMASKED_RENDERER_WEBGL)) : undefined,
    version: String(gl.getParameter(gl.VERSION)),
    shadingLanguageVersion: String(gl.getParameter(gl.SHADING_LANGUAGE_VERSION)),
    contextType,
  }
}

/**
 * Read the renderer from a throwaway WebGL context, trying WebGL 2 before WebGL 1
 * @returns {WebGLRendererInfo | null} The renderer info, or null when no WebGL context can be created
 */
export const getWebGLRendererInfo = (): WebGLRendererInfo | null => {
  if (typeof document === 'undefined') return null
  const canvas = document.createElement('canvas')
  for (const contextType of ['webgl2', 'webgl'] as const) {
    let gl: WebGLRenderingContextBase | null = null
    try {
      gl = contextType === 'webgl2' ? canvas.getContext('webgl2') : canvas.getContext('webgl')
    } catch {
      gl = null
    }
    if (!gl) continue
    try {
      return readRendererInfo(gl, contextType)
    } catch {
      return null
    } finally {
      // Browsers cap the number of live WebGL contexts, so this one must not wait for garbage collection
      gl.getExtension('WEBGL_lose_context')?.loseContext()
    }
  }
  return null
}

/**
 * The part of WebGPU's `GPUAdapter` used here, so the WebGPU types are not needed
 */
interface GpuAdapterLike {
  /**
   * Adapter information, available since Chromium 127
   */
  info?: Partial<WebGPUAdapterInfo>
  /**
   * Whether the adapter is a fallback one, as older Chromium exposed it
   */
  isFallbackAdapter?: boolean
  /**
   * Adapter information as older Chromium exposed it
   */
  requestAdapterInfo?: () => Promise<Partial<WebGPUAdapterInfo>>
}

/**
 * The part of WebGPU's `navigator.gpu` used here
 */
interface GpuLike {
  /**
   * Request the default adapter, or null when there is none
   */
  requestAdapter: () => Promise<GpuAdapterLike | null>
}

/**
 * The part of `Navigator` used here
 */
interface NavigatorWithGpu {
  /**
   * WebGPU entry point, absent where the browser does not support it
   */
  gpu?: GpuLike
}

const queryWebGPUAdapterInfo = async (gpu: GpuLike): Promise<WebGPUAdapterInfo | null> => {
  const adapter = await gpu.requestAdapter()
  if (!adapter) return null
  // Chromium before 127 only offers the info through requestAdapterInfo()
  const info = adapter.info ?? (await adapter.requestAdapterInfo?.())
  if (!info) return null
  return {
    vendor: info.vendor ?? '',
    architecture: info.architecture ?? '',
    device: info.device ?? '',
    description: info.description ?? '',
    isFallbackAdapter: info.isFallbackAdapter ?? adapter.isFallbackAdapter,
  }
}

/**
 * Resolve to a fallback when a promise does not settle in time, passing its rejection through otherwise
 * @param {Promise<T>} promise Promise to wait for
 * @param {number} ms How long to wait, in milliseconds
 * @param {T} fallback Value to resolve to when the promise takes longer than `ms`
 * @returns {Promise<T>} The promise's result, or the fallback on timeout
 */
export const withTimeout = async <T>(promise: Promise<T>, ms: number, fallback: T): Promise<T> => {
  let timer: ReturnType<typeof setTimeout> | undefined
  const timeout = new Promise<T>((resolve) => {
    timer = setTimeout(() => resolve(fallback), ms)
  })
  try {
    return await Promise.race([promise, timeout])
  } finally {
    clearTimeout(timer)
  }
}

/**
 * Ask WebGPU for its default adapter and read what it reports about the GPU
 * @param {number} timeoutMs How long to wait for the adapter before giving up
 * @returns {Promise<WebGPUAdapterInfo | null>} The adapter info, or null when WebGPU is unavailable or too slow
 */
export const getWebGPUAdapterInfo = async (timeoutMs = 2000): Promise<WebGPUAdapterInfo | null> => {
  const gpu = typeof navigator === 'undefined' ? undefined : (navigator as NavigatorWithGpu).gpu
  if (!gpu) return null
  try {
    return await withTimeout(queryWebGPUAdapterInfo(gpu), timeoutMs, null)
  } catch {
    return null
  }
}

/**
 * Classify a Chromium GPU feature status (e.g. "enabled_on", "unavailable_software", "disabled_off_ok")
 * @param {string} value Status reported by `app.getGPUFeatureStatus()`
 * @returns {GpuFeatureStatusClass} How the feature is being served
 */
export const classifyFeatureStatus = (value: string): GpuFeatureStatusClass => {
  const status = value.toLowerCase()
  if (status.includes('software')) return 'software'
  if (status.startsWith('enabled')) return 'hardware'
  if (status.startsWith('disabled') || status.startsWith('unavailable')) return 'disabled'
  return 'unknown'
}

/**
 * Format a PCI id the way drivers and `lspci` show it
 * @param {number} id PCI vendor or device id
 * @returns {string} The id as a 4-digit hexadecimal (e.g. "0x10de")
 */
export const formatPciId = (id: number): string => `0x${id.toString(16).padStart(4, '0')}`

/**
 * Vendor name of a GPU device, falling back to the PCI vendor id when Chromium reports no name
 * @param {ElectronGpuDevice} device GPU device
 * @returns {string} The vendor name, or its PCI id when unknown
 */
export const gpuDeviceVendorName = (device: ElectronGpuDevice): string => {
  return device.vendorString?.trim() || pciVendorNames[device.vendorId] || formatPciId(device.vendorId)
}

const auxString = (aux: Record<string, unknown> | undefined, key: string): string | undefined => {
  const value = aux?.[key]
  return typeof value === 'string' && value !== '' ? value : undefined
}

const implementationPart = (parts: string, key: 'gl' | 'angle'): string | undefined => {
  const value = new RegExp(`\\b${key}=([^,)]*)`).exec(parts)?.[1].trim()
  return value && value !== 'none' ? value : undefined
}

/**
 * Pick the GL and ANGLE details out of Chromium's loose `auxAttributes`
 * @param {ElectronGpuInfo | null} gpuInfo Electron GPU info
 * @returns {ElectronGlDetails} The details Chromium reported
 */
export const getElectronGlDetails = (gpuInfo: ElectronGpuInfo | null): ElectronGlDetails => {
  const aux = gpuInfo?.auxAttributes
  // Chromium reports these as "(gl=egl-angle,angle=vulkan)", and as "(gl=none,angle=none)" when it collected none
  const implementationParts = auxString(aux, 'glImplementationParts') ?? ''
  return {
    glRenderer: auxString(aux, 'glRenderer'),
    glVendor: auxString(aux, 'glVendor'),
    glVersion: auxString(aux, 'glVersion'),
    glImplementation: implementationPart(implementationParts, 'gl'),
    angleBackend: implementationPart(implementationParts, 'angle'),
    displayType: auxString(aux, 'displayType'),
  }
}

const webglSummaryLines = (webgl: WebGLRendererInfo | null): string[] => {
  if (!webgl) return ['WebGL: not available']
  const parsed = parseWebGLRenderer(webgl)
  const software = parsed.isSoftware ? `yes (${parsed.softwareReason})` : 'no'
  return [
    `WebGL (${webgl.contextType}): ${webgl.version}`,
    `  Shading language: ${webgl.shadingLanguageVersion}`,
    `  Vendor: ${webgl.vendor}${webgl.unmaskedVendor ? ` / ${webgl.unmaskedVendor}` : ''}`,
    `  Renderer: ${webgl.renderer}${webgl.unmaskedRenderer ? ` / ${webgl.unmaskedRenderer}` : ''}`,
    `  Backend: ${parsed.backend}${parsed.isAngle ? ' (via ANGLE)' : ''}`,
    `  GPU: ${parsed.gpuName ?? 'unknown'}${parsed.gpuVendor ? ` (${parsed.gpuVendor})` : ''}`,
    `  Software rendering: ${software}`,
  ]
}

const webgpuSummaryLines = (webgpu: WebGPUAdapterInfo | null): string[] => {
  if (!webgpu) return ['WebGPU: not available (navigator.gpu missing or no adapter)']
  return [
    'WebGPU:',
    `  Vendor: ${webgpu.vendor}`,
    `  Architecture: ${webgpu.architecture}`,
    `  Device: ${webgpu.device}`,
    `  Description: ${webgpu.description}`,
    `  Fallback adapter: ${webgpu.isFallbackAdapter ?? 'unknown'}`,
  ]
}

const electronDeviceSummaryLine = (device: ElectronGpuDevice): string => {
  const name = device.deviceString || formatPciId(device.deviceId)
  const driver = [device.driverVendor, device.driverVersion].filter(Boolean).join(' ') || 'unknown'
  return `  - ${gpuDeviceVendorName(device)} ${name}, driver ${driver}${device.active ? ' (active)' : ''}`
}

const electronSummaryLines = (electron: ElectronGpuReport): string[] => {
  const devices = electron.gpuInfo?.gpuDevice ?? []
  const gl = getElectronGlDetails(electron.gpuInfo)
  const glLines = Object.entries(gl)
    .filter(([, value]) => value !== undefined)
    .map(([key, value]) => `  ${key}: ${value}`)
  const featureLines = Object.entries(electron.featureStatus)
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([feature, status]) => `  ${feature}: ${status} (${classifyFeatureStatus(status)})`)
  return [
    'Electron GPU devices:',
    ...(devices.length > 0 ? devices.map(electronDeviceSummaryLine) : ['  none reported']),
    'Electron GL:',
    ...(glLines.length > 0 ? glLines : ['  none reported']),
    'GPU feature status:',
    ...(featureLines.length > 0 ? featureLines : ['  none reported']),
  ]
}

/**
 * Plain-text graphics summary, for pasting into bug reports
 * @param {GraphicsInfoSummaryData} data Graphics information collected so far
 * @returns {string} The multi-line summary
 */
export const buildGraphicsInfoSummary = (data: GraphicsInfoSummaryData): string => {
  const sections = [
    [`Cockpit version: ${data.cockpitVersion ?? 'unknown'}`, `User agent: ${data.userAgent ?? 'unknown'}`],
    webglSummaryLines(data.webgl),
    webgpuSummaryLines(data.webgpu),
  ]
  if (data.electron) sections.push(electronSummaryLines(data.electron))
  return sections.map((lines) => lines.join('\n')).join('\n\n')
}
