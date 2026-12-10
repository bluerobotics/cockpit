import { meshInstanceBytes } from '@/libs/map/external-map-mesh-layout'
import {
  type MapMesh,
  type MapMeshDrawRange,
  type MapMeshPage,
  type MapMeshRenderer,
  type MapMeshStore,
  meshDrawRanges,
} from '@/libs/map/external-map-meshes'

/**
 * Canvas area a mesh is drawn for
 */
export interface MapMeshView {
  /**
   * Width, in canvas pixels
   */
  width: number
  /**
   * Height, in canvas pixels
   */
  height: number
  /**
   * EPSG:3857 easting of the area's top-left corner, in meters
   */
  originX: number
  /**
   * EPSG:3857 northing of the area's top-left corner, in meters
   */
  originY: number
  /**
   * Meters one canvas pixel spans
   */
  metresPerPixel: number
}

/**
 * A mesh to draw, and the opacity it is mixed over the meshes drawn before it at
 */
export interface MapMeshDraw {
  /**
   * The mesh
   */
  mesh: MapMesh
  /**
   * Its opacity, from 0 to 1
   */
  opacity: number
}

/**
 * Rectangle of a {@link MapMeshView}, in canvas pixels from its top-left corner
 */
export interface MapMeshDrawnArea {
  /**
   * Left column
   */
  x: number
  /**
   * Top row
   */
  y: number
  /**
   * Width, in canvas pixels
   */
  width: number
  /**
   * Height, in canvas pixels
   */
  height: number
}

const vertexShaderSource = `#version 300 es
layout(location = 0) in vec4 corners01;
layout(location = 1) in vec4 corners23;
layout(location = 2) in vec4 uv01;
layout(location = 3) in vec4 uv23;
layout(location = 4) in vec4 tint;
uniform vec2 offset;
uniform vec2 scale;
uniform int firstSlot;
uniform int stripsPerRow;
uniform vec2 stripSize;
out vec2 uv;
flat out vec2 stripOrigin;
flat out vec4 quadTint;
void main() {
  // Ring-order corners, visited 0, 1, 3, 2 as a triangle strip.
  int corner = gl_VertexID < 2 ? gl_VertexID : 5 - gl_VertexID;
  vec2 position = corner == 0 ? corners01.xy : corner == 1 ? corners01.zw : corner == 2 ? corners23.xy : corners23.zw;
  uv = corner == 0 ? uv01.xy : corner == 1 ? uv01.zw : corner == 2 ? uv23.xy : uv23.zw;
  int slot = firstSlot + gl_InstanceID;
  stripOrigin = vec2(slot % stripsPerRow, slot / stripsPerRow) * stripSize;
  quadTint = tint;
  gl_Position = vec4((position + offset) * scale + vec2(-1.0, 1.0), 0.0, 1.0);
}`

const fragmentShaderSource = `#version 300 es
precision highp float;
uniform sampler2D texels;
uniform sampler2D palette;
uniform bool paletted;
uniform vec2 stripSize;
uniform vec2 pageSize;
uniform vec2 alphaCurve;
in vec2 uv;
flat in vec2 stripOrigin;
flat in vec4 quadTint;
out vec4 color;
void main() {
  // Kept on the strip's own texel centers, so linear filtering never blends in a neighboring strip.
  vec2 inStrip = clamp(uv, vec2(0.5), stripSize - 0.5);
  vec4 texel = texture(texels, (stripOrigin + inStrip) / pageSize);
  vec4 straight = paletted ? texture(palette, vec2((texel.r * 255.0 + 0.5) / 256.0, 0.5)) : texel;
  straight *= quadTint;
  // Empty texels stay transparent at any range, and the rest are hidden below alphaCurve.x and opaque from
  // alphaCurve.y, eased between, or cut at alphaCurve.x when alphaCurve.y is not above it, where smoothstep is
  // undefined. A hidden texel still covers its pixel, so it mixes transparency into what older quads drew there.
  float a = clamp(straight.a, 0.0, 1.0);
  vec2 curve = clamp(alphaCurve, 0.0, 1.0);
  float alpha = a > 0.0 ? (curve.y <= curve.x ? step(curve.x, a) : smoothstep(curve.x, curve.y, a)) : 0.0;
  // Premultiplied, and mixed into what older quads of the mesh drew by the blend state render() sets.
  color = vec4(straight.rgb * alpha, alpha);
}`

