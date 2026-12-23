import { afterEach, describe, expect, test, vi } from 'vitest'

import {
  type ElectronGpuReport,
  type WebGLRendererInfo,
  buildGraphicsInfoSummary,
  classifyFeatureStatus,
  getElectronGlDetails,
  gpuDeviceVendorName,
  parseRendererString,
  withTimeout,
} from '@/libs/graphics-info'

describe('parseRendererString', () => {
  test('reads D3D11 ANGLE strings and strips the device id', () => {
    const parsed = parseRendererString(
      'ANGLE (NVIDIA, NVIDIA GeForce RTX 3080 (0x00002206) Direct3D11 vs_5_0 ps_5_0, D3D11)'
    )
    expect(parsed).toMatchObject({
      backend: 'D3D11',
      gpuVendor: 'NVIDIA',
      gpuName: 'NVIDIA GeForce RTX 3080 Direct3D11 vs_5_0 ps_5_0',
      isAngle: true,
      isSoftware: false,
    })
    expect(parsed.softwareReason).toBeUndefined()
  })

  test('reads OpenGL ANGLE strings', () => {
    const parsed = parseRendererString(
      'ANGLE (NVIDIA Corporation, NVIDIA GeForce RTX 3080/PCIe/SSE2, OpenGL 4.5.0 NVIDIA 550.54.14)'
    )
    expect(parsed).toMatchObject({
      backend: 'OpenGL',
      gpuVendor: 'NVIDIA Corporation',
      gpuName: 'NVIDIA GeForce RTX 3080/PCIe/SSE2',
      isSoftware: false,
    })
  })

  test('flags SwiftShader as software rendering', () => {
    const parsed = parseRendererString(
      'ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device (Subzero) (0x0000C0DE)), SwiftShader driver)'
    )
    expect(parsed).toMatchObject({
      backend: 'SwiftShader',
      gpuName: 'Vulkan 1.3.0 (SwiftShader Device (Subzero))',
      isSoftware: true,
      softwareReason: 'SwiftShader',
    })
  })

  test('reads Metal ANGLE strings', () => {
    const parsed = parseRendererString('ANGLE (Apple, ANGLE Metal Renderer: Apple M2, Unspecified Version)')
    expect(parsed).toMatchObject({
      backend: 'Metal',
      gpuVendor: 'Apple',
      gpuName: 'ANGLE Metal Renderer: Apple M2',
      isSoftware: false,
    })
  })

  test('flags llvmpipe as software rendering, inside ANGLE or raw', () => {
    const angle = parseRendererString('ANGLE (Mesa, llvmpipe (LLVM 15.0.7, 256 bits), OpenGL 4.5)')
    expect(angle).toMatchObject({
      backend: 'OpenGL',
      gpuName: 'llvmpipe (LLVM 15.0.7, 256 bits)',
      isAngle: true,
      isSoftware: true,
      softwareReason: 'llvmpipe',
    })
    const raw = parseRendererString('llvmpipe (LLVM 15.0.7, 256 bits)')
    expect(raw).toMatchObject({ backend: 'Unknown', isAngle: false, isSoftware: true, softwareReason: 'llvmpipe' })
  })

  test('reads Vulkan ANGLE strings', () => {
    const parsed = parseRendererString('ANGLE (NVIDIA, Vulkan 1.3.277 (NVIDIA GeForce RTX 3080 (0x00002206)), NVIDIA)')
    expect(parsed).toMatchObject({
      backend: 'Vulkan',
      gpuName: 'Vulkan 1.3.277 (NVIDIA GeForce RTX 3080)',
      isSoftware: false,
    })
  })

  test('keeps commas inside nested parentheses within the renderer part', () => {
    const parsed = parseRendererString(
      'ANGLE (AMD, AMD Radeon RX 6800 XT (radeonsi, navi21, LLVM 17.0.6, DRM 3.54, 6.5.0), OpenGL 4.6)'
    )
    expect(parsed).toMatchObject({
      backend: 'OpenGL',
      gpuVendor: 'AMD',
      gpuName: 'AMD Radeon RX 6800 XT (radeonsi, navi21, LLVM 17.0.6, DRM 3.54, 6.5.0)',
      isSoftware: false,
    })
  })

  test('keeps the Mesa driver details in the GPU name', () => {
    const parsed = parseRendererString('ANGLE (AMD, AMD Radeon RX 6400 (radeonsi navi24 ACO), OpenGL ES 3.2)')
    expect(parsed).toMatchObject({
      backend: 'OpenGL ES',
      gpuName: 'AMD Radeon RX 6400 (radeonsi navi24 ACO)',
      isSoftware: false,
    })
  })

  test('reads D3D9 ANGLE strings', () => {
    const parsed = parseRendererString('ANGLE (Intel, Intel(R) UHD Graphics 620 Direct3D9Ex vs_3_0 ps_3_0, D3D9Ex)')
    expect(parsed).toMatchObject({
      backend: 'D3D9',
      gpuVendor: 'Intel',
      gpuName: 'Intel(R) UHD Graphics 620 Direct3D9Ex vs_3_0 ps_3_0',
    })
  })

  test('tells OpenGL ES apart from OpenGL', () => {
    const parsed = parseRendererString('ANGLE (Intel, Mesa Intel(R) UHD Graphics 620 (KBL GT2), OpenGL ES 3.2)')
    expect(parsed).toMatchObject({ backend: 'OpenGL ES', gpuName: 'Mesa Intel(R) UHD Graphics 620 (KBL GT2)' })
  })

  test('flags the Microsoft Basic Render Driver as software rendering', () => {
    const angle = parseRendererString(
      'ANGLE (Microsoft, Microsoft Basic Render Driver (0x0000008C) Direct3D11 vs_5_0 ps_5_0, D3D11)'
    )
    expect(angle).toMatchObject({
      backend: 'D3D11',
      gpuName: 'Microsoft Basic Render Driver Direct3D11 vs_5_0 ps_5_0',
      isSoftware: true,
      softwareReason: 'Microsoft Basic Render Driver',
    })
    expect(parseRendererString('Microsoft Basic Render Driver').isSoftware).toBe(true)
  })

  test('reads plain non-ANGLE strings, taking the vendor from the vendor string', () => {
    expect(parseRendererString('Mali-G78', 'ARM')).toEqual({
      backend: 'Unknown',
      gpuVendor: 'ARM',
      gpuName: 'Mali-G78',
      isAngle: false,
      isSoftware: false,
      softwareReason: undefined,
    })
    expect(parseRendererString('Apple GPU', 'Apple Inc.')).toMatchObject({
      backend: 'Unknown',
      gpuVendor: 'Apple Inc.',
      gpuName: 'Apple GPU',
      isAngle: false,
      isSoftware: false,
    })
    expect(parseRendererString('NVIDIA GeForce RTX 3080 (0x00002206)').gpuName).toBe('NVIDIA GeForce RTX 3080')
  })

  test("drops Firefox's sanitization suffix", () => {
    const parsed = parseRendererString('ANGLE (NVIDIA, NVIDIA GeForce GTX 980 Direct3D11 vs_5_0 ps_5_0), or similar')
    expect(parsed).toMatchObject({
      backend: 'D3D11',
      gpuName: 'NVIDIA GeForce GTX 980 Direct3D11 vs_5_0 ps_5_0',
      isAngle: true,
    })
  })

  test('copes with empty and unbalanced strings', () => {
    expect(parseRendererString('')).toMatchObject({ backend: 'Unknown', gpuName: undefined, isSoftware: false })
    expect(parseRendererString('ANGLE (Intel, Intel(R) Iris Xe Graphics, D3D11')).toMatchObject({
      backend: 'D3D11',
      gpuName: 'Intel(R) Iris Xe Graphics',
    })
  })
})

