import { afterEach, describe, expect, test, vi } from 'vitest'

import { type ValidatedMapMeshQuads, externalMapMeshCommandSchema } from '@/libs/map/external-map-mesh-api'
import {
  type MapMesh,
  type MapMeshPage,
  latToMercatorY,
  lonToMercatorX,
  MapMeshStore,
} from '@/libs/map/external-map-meshes'
import {
  type MapMeshDraw,
  MapMeshGlRenderer,
  mapMeshGlRenderer,
  meshMixWeight,
} from '@/libs/map/external-map-meshes-gl'

type GlCall = [string, unknown[]]

// The clear bits keep their own values, as they are combined.
const bufferBits: Record<string, number> = { COLOR_BUFFER_BIT: 0x4000, STENCIL_BUFFER_BIT: 0x400 }

// A context recording every call, where constants are their own names and uniform locations the uniforms' names.
const recordingGl = (overrides: Record<string, unknown> = {}): [WebGL2RenderingContext, GlCall[]] => {
  const calls: GlCall[] = []
  const results: Record<string, unknown> = {
    getProgramParameter: true,
    isContextLost: false,
    getParameter: 0,
    getExtension: null,
    ...overrides,
  }
  const gl = new Proxy(
    {},
    {
      get: (_, name) => {
        if (String(name) in bufferBits) return bufferBits[String(name)]
        if (/^[A-Z0-9_]+$/.test(String(name))) return name
        return (...args: unknown[]) => {
          calls.push([String(name), args])
          if (name === 'getUniformLocation') return args[1]
          return String(name) in results ? results[String(name)] : {}
        }
      },
    }
  )
  return [gl as unknown as WebGL2RenderingContext, calls]
}

const fragmentSource = (calls: GlCall[]): string => String(calls.filter(([name]) => name === 'shaderSource')[1][1][1])

const quad = (): Float64Array => Float64Array.of(-48.55, -27.59, -48.5499, -27.59, -48.5499, -27.5901, -48.55, -27.5901)

const drawing = (store: MapMeshStore, id: string): MapMeshDraw[] => [
  { mesh: store.meshes.get(id) as MapMesh, opacity: 1 },
]

// Renders a ring of 6 quads written 5 then 3, so it wraps, with every quad in view.
const renderWrappedRing = (): GlCall[] => {
  const store = new MapMeshStore()
  const texels = { format: 'r8', width: 1024, height: 1024 } as const
  store.set({ id: 'scan', name: 'Scan', capacity: 6, texels, filter: 'nearest', opacity: 1 })
  const write = (count: number): void => {
    const corners = new Float64Array(count * 8).map((_, i) => quad()[i % 8])
    store.writeQuads('scan', {
      corners,
      uv: new Float32Array(count * 8),
      texels: new Uint8Array(count * 1024 * 1024),
    })
  }
  write(5)
  write(3)
  const [gl, calls] = recordingGl()
  const renderer = new MapMeshGlRenderer(document.createElement('canvas'), gl, store)
  const originX = lonToMercatorX(-48.55) - 100
  const originY = latToMercatorY(-27.59) + 100
  const mesh = store.meshes.get('scan') as MapMesh
  const view = { width: 400, height: 400, originX, originY, metresPerPixel: 1 }
  expect(renderer.render([{ mesh, opacity: 1 }], view, [0.3, 0.7])).toBeDefined()
  return calls
}

afterEach(() => {
  vi.restoreAllMocks()
})

