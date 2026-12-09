import { type Object3D, type WebGLRenderer, BoxGeometry, Mesh, MeshBasicMaterial } from 'three'
import { beforeEach, describe, expect, test, vi } from 'vitest'

const renderers: WebGLRenderer[] = []
const loadModel = vi.fn<[string], Promise<Object3D>>()

// jsdom has no WebGL
vi.mock('three', async () => {
  const three = await vi.importActual<typeof import('three')>('three')
  const FakeWebGLRenderer = vi.fn(() => {
    const renderer = {
      domElement: document.createElement('canvas'),
      dispose: vi.fn(),
      forceContextLoss: vi.fn(),
      render: vi.fn(),
      setClearColor: vi.fn(),
      setSize: vi.fn(),
    }
    renderers.push(renderer as unknown as WebGLRenderer)
    return renderer
  })
  return { ...three, WebGLRenderer: FakeWebGLRenderer }
})

// The model loader imports the Draco decoder's wasm, which only the Vite bundler resolves
vi.mock('@/libs/vehicle/vehicle-model', async () => {
  const { Box3 } = await vi.importActual<typeof import('three')>('three')
  return {
    bodyBounds: (model: Object3D) => new Box3().setFromObject(model),
    disposeObject: () => undefined,
    loadModel,
    materialsOf: (object: Object3D) => [(object as Partial<Mesh>).material ?? []].flat(),
    prepareMaterials: () => undefined,
    roomEnvironment: () => ({ dispose: () => undefined }),
  }
})

import {
  type SideViewContextCallbacks,
  acquireSideViewRenderer,
  profileScale,
  profileToImage,
} from '@/libs/vehicle/side-view-renderer'

describe('profileScale', () => {
  test('puts the farthest corner of the profile on the radius', () => {
    const scale = profileScale({ x: 0.3, y: 0.4 }, 100)
    expect(scale).toBeCloseTo(200)
    expect(Math.hypot(0.3 * scale, 0.4 * scale)).toBeCloseTo(100)
  })

  test('grows with the radius', () => {
    expect(profileScale({ x: 0.3, y: 0.4 }, 50)).toBeCloseTo(profileScale({ x: 0.3, y: 0.4 }, 100) / 2)
  })
})

describe('profileToImage', () => {
  test('keeps a point ahead of the centre to the right', () => {
    expect(profileToImage({ x: 0.1, y: 0 }, 200)).toEqual({ x: 20, y: -0 })
  })

  test('draws a point above the centre upwards, which is negative on a canvas', () => {
    expect(profileToImage({ x: 0, y: 0.1 }, 200).y).toBeCloseTo(-20)
    expect(profileToImage({ x: 0, y: -0.1 }, 200).y).toBeCloseTo(20)
  })
})