// One triangle covering the viewport.
const compositeVertexShaderSource = `#version 300 es
void main() {
  gl_Position = vec4(gl_VertexID == 1 ? 3.0 : -1.0, gl_VertexID == 2 ? 3.0 : -1.0, 0.0, 1.0);
}`

const compositeFragmentShaderSource = `#version 300 es
precision highp float;
uniform sampler2D scratch;
uniform float opacity;
out vec4 color;
void main() {
  // Premultiplied, so the blend state render() sets mixes it in as a 2D canvas' source-over at that globalAlpha does.
  color = texelFetch(scratch, ivec2(gl_FragCoord.xy), 0) * opacity;
}`

const uniformNames = [
  'offset',
  'scale',
  'firstSlot',
  'stripsPerRow',
  'stripSize',
  'pageSize',
  'paletted',
  'alphaCurve',
] as const

const softwareRendererPattern = /swiftshader|llvmpipe|softpipe|microsoft basic render|software/i

// The drawing buffer is resized in steps of this many pixels, and grown by at least a quarter, as a resize costs
// milliseconds, and on some drivers so does every copy out of it, in proportion to its whole area.
const drawingBufferStep = 128
const drawingBufferGrowth = 1.25
// It is shrunk at most this often, to the largest area drawn since, when that is no more than half of it.
const drawingBufferShrinkMs = 2000

const bucketed = (pixels: number): number => Math.ceil(pixels / drawingBufferStep) * drawingBufferStep

/**
 * Why a renderer stopped drawing: its context was lost, or was restored but could not be set up again
 */
export type MapMeshGlProblem = 'lost' | 'unrestorable'

/**
 * Weight with which a quad mixes into what older quads of its mesh drew beneath it, wherever it is not the first to
 * cover a pixel: identical readings stay exactly as one, a changed reading moves the pixel 60% of the way to it, so
 * after 3 changed readings less than 7% of the old one is left.
 */
export const meshMixWeight = 0.6

// Location, components, type, normalized and byte offset of each per-instance attribute.
const instanceAttributes: [number, number, 'FLOAT' | 'UNSIGNED_BYTE', boolean, number][] = [
  [0, 4, 'FLOAT', false, 0],
  [1, 4, 'FLOAT', false, 16],
  [2, 4, 'FLOAT', false, 32],
  [3, 4, 'FLOAT', false, 48],
  [4, 4, 'UNSIGNED_BYTE', true, 64],
]

/**
 * GPU copy of a mesh page
 */
interface GpuPage {
  /**
   * Instance data of every slot
   */
  buffer: WebGLBuffer
  /**
   * Texels of every slot
   */
  texture: WebGLTexture
}

/**
 * GPU copy of a mesh
 */
interface GpuMesh {
  /**
   * 256x1 palette texture
   */
  palette: WebGLTexture
  /**
   * Pages uploaded so far, by index
   */
  pages: Map<number, GpuPage>
}

/**
 * Framebuffer each mesh is drawn into on its own, before it is mixed into the drawing buffer at its opacity
 */
interface Scratch {
  /**
   * The framebuffer
   */
  framebuffer: WebGLFramebuffer
  /**
   * Its RGBA8 color, bound to texture unit 2
   */
  texture: WebGLTexture
  /**
   * Its depth and stencil
   */
  stencil: WebGLRenderbuffer
  /**
   * Width of both
   */
  width: number
  /**
   * Height of both
   */
  height: number
}

/**
 * Slots of one page drawn by one call, with the page's GPU copy
 */
interface GpuDrawRange extends MapMeshDrawRange {
  /**
   * GPU copy of the page
   */
  gpuPage: GpuPage
}

/**
 * A mesh's pages in a view, and the part of the view they can cover
 */
interface CulledMesh extends MapMeshDraw {
  /**
   * Its GPU copy
   */
  gpu: GpuMesh
  /**
   * Its slots in pages in view
   */
  ranges: GpuDrawRange[]
  /**
   * EPSG:3857 meters from the view's top-left corner east to the mesh's anchor
   */
  offsetX: number
  /**
   * EPSG:3857 meters from the view's top-left corner north to the mesh's anchor
   */
  offsetY: number
  /**
   * Part of the view its pages in view can cover
   */
  area: MapMeshDrawnArea
}