describe('MapMeshGlRenderer', () => {
  test('outputs premultiplied color after the palette, tint and transparency range, discarding nothing', () => {
    const [gl, calls] = recordingGl()
    new MapMeshGlRenderer(document.createElement('canvas'), gl, new MapMeshStore())
    const fragment = fragmentSource(calls)
    expect(fragment).not.toContain('discard')
    const tinted = fragment.indexOf('straight *= quadTint;')
    expect(tinted).toBeGreaterThan(0)
    const clamped = fragment.indexOf('vec2 curve = clamp(alphaCurve, 0.0, 1.0);')
    expect(clamped).toBeGreaterThan(tinted)
    const ranged = fragment.indexOf(
      'float alpha = a > 0.0 ? (curve.y <= curve.x ? step(curve.x, a) : smoothstep(curve.x, curve.y, a)) : 0.0;'
    )
    expect(ranged).toBeGreaterThan(clamped)
    expect(fragment.indexOf('color = vec4(straight.rgb * alpha, alpha);')).toBeGreaterThan(ranged)
  })

  test("draws a wrapped ring oldest to newest, across pages, with the map's range, first exactly then mixed", () => {
    const calls = renderWrappedRing()
    expect(calls).toContainEqual(['uniform2f', ['alphaCurve', 0.3, 0.7]])
    expect(calls).toContainEqual(['clearStencil', [0]])

    // Pages hold 4 slots: slots 2 and 3 of the first page, 4 and 5 of the second, then 0 and 1 of the first.
    const ranges = [
      ['uniform2f', ['pageSize', 2048, 2048]],
      ['uniform1i', ['firstSlot', 2]],
      ['drawArraysInstanced', ['TRIANGLE_STRIP', 0, 4, 2]],
      ['uniform2f', ['pageSize', 2048, 1024]],
      ['uniform1i', ['firstSlot', 0]],
      ['drawArraysInstanced', ['TRIANGLE_STRIP', 0, 4, 2]],
      ['uniform2f', ['pageSize', 2048, 2048]],
      ['uniform1i', ['firstSlot', 0]],
      ['drawArraysInstanced', ['TRIANGLE_STRIP', 0, 4, 2]],
    ]
    const state = ['enable', 'disable', 'stencilFunc', 'stencilOp', 'blendColor', 'blendFunc', 'drawArraysInstanced']
    const drawn = calls.filter(
      ([name, args]) => state.includes(name) || ['pageSize', 'firstSlot'].includes(String(args[0]))
    )
    expect(drawn).toEqual([
      ['disable', ['BLEND']],
      ['enable', ['STENCIL_TEST']],
      ['stencilFunc', ['EQUAL', 0, 0xff]],
      ['stencilOp', ['KEEP', 'KEEP', 'INCR']],
      ...ranges,
      ['enable', ['BLEND']],
      ['blendColor', [0, 0, 0, meshMixWeight]],
      ['blendFunc', ['CONSTANT_ALPHA', 'ONE_MINUS_CONSTANT_ALPHA']],
      ['stencilFunc', ['EQUAL', 1, 0xff]],
      ['stencilOp', ['KEEP', 'KEEP', 'KEEP']],
      ...ranges,
      ['disable', ['STENCIL_TEST']],
      ['enable', ['BLEND']],
      ['blendFunc', ['ONE', 'ONE_MINUS_SRC_ALPHA']],
    ])
  })
})

describe('MapMeshGlRenderer uploads', () => {
  // What the renderer uploads for one rgba8 2x2 quad sent as `texels`, through the same validation as a sender's.
  const texelUploads = (texels: Uint8Array | Uint8ClampedArray): unknown[][] => {
    const write = { type: 'cockpit:setMapMeshQuads', id: 'scan', corners: quad(), uv: new Float32Array(8), texels }
    const parsed = externalMapMeshCommandSchema.parse(write) as ValidatedMapMeshQuads
    const store = new MapMeshStore()
    const texelLayout = { format: 'rgba8', width: 2, height: 2 } as const
    store.set({ id: 'scan', name: 'Scan', capacity: 1, texels: texelLayout, filter: 'nearest', opacity: 1 })
    store.writeQuads('scan', parsed)
    const [gl, calls] = recordingGl()
    store.flush(new MapMeshGlRenderer(document.createElement('canvas'), gl, store))
    return calls
      .filter(([name, args]) => name === 'texSubImage2D' && args[8] !== store.meshes.get('scan')?.palette)
      .map(([, args]) => args.map((arg) => (arg instanceof Uint8Array ? [...arg] : arg)))
  }

  test('uploads a Uint8ClampedArray strip, even one viewing part of a buffer, byte for byte as a Uint8Array', () => {
    const strip = [0, 1, 2, 3, 127, 128, 129, 130, 200, 210, 220, 230, 252, 253, 254, 255]
    const clamped = new Uint8ClampedArray(strip.length + 16).fill(77).subarray(8, 8 + strip.length)
    clamped.set(strip)
    const uploads = texelUploads(clamped)
    expect(uploads).toHaveLength(1)
    expect(uploads).toEqual(texelUploads(Uint8Array.from(strip)))
    expect(String(uploads[0][8])).toContain(String(strip))
  })
})