describe('withTimeout', () => {
  afterEach(() => {
    vi.useRealTimers()
  })

  test('resolves to the result when the promise settles in time, leaving no timer behind', async () => {
    vi.useFakeTimers()
    await expect(withTimeout(Promise.resolve('done'), 1000, 'fallback')).resolves.toBe('done')
    expect(vi.getTimerCount()).toBe(0)
  })

  test('resolves to the fallback when the promise takes too long', async () => {
    vi.useFakeTimers()
    const result = withTimeout(new Promise<string>(() => undefined), 1000, 'fallback')
    vi.advanceTimersByTime(1000)
    await expect(result).resolves.toBe('fallback')
  })

  test('passes rejections through', async () => {
    await expect(withTimeout(Promise.reject(new Error('failed')), 1000, null)).rejects.toThrow('failed')
  })
})

describe('classifyFeatureStatus', () => {
  test.each([
    ['enabled', 'hardware'],
    ['enabled_on', 'hardware'],
    ['enabled_readback', 'hardware'],
    ['enabled_force', 'hardware'],
    ['unavailable_software', 'software'],
    ['disabled_software', 'software'],
    ['disabled_off', 'disabled'],
    ['disabled_off_ok', 'disabled'],
    ['unavailable_off', 'disabled'],
    ['unavailable_off_ok', 'disabled'],
    ['something_new', 'unknown'],
  ])('classifies %s as %s', (value, expected) => {
    expect(classifyFeatureStatus(value)).toBe(expected)
  })
})