describe('acquireSideViewRenderer', () => {
  const modelUrl = 'vehicle.glb'
  const vehicle = (): Mesh => new Mesh(new BoxGeometry(0.6, 0.3, 0.45), new MeshBasicMaterial({ name: 'Acrilic' }))
  const callbacks = (): SideViewContextCallbacks => ({
    onContextLost: vi.fn(),
    onContextRestored: vi.fn(),
  })
  const settle = (): Promise<void> => new Promise((resolve) => setTimeout(resolve))

  beforeEach(() => {
    renderers.length = 0
    loadModel.mockReset()
    loadModel.mockImplementation(async () => vehicle())
  })

  test('loads the model and opens a renderer once for every view of it', async () => {
    const views = await Promise.all([
      acquireSideViewRenderer(modelUrl, callbacks()),
      acquireSideViewRenderer(modelUrl, callbacks()),
    ])
    expect(loadModel).toHaveBeenCalledTimes(1)
    expect(renderers).toHaveLength(1)
    views.forEach((view) => view.dispose())
  })

  test('disposes the shared renderer only once the last view is disposed', async () => {
    const [first, second] = await Promise.all([
      acquireSideViewRenderer(modelUrl, callbacks()),
      acquireSideViewRenderer(modelUrl, callbacks()),
    ])
    first.dispose()
    first.dispose()
    await settle()
    expect(renderers[0].dispose).not.toHaveBeenCalled()
    second.dispose()
    await settle()
    expect(renderers[0].dispose).toHaveBeenCalledTimes(1)
    expect(renderers[0].forceContextLoss).toHaveBeenCalledTimes(1)
  })

  test('loads again once every view was released', async () => {
    ;(await acquireSideViewRenderer(modelUrl, callbacks())).dispose()
    const again = await acquireSideViewRenderer(modelUrl, callbacks())
    expect(loadModel).toHaveBeenCalledTimes(2)
    expect(renderers).toHaveLength(2)
    again.dispose()
  })

  test('a view released as soon as the model loads disposes the renderer after the load', async () => {
    let finishLoading: (model: Object3D) => void = () => undefined
    loadModel.mockImplementation(() => new Promise<Object3D>((resolve) => (finishLoading = resolve)))
    const pending = acquireSideViewRenderer(modelUrl, callbacks())
    await settle()
    expect(renderers).toHaveLength(0)
    finishLoading(vehicle())
    ;(await pending).dispose()
    await settle()
    expect(renderers[0].dispose).toHaveBeenCalledTimes(1)
  })

  test('a failed load rejects every waiting view, and a later one loads again', async () => {
    loadModel.mockRejectedValueOnce(new Error('offline'))
    const pending = [acquireSideViewRenderer(modelUrl, callbacks()), acquireSideViewRenderer(modelUrl, callbacks())]
    await Promise.all(pending.map((view) => expect(view).rejects.toThrow('offline')))
    const retried = await acquireSideViewRenderer(modelUrl, callbacks())
    expect(loadModel).toHaveBeenCalledTimes(2)
    retried.dispose()
  })

  test('tells every view when the shared context is lost and restored', async () => {
    const watchers = [callbacks(), callbacks()]
    const views = await Promise.all(watchers.map((watcher) => acquireSideViewRenderer(modelUrl, watcher)))
    renderers[0].domElement.dispatchEvent(new Event('webglcontextlost'))
    renderers[0].domElement.dispatchEvent(new Event('webglcontextrestored'))
    watchers.forEach((watcher) => {
      expect(watcher.onContextLost).toHaveBeenCalledTimes(1)
      expect(watcher.onContextRestored).toHaveBeenCalledTimes(1)
    })
    views.forEach((view) => view.dispose())
  })

  describe('render', () => {
    beforeEach(() => {
      const context = { clearRect: vi.fn(), drawImage: vi.fn() } as unknown as CanvasRenderingContext2D
      const getContext = vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(context)
      return () => getContext.mockRestore()
    })

    test('renders the shared scene again only when the size or radius changes', async () => {
      const view = await acquireSideViewRenderer(modelUrl, callbacks())
      const image = view.render(50, 200)
      expect(view.render(50, 200)).toBe(image)
      expect(renderers[0].render).toHaveBeenCalledTimes(1)
      view.render(60, 200)
      expect(renderers[0].render).toHaveBeenCalledTimes(2)
      view.render(60, 240)
      expect(renderers[0].render).toHaveBeenCalledTimes(3)
      view.dispose()
    })

    test('keeps each view its own image when views draw at different sizes', async () => {
      const [small, large] = await Promise.all([
        acquireSideViewRenderer(modelUrl, callbacks()),
        acquireSideViewRenderer(modelUrl, callbacks()),
      ])
      const smallImage = small.render(50, 200)
      const largeImage = large.render(100, 400)
      expect(smallImage).not.toBe(largeImage)
      expect([smallImage.width, largeImage.width]).toEqual([200, 400])
      expect(renderers[0].render).toHaveBeenCalledTimes(2)
      small.render(50, 200)
      large.render(100, 400)
      small.render(50, 200)
      expect(renderers[0].render).toHaveBeenCalledTimes(2)
      ;[small, large].forEach((view) => view.dispose())
    })

    test('renders again once the context is restored', async () => {
      const view = await acquireSideViewRenderer(modelUrl, callbacks())
      view.render(50, 200)
      renderers[0].domElement.dispatchEvent(new Event('webglcontextlost'))
      renderers[0].domElement.dispatchEvent(new Event('webglcontextrestored'))
      view.render(50, 200)
      expect(renderers[0].render).toHaveBeenCalledTimes(2)
      view.dispose()
    })
  })
})