describe('MapMeshGlRenderer releasing meshes', () => {
  const view = {
    width: 4,
    height: 4,
    originX: lonToMercatorX(-48.55) - 20,
    originY: latToMercatorY(-27.59) + 20,
    metresPerPixel: 10,
  }

  const tinyMesh = (id: string): Parameters<MapMeshStore['set']>[0] => ({
    id,
    name: id,
    capacity: 2,
    texels: { format: 'r8', width: 1, height: 1 },
    filter: 'nearest',
    opacity: 1,
  })

  // A store with one quad in each of the meshes, all of them drawn, so the renderer holds a GPU copy of each.
  const drawnMeshes = (ids: string[]): [MapMeshStore, MapMeshGlRenderer, GlCall[]] => {
    const store = new MapMeshStore()
    for (const id of ids) {
      store.set(tinyMesh(id))
      store.writeQuads(id, { corners: quad(), uv: new Float32Array(8), texels: new Uint8Array(1) })
    }
    const [gl, calls] = recordingGl()
    const renderer = new MapMeshGlRenderer(document.createElement('canvas'), gl, store)
    for (const id of ids) expect(renderer.render(drawing(store, id), view, [0, 0])).toBeDefined()
    return [store, renderer, calls]
  }

  const deleted = (calls: GlCall[]): unknown[] =>
    calls.filter(([name]) => name === 'deleteTexture' || name === 'deleteBuffer').map(([, args]) => args[0])
  // The GL objects made for meshes and not deleted since.
  const liveObjects = (calls: GlCall[]): number =>
    calls.filter(([name]) => name === 'createTexture' || name === 'createBuffer').length - deleted(calls).length

  test('frees only the removed mesh, and keeps drawing the others from their own GPU copies', () => {
    const [store, renderer, calls] = drawnMeshes(['scan', 'survey'])
    store.remove('scan')
    const freed = deleted(calls)
    // Its palette and page textures, and its page's instance buffer.
    expect(freed).toHaveLength(3)

    const drawnFrom = calls.length
    expect(renderer.render(drawing(store, 'survey'), view, [0, 0])).toBeDefined()
    const bound = calls
      .slice(drawnFrom)
      .filter(([name]) => name === 'bindTexture' || name === 'bindBuffer')
      .map(([, args]) => args[1])
    expect(bound.length).toBeGreaterThan(0)
    expect(bound.filter((object) => freed.includes(object))).toEqual([])
    expect(deleted(calls)).toHaveLength(3)
  })

  test('keeps the GPU copy of a drawn mesh that is only written to', () => {
    const [store, renderer, calls] = drawnMeshes(['scan'])
    const from = calls.length
    store.writeQuads('scan', { first: 1, corners: quad(), uv: new Float32Array(8), texels: Uint8Array.of(9) })
    store.flush(renderer)
    expect(deleted(calls)).toHaveLength(0)
    expect(calls.slice(from).filter(([name]) => name.startsWith('create'))).toEqual([])
  })

  const ids = (count: number): string[] => Array.from({ length: count }, (_, i) => `mesh-${i}`)

  const uploaded = (calls: GlCall[]): unknown[] =>
    calls.flatMap(([name, args]) => (name === 'bufferSubData' ? [args[2]] : name === 'texSubImage2D' ? [args[8]] : []))

  test('uploads every mesh again when the context is restored', () => {
    const [store, renderer, calls] = drawnMeshes(['scan', 'survey'])
    renderer.canvas.dispatchEvent(new Event('webglcontextrestored'))
    const from = calls.length
    for (const id of ['scan', 'survey']) expect(renderer.render(drawing(store, id), view, [0, 0])).toBeDefined()
    expect(calls.slice(from).filter(([name]) => name === 'bufferSubData')).toHaveLength(2)
  })

  test('logs once when the context is lost and once when it is restored', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    const info = vi.spyOn(console, 'info').mockImplementation(() => undefined)
    const renderer = new MapMeshGlRenderer(document.createElement('canvas'), recordingGl()[0], new MapMeshStore())
    const lost = new Event('webglcontextlost', { cancelable: true })
    renderer.canvas.dispatchEvent(lost)
    expect(lost.defaultPrevented).toBe(true)
    expect(warn.mock.calls).toEqual([[expect.stringContaining('context was lost')]])
    expect(info).not.toHaveBeenCalled()
    renderer.canvas.dispatchEvent(new Event('webglcontextrestored'))
    expect(info.mock.calls).toEqual([[expect.stringContaining('context was restored')]])
    expect(warn).toHaveBeenCalledTimes(1)
  })

  test('reports a lost context to its problem listeners until they stop listening', () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    const renderer = new MapMeshGlRenderer(document.createElement('canvas'), recordingGl()[0], new MapMeshStore())
    const problems: string[] = []
    const stop = renderer.onProblem((problem) => problems.push(problem))
    renderer.canvas.dispatchEvent(new Event('webglcontextlost', { cancelable: true }))
    stop()
    renderer.canvas.dispatchEvent(new Event('webglcontextlost', { cancelable: true }))
    expect(problems).toEqual(['lost'])
  })

  test('stops drawing and reports a restore whose setup fails, without logging it as restored', () => {
    const info = vi.spyOn(console, 'info').mockImplementation(() => undefined)
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    let failing = false
    const [store] = drawnMeshes(['scan'])
    const [gl] = recordingGl()
    const failingGl = new Proxy(gl, {
      get: (target, name) => (failing && name === 'createProgram' ? () => null : Reflect.get(target, name)),
    })
    const renderer = new MapMeshGlRenderer(document.createElement('canvas'), failingGl, store)
    const problems: string[] = []
    renderer.onProblem((problem) => problems.push(problem))
    failing = true
    renderer.canvas.dispatchEvent(new Event('webglcontextrestored'))
    expect(info).not.toHaveBeenCalled()
    expect(error.mock.calls).toEqual([[expect.stringContaining('could not be set up'), expect.any(Error)]])
    expect(problems).toEqual(['unrestorable'])
    failing = false
    expect(renderer.render(drawing(store, 'scan'), view, [0, 0])).toBeUndefined()
  })

  test('deletes every GL object it made for a mesh of several pages and for one never written, once removed', () => {
    const store = new MapMeshStore()
    const [gl, calls] = recordingGl()
    const renderer = new MapMeshGlRenderer(document.createElement('canvas'), gl, store)
    // 4 strips of 1024x1024 texels fill a page, so 8 quads written make 2 pages.
    store.set({ ...tinyMesh('paged'), capacity: 8, texels: { format: 'r8', width: 1024, height: 1024 } })
    const corners = Float64Array.from({ length: 8 * 8 }, (_, i) => quad()[i % 8])
    store.writeQuads('paged', { corners, uv: new Float32Array(8 * 8), texels: new Uint8Array(8 * 1024 * 1024) })
    store.set(tinyMesh('palette-only'))
    store.flush(renderer)
    // 2 pages of a texture and a buffer, and a palette texture for each mesh.
    expect(liveObjects(calls)).toBe(6)
    store.remove('paged')
    expect(liveObjects(calls)).toBe(1)
    store.remove('palette-only')
    expect(liveObjects(calls)).toBe(0)
  })

  // The store's own bookkeeping, private, read as is rather than through a test-only API.
  const pending = (store: MapMeshStore): Set<string> => Reflect.get(store, 'dirty')
  // Ids held in any of the store's own sets and maps, whatever they are named, but for its listeners.
  const heldIds = (store: MapMeshStore): number =>
    Object.entries(store).reduce(
      (held, [key, value]) =>
        held + (key !== 'listeners' && (value instanceof Set || value instanceof Map) ? value.size : 0),
      0
    )
  const gpuMeshes = (renderer: MapMeshGlRenderer): Map<string, unknown> => Reflect.get(renderer, 'meshes')

  test('keeps nothing of 10,000 meshes defined and removed with no frame drawn in between or after', () => {
    const store = new MapMeshStore()
    const renderer = new MapMeshGlRenderer(document.createElement('canvas'), recordingGl()[0], store)
    let maxDirty = 0
    for (const id of ids(10000)) {
      store.set(tinyMesh(id))
      store.remove(id)
      maxDirty = Math.max(maxDirty, pending(store).size)
    }
    expect({
      maxDirty,
      held: heldIds(store),
      reserved: store.reservedBytes(),
      gpuMeshes: gpuMeshes(renderer).size,
    }).toEqual({ maxDirty: 0, held: 0, reserved: 0, gpuMeshes: 0 })
  })

  const churn = (store: MapMeshStore): void => {
    for (const id of ids(10000)) {
      store.set(tinyMesh(id))
      store.remove(id)
    }
  }

  test('keeps nothing of 10,000 meshes defined and removed with no renderer, as without WebGL2', () => {
    const store = new MapMeshStore()
    churn(store)
    expect({ held: heldIds(store), reserved: store.reservedBytes() }).toEqual({ held: 0, reserved: 0 })
  })

  test('gives a renderer created after that churn nothing to free, and draws and frees a mesh defined before it', () => {
    const store = new MapMeshStore()
    churn(store)
    store.set(tinyMesh('scan'))
    store.writeQuads('scan', { corners: quad(), uv: new Float32Array(8), texels: Uint8Array.of(7) })
    const [gl, calls] = recordingGl()
    const renderer = new MapMeshGlRenderer(document.createElement('canvas'), gl, store)
    const releaseMesh = vi.spyOn(renderer, 'releaseMesh')

    const mesh = store.meshes.get('scan') as MapMesh
    expect(renderer.render([{ mesh, opacity: 1 }], view, [0, 0])).toBeDefined()
    const page = mesh.pages[0] as MapMeshPage
    expect(uploaded(calls)).toEqual([mesh.palette, page.instances, page.texels])
    expect(releaseMesh).not.toHaveBeenCalled()
    expect(deleted(calls)).toHaveLength(0)

    store.remove('scan')
    expect(releaseMesh.mock.calls).toEqual([['scan']])
    expect(deleted(calls)).toHaveLength(3)
    expect(gpuMeshes(renderer).size).toBe(0)
  })

  test('frees the GPU copy of drawn meshes removed, cleared or laid out anew, and frees nothing for one never drawn', () => {
    const [store, renderer, calls] = drawnMeshes(['removed', 'cleared', 'redefined', ...ids(1000)])
    store.remove('removed')
    expect(deleted(calls)).toHaveLength(3)
    store.clear('cleared')
    expect(deleted(calls)).toHaveLength(6)
    store.set({ ...tinyMesh('redefined'), capacity: 4 })
    expect(deleted(calls)).toHaveLength(9)
    ids(1000).forEach((id) => store.remove(id))
    expect(gpuMeshes(renderer).size).toBe(0)

    const freed = deleted(calls).length
    store.set(tinyMesh('undrawn'))
    store.clear('undrawn')
    store.remove('undrawn')
    expect(deleted(calls)).toHaveLength(freed)
    ;['cleared', 'redefined'].forEach((id) => store.remove(id))
    expect(heldIds(store)).toBe(0)
  })

  test('tells the maps a mesh is gone only once it is no longer pending an upload', () => {
    const [store] = drawnMeshes(['scan'])
    store.writeQuads('scan', { first: 1, corners: quad(), uv: new Float32Array(8), texels: Uint8Array.of(9) })
    expect(pending(store).has('scan')).toBe(true)
    const dirtyWhenTold: boolean[] = []
    store.subscribe(({ id }) => dirtyWhenTold.push(pending(store).has(id)))
    store.remove('scan')
    expect(dirtyWhenTold).toEqual([false])
  })

  test('uploads and draws a mesh removed and defined again under its id, from a new GPU copy', () => {
    const [store, renderer, calls] = drawnMeshes(['scan'])
    store.writeQuads('scan', { first: 1, corners: quad(), uv: new Float32Array(8), texels: Uint8Array.of(9) })
    store.remove('scan')
    const freed = deleted(calls)
    expect(freed).toHaveLength(3)
    expect(gpuMeshes(renderer).size).toBe(0)

    store.set(tinyMesh('scan'))
    store.writeQuads('scan', { corners: quad(), uv: new Float32Array(8), texels: Uint8Array.of(7) })
    const from = calls.length
    expect(renderer.render(drawing(store, 'scan'), view, [0, 0])).toBeDefined()
    const mesh = store.meshes.get('scan') as MapMesh
    const page = mesh.pages[0] as MapMeshPage
    expect(uploaded(calls.slice(from))).toEqual([mesh.palette, page.instances, page.texels])
    const bound = calls
      .slice(from)
      .filter(([name]) => name === 'bindTexture' || name === 'bindBuffer')
      .map(([, args]) => args[1])
    expect(bound.filter((object) => freed.includes(object))).toEqual([])
    expect(gpuMeshes(renderer).size).toBe(1)
    expect(pending(store).size).toBe(0)
    expect(deleted(calls)).toHaveLength(3)
  })

  test('frees the GPU copy an upload that threw left half made, once the mesh is removed', () => {
    const store = new MapMeshStore()
    store.set(tinyMesh('scan'))
    store.writeQuads('scan', { corners: quad(), uv: new Float32Array(8), texels: Uint8Array.of(7) })
    const [gl, calls] = recordingGl()
    const renderer = new MapMeshGlRenderer(document.createElement('canvas'), gl, store)
    vi.spyOn(renderer, 'uploadPage').mockImplementationOnce(() => {
      throw new Error('Context lost.')
    })
    const releaseMesh = vi.spyOn(renderer, 'releaseMesh')
    expect(() => renderer.render(drawing(store, 'scan'), view, [0, 0])).toThrow('Context lost.')
    expect(gpuMeshes(renderer).has('scan')).toBe(true)

    store.remove('scan')
    expect(releaseMesh.mock.calls).toEqual([['scan']])
    // Only its palette texture was made before the upload threw.
    expect(deleted(calls)).toHaveLength(1)
    expect(gpuMeshes(renderer).size).toBe(0)
    expect(heldIds(store)).toBe(0)
  })

  // 100 km east of the quad, and larger than any view drawn before.
  const offView = {
    width: 2000,
    height: 2000,
    originX: view.originX + 100000,
    originY: view.originY,
    metresPerPixel: 1,
  }

  test('touches neither the canvas nor the context for a mesh with no page in view, and draws it as before in view', () => {
    const [store, renderer, calls] = drawnMeshes(['scan'])
    const mesh = store.meshes.get('scan') as MapMesh
    const inView = { ...offView, width: 1000, height: 1000, originX: view.originX }
    const drawnInView = (): GlCall[] => {
      const from = calls.length
      expect(renderer.render([{ mesh, opacity: 1 }], inView, [0, 0])).toBeDefined()
      return calls.slice(from)
    }
    const before = drawnInView()
    expect(before.filter(([name]) => name === 'drawArraysInstanced')).toHaveLength(2)
    const canvasSize = [renderer.canvas.width, renderer.canvas.height]

    const from = calls.length
    expect(renderer.render([{ mesh, opacity: 1 }], offView, [0, 0])).toBeUndefined()
    expect(calls.slice(from)).toEqual([['isContextLost', []]])
    expect([renderer.canvas.width, renderer.canvas.height]).toEqual(canvasSize)

    expect(drawnInView()).toEqual(before)
  })

  test('uploads the pages of a mesh just written out of view, still drawing nothing', () => {
    const store = new MapMeshStore()
    store.set(tinyMesh('scan'))
    store.writeQuads('scan', { corners: quad(), uv: new Float32Array(8), texels: Uint8Array.of(7) })
    const [gl, calls] = recordingGl()
    const renderer = new MapMeshGlRenderer(document.createElement('canvas'), gl, store)
    const mesh = store.meshes.get('scan') as MapMesh
    expect(renderer.render([{ mesh, opacity: 1 }], offView, [0, 0])).toBeUndefined()
    const page = mesh.pages[0] as MapMeshPage
    expect(uploaded(calls)).toEqual([mesh.palette, page.instances, page.texels])
    expect(pending(store).size).toBe(0)
    expect(calls.filter(([name]) => ['clear', 'viewport', 'drawArraysInstanced'].includes(name))).toEqual([])
  })
})