const formats = {
  r8: { internal: 'R8', format: 'RED' },
  rgba8: { internal: 'RGBA8', format: 'RGBA' },
} as const

// WebGL only returns null from its create calls once the context is lost, which every caller checks for first.
const created = <T>(object: T | null): T => {
  if (object === null) throw new Error('The WebGL2 context was lost.')
  return object
}

const compileProgram = (gl: WebGL2RenderingContext, vertexSource: string, fragmentSource: string): WebGLProgram => {
  const program = created(gl.createProgram())
  for (const [type, source] of [
    [gl.VERTEX_SHADER, vertexSource],
    [gl.FRAGMENT_SHADER, fragmentSource],
  ] as const) {
    const shader = gl.createShader(type)
    if (!shader) throw new Error('Could not create a shader.')
    gl.shaderSource(shader, source)
    gl.compileShader(shader)
    gl.attachShader(program, shader)
  }
  gl.linkProgram(program)
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(program) ?? '')
  return program
}

/**
 * Draws map meshes with one WebGL2 context shared by every map, keeping the GPU copy of a {@link MapMeshStore}
 * in sync with it, and rebuilding that copy from the store when the context is lost and restored.
 */
export class MapMeshGlRenderer implements MapMeshRenderer {
  private program!: WebGLProgram
  private uniforms!: Record<(typeof uniformNames)[number], WebGLUniformLocation | null>
  private vertexArray!: WebGLVertexArrayObject
  private compositeProgram!: WebGLProgram
  private compositeOpacity!: WebGLUniformLocation | null
  private compositeVertexArray!: WebGLVertexArrayObject
  private scratch?: Scratch
  private peakWidth = 0
  private peakHeight = 0
  private peakSince = performance.now()
  private readonly meshes = new Map<string, GpuMesh>()
  private readonly problemListeners = new Set<(problem: MapMeshGlProblem) => void>()
  private broken = false
  /**
   * Whether the browser draws with a software renderer rather than the graphics card, which makes meshes slow
   */
  readonly software: boolean

  /**
   * @param {HTMLCanvasElement} canvas - Detached canvas the context belongs to
   * @param {WebGL2RenderingContext} gl - The context
   * @param {MapMeshStore} store - The meshes to draw
   */
  constructor(
    readonly canvas: HTMLCanvasElement,
    private readonly gl: WebGL2RenderingContext,
    private readonly store: MapMeshStore
  ) {
    // Browsers that hide the unmasked name may still name a software renderer in the plain one.
    const debugInfo = gl.getExtension('WEBGL_debug_renderer_info')
    const rendererName: unknown = gl.getParameter(debugInfo ? debugInfo.UNMASKED_RENDERER_WEBGL : gl.RENDERER)
    this.software = typeof rendererName === 'string' && softwareRendererPattern.test(rendererName)
    this.setUp()
    canvas.addEventListener('webglcontextlost', (event) => {
      event.preventDefault()
      console.warn('[MapMeshes] The WebGL2 context was lost, so meshes are not drawn until it is restored.')
      this.report('lost')
    })
    canvas.addEventListener('webglcontextrestored', () => {
      this.meshes.clear()
      this.scratch = undefined
      try {
        this.setUp()
      } catch (error) {
        this.broken = true
        console.error('[MapMeshes] The restored WebGL2 context could not be set up, so meshes are not drawn.', error)
        this.report('unrestorable')
        return
      }
      store.markAllDirty()
      console.info('[MapMeshes] The WebGL2 context was restored, so meshes are uploaded again.')
    })
    // Freed right away rather than on the next render, which never comes once no mesh is left to draw.
    store.subscribe(({ id, released }) => released && this.releaseMesh(id))
  }

  /**
   * Calls a listener whenever the renderer stops drawing, so the interface can tell the user why
   * @param {(problem: MapMeshGlProblem) => void} listener - Called with the problem
   * @returns {() => void} Stops calling the listener
   */
  onProblem(listener: (problem: MapMeshGlProblem) => void): () => void {
    this.problemListeners.add(listener)
    return () => this.problemListeners.delete(listener)
  }