describe('Electron GPU helpers', () => {
  test('names the vendor from its PCI id when Chromium reports no name', () => {
    expect(gpuDeviceVendorName({ vendorId: 0x10de, deviceId: 0x2206, active: true })).toBe('NVIDIA')
    expect(gpuDeviceVendorName({ vendorId: 0x10de, deviceId: 0x2206, active: true, vendorString: 'NV' })).toBe('NV')
    expect(gpuDeviceVendorName({ vendorId: 0xabc, deviceId: 0x1, active: false })).toBe('0x0abc')
  })

  test('splits populated GL implementation parts', () => {
    const details = getElectronGlDetails({
      auxAttributes: { glImplementationParts: '(gl=egl-angle,angle=vulkan)', glRenderer: 'ANGLE (...)', glVendor: '' },
    })
    expect(details).toMatchObject({ glImplementation: 'egl-angle', angleBackend: 'vulkan', glRenderer: 'ANGLE (...)' })
    expect(details.glVendor).toBeUndefined()
  })

  test('treats "none" and missing GL implementation parts as not reported', () => {
    const noneReported = {
      glRenderer: undefined,
      glVendor: undefined,
      glVersion: undefined,
      glImplementation: undefined,
      angleBackend: undefined,
      displayType: undefined,
    }
    expect(getElectronGlDetails({ auxAttributes: { glImplementationParts: '(gl=none,angle=none)' } })).toEqual(
      noneReported
    )
    expect(getElectronGlDetails({ auxAttributes: { glImplementationParts: '(gl=,angle=)' } })).toEqual(noneReported)
    expect(getElectronGlDetails(null)).toEqual({
      glRenderer: undefined,
      glVendor: undefined,
      glVersion: undefined,
      glImplementation: undefined,
      angleBackend: undefined,
      displayType: undefined,
    })
  })
})

describe('buildGraphicsInfoSummary', () => {
  const webgl: WebGLRendererInfo = {
    vendor: 'WebKit',
    renderer: 'WebKit WebGL',
    unmaskedVendor: 'Google Inc. (Google)',
    unmaskedRenderer: 'ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device (Subzero) (0x0000C0DE)), SwiftShader driver)',
    version: 'WebGL 2.0 (OpenGL ES 3.0 Chromium)',
    shadingLanguageVersion: 'WebGL GLSL ES 3.00 (OpenGL ES GLSL ES 3.0 Chromium)',
    contextType: 'webgl2',
  }

  test('reports the browser-side information, and missing APIs as not available', () => {
    const summary = buildGraphicsInfoSummary({ cockpitVersion: '1.2.3', userAgent: 'TestAgent', webgl, webgpu: null })
    expect(summary).toContain('Cockpit version: 1.2.3')
    expect(summary).toContain('User agent: TestAgent')
    expect(summary).toContain('WebGL (webgl2): WebGL 2.0 (OpenGL ES 3.0 Chromium)')
    expect(summary).toContain('Backend: SwiftShader (via ANGLE)')
    expect(summary).toContain('Software rendering: yes (SwiftShader)')
    expect(summary).toContain('WebGPU: not available (navigator.gpu missing or no adapter)')
    expect(summary).not.toContain('Electron')
    expect(buildGraphicsInfoSummary({ webgl: null, webgpu: null })).toContain('WebGL: not available')
  })

  test('reports the Electron devices, GL details and feature status', () => {
    const electron: ElectronGpuReport = {
      gpuInfo: {
        gpuDevice: [
          { vendorId: 0x8086, deviceId: 0x5917, active: false },
          { vendorId: 0x10de, deviceId: 0x2206, active: true, driverVendor: 'NVIDIA', driverVersion: '550.54.14' },
        ],
        auxAttributes: { glImplementationParts: '(gl=egl-angle,angle=opengl)' },
      },
      featureStatus: { webgl: 'enabled', gpu_compositing: 'unavailable_software' },
    }
    const summary = buildGraphicsInfoSummary({
      webgl,
      webgpu: { vendor: 'nvidia', architecture: 'ampere', device: '', description: '', isFallbackAdapter: false },
      electron,
    })
    expect(summary).toContain('Vendor: nvidia')
    expect(summary).toContain('Fallback adapter: false')
    expect(summary).toContain('- Intel 0x5917, driver unknown\n')
    expect(summary).toContain('- NVIDIA 0x2206, driver NVIDIA 550.54.14 (active)')
    expect(summary).toContain('angleBackend: opengl')
    expect(summary).toContain('gpu_compositing: unavailable_software (software)\n  webgl: enabled (hardware)')
  })

  test('does not report GL implementation parts Chromium left as "none"', () => {
    const summary = buildGraphicsInfoSummary({
      webgl,
      webgpu: null,
      electron: {
        gpuInfo: {
          gpuDevice: [{ vendorId: 0x1002, deviceId: 0x743f, active: true }],
          auxAttributes: { glImplementationParts: '(gl=none,angle=none)' },
        },
        featureStatus: {},
      },
    })
    expect(summary).not.toContain('glImplementation')
    expect(summary).not.toContain('angleBackend')
    expect(summary).toContain('Electron GL:\n  none reported')
  })
})