describe('MapMeshGlRenderer drawn area', () => {
  // Meshes of one quad each, about 11.1 m wide and 12.6 m tall, anchored at its top-left corner.
  const quadMeshes = (ids: string[]): MapMeshStore => {
    const store = new MapMeshStore()
    for (const id of ids) {
      store.set({
        id,
        name: id,
        capacity: 1,
        texels: { format: 'r8', width: 1, height: 1 },
        filter: 'nearest',
        opacity: 1,
      })
      store.writeQuads(id, { corners: quad(), uv: new Float32Array(8), texels: new Uint8Array(1) })
    }
    return store
  }
  const anchorX = lonToMercatorX(-48.55)
  const anchorY = latToMercatorY(-27.59)

  test('draws a small quad in a large view in a corner of its own size, without growing the drawing buffer', () => {
    const store = quadMeshes(['scan'])
    const [gl, calls] = recordingGl()
    const renderer = new MapMeshGlRenderer(document.createElement('canvas'), gl, store)
    const view = { width: 2000, height: 1500, originX: anchorX - 100.5, originY: anchorY + 200.5, metresPerPixel: 1 }
    // The quad spans 100.5 to 111.6 px across and 200.5 to 213.1 px down, rounded out with a pixel to spare.
    expect(renderer.render(drawing(store, 'scan'), view, [0, 0])).toEqual({ x: 99, y: 199, width: 14, height: 16 })
    expect(calls.filter(([name]) => name === 'viewport')).toEqual([['viewport', [0, 0, 14, 16]]])
    expect(calls).toContainEqual(['uniform2f', ['scale', 2 / 14, 2 / 16]])
    const offset = calls.find(([name, args]) => name === 'uniform2f' && args[0] === 'offset')?.[1] as number[]
    expect(offset[1]).toBeCloseTo(1.5, 6)
    expect(offset[2]).toBeCloseTo(-1.5, 6)
    expect([renderer.canvas.width, renderer.canvas.height]).toEqual([300, 150])
  })

  test('grows the drawing buffer at once, keeps it for maps drawn in turn, and shrinks it after 2 s of smaller ones', () => {
    let now = 0
    vi.spyOn(performance, 'now').mockImplementation(() => now)
    const store = quadMeshes(['scan'])
    const renderer = new MapMeshGlRenderer(document.createElement('canvas'), recordingGl()[0], store)
    // Inside the quad, so it covers either view whole.
    const big = { width: 1000, height: 800, originX: anchorX + 1, originY: anchorY - 1, metresPerPixel: 0.001 }
    const small = { ...big, width: 100, height: 80 }
    const size = (): number[] => [renderer.canvas.width, renderer.canvas.height]
    expect(renderer.render(drawing(store, 'scan'), big, [0, 0])).toEqual({ x: 0, y: 0, width: 1000, height: 800 })
    expect(size()).toEqual([1024, 896])

    const widths = vi.spyOn(HTMLCanvasElement.prototype, 'width', 'set')
    const heights = vi.spyOn(HTMLCanvasElement.prototype, 'height', 'set')
    // Two maps of those sizes, redrawing in turn every frame for 4.8 s.
    for (let frame = 1; frame <= 300; frame++) {
      now = frame * 16
      renderer.render(drawing(store, 'scan'), frame % 2 ? small : big, [0, 0])
    }
    expect(widths).not.toHaveBeenCalled()
    expect(heights).not.toHaveBeenCalled()

    const lastBig = now
    while (size()[0] === 1024 && now < lastBig + 10000) {
      now += 16
      renderer.render(drawing(store, 'scan'), small, [0, 0])
    }
    expect(now - lastBig).toBeGreaterThanOrEqual(2000)
    expect(size()).toEqual([128, 128])
    expect(widths).toHaveBeenCalledTimes(1)
    expect(heights).toHaveBeenCalledTimes(1)
  })

  test('draws each mesh on a cleared scratch framebuffer, then mixes it into the drawing buffer at its opacity', () => {
    const store = quadMeshes(['under', 'over'])
    const [gl, calls] = recordingGl()
    const renderer = new MapMeshGlRenderer(document.createElement('canvas'), gl, store)
    const view = { width: 400, height: 400, originX: anchorX - 100, originY: anchorY + 100, metresPerPixel: 1 }
    const meshes = [
      { mesh: store.meshes.get('under') as MapMesh, opacity: 0.25 },
      { mesh: store.meshes.get('over') as MapMesh, opacity: 0.75 },
    ]
    expect(renderer.render(meshes, view, [0, 0])).toBeDefined()
    const from = calls.length
    expect(renderer.render(meshes, view, [0, 0])).toBeDefined()
    expect(calls.filter(([name]) => name === 'createFramebuffer')).toHaveLength(1)

    const steps = calls.slice(from).flatMap(([name, args]): unknown[] => {
      if (name === 'bindFramebuffer') return [args[1] === null ? 'drawing buffer' : 'scratch']
      if (name === 'clear' || name === 'uniform1f') return [[name, ...args]]
      return ['drawArraysInstanced', 'drawArrays'].includes(name) ? [name] : []
    })
    const mixed = (opacity: number): unknown[] => [
      'scratch',
      ['clear', bufferBits.COLOR_BUFFER_BIT | bufferBits.STENCIL_BUFFER_BIT],
      'drawArraysInstanced',
      'drawArraysInstanced',
      'drawing buffer',
      ['uniform1f', 'opacity', opacity],
      'drawArrays',
    ]
    expect(steps).toEqual(['drawing buffer', ['clear', bufferBits.COLOR_BUFFER_BIT], ...mixed(0.25), ...mixed(0.75)])
  })

  test('binds the scratch stencil before attaching it, as a renderbuffer never bound cannot be', () => {
    const store = quadMeshes(['scan'])
    const [gl, calls] = recordingGl()
    const renderer = new MapMeshGlRenderer(document.createElement('canvas'), gl, store)
    const view = { width: 400, height: 400, originX: anchorX - 100, originY: anchorY + 100, metresPerPixel: 1 }
    expect(renderer.render(drawing(store, 'scan'), view, [0, 0])).toBeDefined()
    const attached = calls.findIndex(([name]) => name === 'framebufferRenderbuffer')
    const stencil = calls[attached][1][3]
    expect(calls[attached][1]).toEqual(['FRAMEBUFFER', 'DEPTH_STENCIL_ATTACHMENT', 'RENDERBUFFER', stencil])
    const bound = calls.findIndex(([name, args]) => name === 'bindRenderbuffer' && args[1] === stencil)
    expect(calls[bound]).toEqual(['bindRenderbuffer', ['RENDERBUFFER', stencil]])
    expect(bound).toBeLessThan(attached)
  })
})