  /**
   * Draws meshes for an area of a map, each mixed over the ones before it at its opacity, as a 2D canvas' source-over
   * at that globalAlpha does. Only the part of the area their pages in view can cover is drawn, in the bottom-left
   * corner of {@link canvas} of its size, which stays valid until the current task ends.
   * @param {MapMeshDraw[]} meshes - The meshes, bottom first
   * @param {MapMeshView} view - Area of the map
   * @param {[number, number]} alphaCurve - The map's transparency range [hideBelow, opaqueAbove], drawing
   * each texel's alpha a > 0 as smoothstep(hideBelow, opaqueAbove, a), or as step(hideBelow, a) when opaqueAbove is
   * not above hideBelow
   * @returns {MapMeshDrawnArea | undefined} The part of the area drawn, or undefined when nothing was
   */
  render(
    meshes: readonly MapMeshDraw[],
    view: MapMeshView,
    alphaCurve: readonly [number, number]
  ): MapMeshDrawnArea | undefined {
    const { gl } = this
    if (this.broken || gl.isContextLost()) return undefined
    this.store.flush(this)
    const culled = meshes.flatMap(({ mesh, opacity }) => this.culled(mesh, opacity, view) ?? [])
    // Before any GL work, so a mesh out of every map's view costs no buffer clear on each of their redraws.
    if (culled.length === 0) return undefined

    const x = Math.min(...culled.map(({ area }) => area.x))
    const y = Math.min(...culled.map(({ area }) => area.y))
    const width = Math.max(...culled.map(({ area }) => area.x + area.width)) - x
    const height = Math.max(...culled.map(({ area }) => area.y + area.height)) - y
    const area = { x, y, width, height }
    this.fitDrawingBuffer(width, height)
    const scratch = this.scratchFor(width, height)
    gl.viewport(0, 0, width, height)
    gl.bindFramebuffer(gl.FRAMEBUFFER, null)
    gl.clearColor(0, 0, 0, 0)
    gl.clearStencil(0)
    gl.clear(gl.COLOR_BUFFER_BIT)
    for (const culledMesh of culled) {
      gl.bindFramebuffer(gl.FRAMEBUFFER, scratch.framebuffer)
      gl.clear(gl.COLOR_BUFFER_BIT | gl.STENCIL_BUFFER_BIT)
      this.drawMesh(culledMesh, area, view.metresPerPixel, alphaCurve)
      // Premultiplied source-over, as the composite program outputs.
      gl.bindFramebuffer(gl.FRAMEBUFFER, null)
      gl.disable(gl.STENCIL_TEST)
      gl.enable(gl.BLEND)
      gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA)
      gl.useProgram(this.compositeProgram)
      gl.bindVertexArray(this.compositeVertexArray)
      gl.uniform1f(this.compositeOpacity, culledMesh.opacity)
      gl.drawArrays(gl.TRIANGLES, 0, 3)
    }
    return area
  }

  /**
   * Frees everything held on the GPU for a mesh, if anything is
   * @param {string} id - Id of the mesh
   */
  releaseMesh(id: string): void {
    const gpu = this.meshes.get(id)
    if (!gpu) return
    this.gl.deleteTexture(gpu.palette)
    gpu.pages.forEach((page) => {
      this.gl.deleteBuffer(page.buffer)
      this.gl.deleteTexture(page.texture)
    })
    this.meshes.delete(id)
  }

  /* eslint-disable jsdoc/require-jsdoc -- MapMeshRenderer methods, documented there, then private helpers. */
  uploadSettings(mesh: MapMesh): void {
    const { gl } = this
    const gpu = this.gpuMesh(mesh)
    gl.bindTexture(gl.TEXTURE_2D, gpu.palette)
    gl.pixelStorei(gl.UNPACK_ROW_LENGTH, 0)
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, 256, 1, gl.RGBA, gl.UNSIGNED_BYTE, mesh.palette)
    gpu.pages.forEach((page) => this.setFilter(page.texture, mesh))
  }

  uploadPage(mesh: MapMesh, page: MapMeshPage): void {
    const { gl } = this
    const gpu = this.gpuMesh(mesh)
    const { internal, format } = formats[mesh.format]
    let gpuPage = gpu.pages.get(page.index)
    let slots = page.dirtySlots
    let texels = page.dirtyTexels
    if (!gpuPage) {
      const buffer = created(gl.createBuffer())
      gl.bindBuffer(gl.ARRAY_BUFFER, buffer)
      gl.bufferData(gl.ARRAY_BUFFER, page.instances.byteLength, gl.DYNAMIC_DRAW)
      const texture = created(gl.createTexture())
      gl.bindTexture(gl.TEXTURE_2D, texture)
      gl.texStorage2D(gl.TEXTURE_2D, 1, gl[internal], page.width, page.height)
      this.setFilter(texture, mesh)
      gpuPage = { buffer, texture }
      gpu.pages.set(page.index, gpuPage)
      slots = [0, page.slotCount]
      texels = { x0: 0, y0: 0, x1: page.width, y1: page.height }
    }
    if (slots) {
      const [first, end] = slots
      gl.bindBuffer(gl.ARRAY_BUFFER, gpuPage.buffer)
      const offset = first * meshInstanceBytes
      const length = (end - first) * meshInstanceBytes
      gl.bufferSubData(gl.ARRAY_BUFFER, offset, page.instances, offset, length)
    }
    if (texels) {
      const { x0, y0, x1, y1 } = texels
      gl.bindTexture(gl.TEXTURE_2D, gpuPage.texture)
      gl.pixelStorei(gl.UNPACK_ROW_LENGTH, page.width)
      const offset = (y0 * page.width + x0) * mesh.bytesPerTexel
      gl.texSubImage2D(gl.TEXTURE_2D, 0, x0, y0, x1 - x0, y1 - y0, gl[format], gl.UNSIGNED_BYTE, page.texels, offset)
    }
  }

  private report(problem: MapMeshGlProblem): void {
    this.problemListeners.forEach((listener) => listener(problem))
  }

  private setUp(): void {
    const { gl } = this
    this.program = compileProgram(gl, vertexShaderSource, fragmentShaderSource)
    this.uniforms = Object.fromEntries(
      uniformNames.map((name) => [name, gl.getUniformLocation(this.program, name)])
    ) as typeof this.uniforms
    gl.useProgram(this.program)
    gl.uniform1i(gl.getUniformLocation(this.program, 'texels'), 0)
    gl.uniform1i(gl.getUniformLocation(this.program, 'palette'), 1)
    this.vertexArray = created(gl.createVertexArray())
    gl.bindVertexArray(this.vertexArray)
    for (const [location] of instanceAttributes) {
      gl.enableVertexAttribArray(location)
      gl.vertexAttribDivisor(location, 1)
    }
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1)

    this.compositeProgram = compileProgram(gl, compositeVertexShaderSource, compositeFragmentShaderSource)
    this.compositeOpacity = gl.getUniformLocation(this.compositeProgram, 'opacity')
    gl.useProgram(this.compositeProgram)
    // A unit the mesh program never samples, so the scratch texture can stay bound while meshes are drawn into it.
    gl.uniform1i(gl.getUniformLocation(this.compositeProgram, 'scratch'), 2)
    // Without attributes, for its one triangle.
    this.compositeVertexArray = created(gl.createVertexArray())
  }

  private gpuMesh(mesh: MapMesh): GpuMesh {
    const existing = this.meshes.get(mesh.id)
    if (existing) return existing
    const { gl } = this
    const palette = created(gl.createTexture())
    gl.bindTexture(gl.TEXTURE_2D, palette)
    gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA8, 256, 1)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
    const gpu = { palette, pages: new Map<number, GpuPage>() }
    this.meshes.set(mesh.id, gpu)
    return gpu
  }

  private setFilter(texture: WebGLTexture, mesh: MapMesh): void {
    const { gl } = this
    const filter = mesh.filter === 'linear' ? gl.LINEAR : gl.NEAREST
    gl.bindTexture(gl.TEXTURE_2D, texture)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, filter)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filter)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
  }

  private culled(mesh: MapMesh, opacity: number, view: MapMeshView): CulledMesh | undefined {
    const gpu = this.meshes.get(mesh.id)
    if (!gpu || !mesh.anchor) return undefined

    // Subtracted in float64, so the GPU only sees meters within the view.
    const offsetX = mesh.anchor.x - view.originX
    const offsetY = mesh.anchor.y - view.originY
    // The view in meters from the anchor, to skip pages entirely outside it.
    const left = -offsetX
    const top = -offsetY
    const right = left + view.width * view.metresPerPixel
    const bottom = top - view.height * view.metresPerPixel
    const ranges = meshDrawRanges(mesh).flatMap((range) => {
      const gpuPage = gpu.pages.get(range.page.index)
      const { bounds } = range.page
      if (!gpuPage || bounds.minX > right || bounds.maxX < left || bounds.minY > top || bounds.maxY < bottom) return []
      return [{ ...range, gpuPage }]
    })
    if (ranges.length === 0) return undefined

    const covered = { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity }
    for (const { page } of ranges) {
      covered.minX = Math.min(covered.minX, page.bounds.minX)
      covered.minY = Math.min(covered.minY, page.bounds.minY)
      covered.maxX = Math.max(covered.maxX, page.bounds.maxX)
      covered.maxY = Math.max(covered.maxY, page.bounds.maxY)
    }
    // In canvas pixels, y down, with one to spare for quads' float32 corners.
    const { metresPerPixel } = view
    const x = Math.max(Math.floor((offsetX + covered.minX) / metresPerPixel) - 1, 0)
    const y = Math.max(Math.floor(-(offsetY + covered.maxY) / metresPerPixel) - 1, 0)
    const endX = Math.min(Math.ceil((offsetX + covered.maxX) / metresPerPixel) + 1, view.width)
    const endY = Math.min(Math.ceil(-(offsetY + covered.minY) / metresPerPixel) + 1, view.height)
    if (endX <= x || endY <= y) return undefined
    return { mesh, opacity, gpu, ranges, offsetX, offsetY, area: { x, y, width: endX - x, height: endY - y } }
  }

  // Draws into the bottom-left corner of the bound framebuffer, of the area's size.
  private drawMesh(
    culled: CulledMesh,
    area: MapMeshDrawnArea,
    metresPerPixel: number,
    alphaCurve: readonly [number, number]
  ): void {
    const { gl, uniforms } = this
    const { mesh, gpu, ranges } = culled
    gl.useProgram(this.program)
    gl.bindVertexArray(this.vertexArray)
    // Shifted in float64 too, so the area's top-left corner is the viewport's.
    gl.uniform2f(uniforms.offset, culled.offsetX - area.x * metresPerPixel, culled.offsetY + area.y * metresPerPixel)
    gl.uniform2f(uniforms.scale, 2 / (area.width * metresPerPixel), 2 / (area.height * metresPerPixel))
    gl.uniform1i(uniforms.stripsPerRow, mesh.stripsPerRow)
    gl.uniform2f(uniforms.stripSize, mesh.stripWidth, mesh.stripHeight)
    gl.uniform1i(uniforms.paletted, mesh.format === 'r8' ? 1 : 0)
    gl.uniform2f(uniforms.alphaCurve, alphaCurve[0], alphaCurve[1])
    gl.activeTexture(gl.TEXTURE1)
    gl.bindTexture(gl.TEXTURE_2D, gpu.palette)
    gl.activeTexture(gl.TEXTURE0)

    const drawRanges = (): void => {
      for (const { page, gpuPage, first, count } of ranges) {
        gl.bindTexture(gl.TEXTURE_2D, gpuPage.texture)
        gl.uniform2f(uniforms.pageSize, page.width, page.height)
        gl.uniform1i(uniforms.firstSlot, first)
        gl.bindBuffer(gl.ARRAY_BUFFER, gpuPage.buffer)
        for (const [location, size, type, normalized, offset] of instanceAttributes) {
          gl.vertexAttribPointer(
            location,
            size,
            gl[type],
            normalized,
            meshInstanceBytes,
            first * meshInstanceBytes + offset
          )
        }
        gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, count)
      }
    }
    // Writes and marks only pixels the mesh has not drawn yet, in drawing order, so each pixel takes its oldest quad.
    gl.disable(gl.BLEND)
    gl.enable(gl.STENCIL_TEST)
    gl.stencilFunc(gl.EQUAL, 0, 0xff)
    gl.stencilOp(gl.KEEP, gl.KEEP, gl.INCR)
    drawRanges()
    // Then every quad mixes into it in the same order, the oldest into itself, which leaves it as it is.
    gl.enable(gl.BLEND)
    gl.blendColor(0, 0, 0, meshMixWeight)
    gl.blendFunc(gl.CONSTANT_ALPHA, gl.ONE_MINUS_CONSTANT_ALPHA)
    gl.stencilFunc(gl.EQUAL, 1, 0xff)
    gl.stencilOp(gl.KEEP, gl.KEEP, gl.KEEP)
    drawRanges()
  }

  // Grown at once to fit, and shrunk only once an area at most half of it has been enough for every map for a while.
  private fitDrawingBuffer(width: number, height: number): void {
    const { canvas } = this
    const now = performance.now()
    this.peakWidth = Math.max(this.peakWidth, width)
    this.peakHeight = Math.max(this.peakHeight, height)
    let fitWidth = canvas.width
    let fitHeight = canvas.height
    if (now - this.peakSince >= drawingBufferShrinkMs) {
      const peakWidth = bucketed(this.peakWidth)
      const peakHeight = bucketed(this.peakHeight)
      if (peakWidth * peakHeight <= (fitWidth * fitHeight) / 2) {
        fitWidth = Math.min(fitWidth, peakWidth)
        fitHeight = Math.min(fitHeight, peakHeight)
      }
      this.peakSince = now
      this.peakWidth = 0
      this.peakHeight = 0
    }
    if (width > fitWidth) fitWidth = bucketed(Math.max(width, fitWidth * drawingBufferGrowth))
    if (height > fitHeight) fitHeight = bucketed(Math.max(height, fitHeight * drawingBufferGrowth))
    if (canvas.width !== fitWidth) canvas.width = fitWidth
    if (canvas.height !== fitHeight) canvas.height = fitHeight
  }

  // Made on first use and again after a restore, and only grown, as it is never copied out of the context.
  private scratchFor(width: number, height: number): Scratch {
    const { gl } = this
    if (!this.scratch) {
      const texture = created(gl.createTexture())
      gl.activeTexture(gl.TEXTURE2)
      gl.bindTexture(gl.TEXTURE_2D, texture)
      // Only read with texelFetch, which still finds it incomplete while its filter asks for mipmaps it lacks.
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST)
      gl.activeTexture(gl.TEXTURE0)
      const stencil = created(gl.createRenderbuffer())
      // Attaching a renderbuffer never bound fails.
      gl.bindRenderbuffer(gl.RENDERBUFFER, stencil)
      const framebuffer = created(gl.createFramebuffer())
      gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer)
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texture, 0)
      gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_STENCIL_ATTACHMENT, gl.RENDERBUFFER, stencil)
      this.scratch = { framebuffer, texture, stencil, width: 0, height: 0 }
    }
    const { scratch } = this
    if (scratch.width >= width && scratch.height >= height) return scratch
    scratch.width = Math.max(scratch.width, bucketed(width))
    scratch.height = Math.max(scratch.height, bucketed(height))
    gl.activeTexture(gl.TEXTURE2)
    gl.bindTexture(gl.TEXTURE_2D, scratch.texture)
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, scratch.width, scratch.height, 0, gl.RGBA, gl.UNSIGNED_BYTE, null)
    gl.activeTexture(gl.TEXTURE0)
    gl.bindRenderbuffer(gl.RENDERBUFFER, scratch.stencil)
    gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH24_STENCIL8, scratch.width, scratch.height)
    return scratch
  }
  /* eslint-enable jsdoc/require-jsdoc */
}