describe('MapMeshGlRenderer software detection', () => {
  const unmasked = { UNMASKED_RENDERER_WEBGL: 'UNMASKED_RENDERER_WEBGL' }

  test.each([
    'ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device (Subzero) (0x0000C0DE)), SwiftShader driver)',
    'llvmpipe (LLVM 19.1.7, 256 bits)',
    'ANGLE (Microsoft, Microsoft Basic Render Driver Direct3D11 vs_5_0 ps_5_0, D3D11)',
    'Software Renderer',
  ])('finds a software renderer in the unmasked name %s', (name) => {
    const [gl, calls] = recordingGl({ getExtension: unmasked, getParameter: name })
    expect(new MapMeshGlRenderer(document.createElement('canvas'), gl, new MapMeshStore()).software).toBe(true)
    expect(calls).toContainEqual(['getParameter', ['UNMASKED_RENDERER_WEBGL']])
  })

  test('takes a graphics card for one, and reads the plain name where the unmasked one is hidden', () => {
    const name = 'ANGLE (NVIDIA, NVIDIA GeForce RTX 3060 Direct3D11 vs_5_0 ps_5_0, D3D11)'
    const [gl] = recordingGl({ getExtension: unmasked, getParameter: name })
    expect(new MapMeshGlRenderer(document.createElement('canvas'), gl, new MapMeshStore()).software).toBe(false)
    const [maskedGl, calls] = recordingGl({ getParameter: 'llvmpipe' })
    expect(new MapMeshGlRenderer(document.createElement('canvas'), maskedGl, new MapMeshStore()).software).toBe(true)
    expect(calls).toContainEqual(['getParameter', ['RENDERER']])
  })
})

describe('mapMeshGlRenderer', () => {
  test('asks for no stencil buffer, as meshes are drawn into a framebuffer with its own', () => {
    const getContext = vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null)
    expect(mapMeshGlRenderer(new MapMeshStore())).toBeUndefined()
    expect(getContext).toHaveBeenCalledWith('webgl2', expect.objectContaining({ stencil: false }))
    getContext.mockRestore()
  })

  // Last, as the renderer it creates is kept for the rest of the module.
  test('tries a failed setup again no more often than every 5 s, freeing each context it could not set up', () => {
    vi.useFakeTimers({ now: new Date('2100-01-01') })
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    const loseContext = vi.fn()
    let failing = true
    const [gl] = recordingGl()
    const settingUpGl = new Proxy(gl, {
      get: (target, name) => {
        if (name === 'getExtension')
          return (extension: string) => (extension === 'WEBGL_lose_context' ? { loseContext } : null)
        return failing && name === 'createProgram' ? () => null : Reflect.get(target, name)
      },
    })
    const getContext = vi
      .spyOn(HTMLCanvasElement.prototype, 'getContext')
      .mockReturnValue(settingUpGl as unknown as RenderingContext)
    const store = new MapMeshStore()
    expect(mapMeshGlRenderer(store)).toBeUndefined()
    vi.advanceTimersByTime(4999)
    expect(mapMeshGlRenderer(store)).toBeUndefined()
    expect(getContext).toHaveBeenCalledTimes(1)
    vi.advanceTimersByTime(1)
    expect(mapMeshGlRenderer(store)).toBeUndefined()
    expect(getContext).toHaveBeenCalledTimes(2)
    expect(loseContext).toHaveBeenCalledTimes(2)
    expect(error).toHaveBeenCalledTimes(1)

    failing = false
    vi.advanceTimersByTime(5000)
    const renderer = mapMeshGlRenderer(store)
    expect(renderer).toBeInstanceOf(MapMeshGlRenderer)
    expect(mapMeshGlRenderer(store)).toBe(renderer)
    expect(getContext).toHaveBeenCalledTimes(3)
    getContext.mockRestore()
    vi.useRealTimers()
  })
})