// A browser can refuse a context only for a while (too many open, a restarting GPU process), so a failed setup is tried
// again, though no more often than this, as maps ask for the renderer on every redraw.
const setUpRetryMs = 5000

let renderer: MapMeshGlRenderer | undefined
let failedAt = -Infinity
let loggedFailure = false

/**
 * The renderer every map shares, created on first use, or undefined where WebGL2 is not available. A failed setup is
 * tried again on the first call 5 s or more after it.
 * @param {MapMeshStore} store - The meshes to draw
 * @returns {MapMeshGlRenderer | undefined} The renderer
 */
export const mapMeshGlRenderer = (store: MapMeshStore): MapMeshGlRenderer | undefined => {
  if (renderer || Date.now() - failedAt < setUpRetryMs) return renderer
  const canvas = document.createElement('canvas')
  const options: WebGLContextAttributes = {
    alpha: true,
    antialias: false,
    depth: false,
    premultipliedAlpha: true,
    preserveDrawingBuffer: false,
    stencil: false,
  }
  const gl = canvas.getContext('webgl2', options)
  try {
    if (gl) renderer = new MapMeshGlRenderer(canvas, gl, store)
  } catch (error) {
    // Freed now rather than when collected, since browsers cap the contexts a page holds.
    gl?.getExtension('WEBGL_lose_context')?.loseContext()
    if (!loggedFailure) console.error('[MapMeshes] Could not set up WebGL2.', error)
    loggedFailure = true
  }
  if (!renderer) failedAt = Date.now()
  return renderer
}
