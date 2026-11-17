import { type SpyInstance, afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

import { type ExternalMapMeshResult, externalMapCapabilities } from '@/libs/map/external-map-mesh-api'

type Api = typeof import('@/libs/external-api/api')

let api: Api
let posted: [Record<string, unknown>, string, Transferable[] | undefined][]
let addListener: SpyInstance<Parameters<typeof window.addEventListener>, void>

// A fresh copy of the module per test, so its request counter and pending requests start empty.
beforeEach(async () => {
  vi.resetModules()
  posted = []
  vi.spyOn(window.parent, 'postMessage').mockImplementation(((message, origin, transfer) => {
    posted.push([message, origin, transfer])
  }) as typeof window.postMessage)
  addListener = vi.spyOn(window, 'addEventListener')
  api = await import('@/libs/external-api/api')
})

afterEach(() => {
  vi.restoreAllMocks()
  vi.useRealTimers()
  Reflect.deleteProperty(globalThis, 'OffscreenCanvas')
  Reflect.deleteProperty(globalThis, 'createImageBitmap')
})

const answer = (data: unknown, source: Window | null = window.parent): void => {
  window.dispatchEvent(new MessageEvent('message', { data, source }))
}

const lastRequestId = (): string => posted.at(-1)?.[0].requestId as string

const result = (requestId: string, fields: Partial<ExternalMapMeshResult> = {}): ExternalMapMeshResult => ({
  type: 'cockpit:mapMeshResult',
  requestId,
  id: 'test-mesh',
  ok: true,
  ...fields,
})

const mesh = { id: 'test-mesh', name: 'Test', capacity: 4, texels: { format: 'r8', width: 1, height: 1 } } as const

// Over this realm's ArrayBuffer: under jsdom a typed array's own buffer comes from Node's realm, which `instanceof
// ArrayBuffer` rejects, unlike in a browser.
const quads = (): {
  /**
   * One quad's corners
   */
  corners: Float64Array
  /**
   * Its uv
   */
  uv: Float32Array
  /**
   * Its strip of one r8 texel
   */
  texels: Uint8Array
} => {
  const corners = new Float64Array(new ArrayBuffer(64))
  corners.set([-48.55, -27.59, -48.5499, -27.59, -48.5499, -27.5901, -48.55, -27.5901])
  return { corners, uv: new Float32Array(new ArrayBuffer(32)), texels: new Uint8Array(new ArrayBuffer(1)) }
}

describe('map mesh helpers that wait for an answer', () => {
  test('resolve with the answer carrying the id they sent, installing one message listener for all of them', async () => {
    const capabilities = api.getMapCapabilities()
    const set = api.setMapMesh(mesh)
    expect(posted.map(([message]) => message.type)).toEqual(['cockpit:getMapCapabilities', 'cockpit:setMapMesh'])
    expect(posted[1][0]).toMatchObject({ mesh })
    const [queryId, setId] = posted.map(([message]) => message.requestId as string)
    expect(queryId).toMatch(/^cockpit-api-\w+-1$/)
    expect(setId).toBe(queryId.replace(/1$/, '2'))
    expect(addListener.mock.calls.filter(([type]) => type === 'message')).toHaveLength(1)

    const caps = { type: 'cockpit:mapCapabilities', requestId: queryId, meshes: { version: 1 } }
    answer(caps)
    answer(result(setId, { head: 0, capacity: 4 }))
    await expect(capabilities).resolves.toEqual(caps)
    await expect(set).resolves.toMatchObject({ ok: true, head: 0, capacity: 4 })
  })

  test('match concurrent answers by id, whatever their order, ignoring every other message', async () => {
    const promises = [api.clearMapMesh('a'), api.removeMapMeshQuads('b', 1, 2), api.removeMapMesh('c')]
    const ids = posted.map(([message]) => message.requestId as string)
    expect(posted.map(([message]) => message)).toEqual([
      { type: 'cockpit:clearMapMesh', id: 'a', requestId: ids[0] },
      { type: 'cockpit:removeMapMeshQuads', id: 'b', first: 1, count: 2, requestId: ids[1] },
      { type: 'cockpit:removeMapMesh', id: 'c', requestId: ids[2] },
    ])
    const settled = vi.fn()
    promises.forEach((promise) => promise.then(settled, settled))

    answer(result('someone-else'))
    answer({ type: 'cockpit:datalakeVariable', requestId: ids[0] })
    answer(result(ids[0]), null)
    answer(null)
    answer('cockpit:mapMeshResult')
    await Promise.resolve()
    expect(settled).not.toHaveBeenCalled()

    answer(result(ids[2], { id: 'c' }))
    answer(result(ids[0], { id: 'a' }))
    answer(result(ids[1], { id: 'b' }))
    const answers = await Promise.all(promises)
    expect(answers.map(({ id }) => id)).toEqual(['a', 'b', 'c'])
  })

  test('reject with the answer when Cockpit refuses the command', async () => {
    const write = api.setMapMeshQuads('test-mesh', quads(), { confirm: true })
    const refusal = result(lastRequestId(), { ok: false, error: "Mesh 'test-mesh' does not exist." })
    answer(refusal)
    const error = await write.catch((caught: unknown) => caught)
    expect(error).toBeInstanceOf(api.MapMeshCommandError)
    expect(error).toMatchObject({ message: refusal.error, name: 'MapMeshCommandError', result: refusal })
  })

  test('reject a budget refusal with its code and byte counts', async () => {
    const set = api.setMapMesh(mesh)
    const budget = { code: 'budget', usedBytes: 6, previousBytes: 0, requestedBytes: 8, budgetBytes: 10 } as const
    answer(result(lastRequestId(), { ok: false, error: 'Over budget.', ...budget }))
    await expect(set).rejects.toMatchObject({ message: 'Over budget.', result: budget })
  })

  test('reject after the timeout, saying why Cockpit may not have answered, and ignore a late answer', async () => {
    vi.useFakeTimers()
    const set = api.setMapMesh(mesh)
    const quick = api.clearMapMesh('test-mesh', { timeoutMs: 100 })
    const quickId = lastRequestId()
    const failures = Promise.all([set.catch((error) => error), quick.catch((error) => error)])
    expect(vi.getTimerCount()).toBe(2)

    vi.advanceTimersByTime(100)
    answer(result(quickId))
    vi.advanceTimersByTime(4900)
    const [slow, fast] = await failures
    expect(fast.message).toBe(
      'Cockpit did not answer cockpit:clearMapMesh within 100 ms. Cockpit may predate map meshes, the command may be ' +
        'invalid, or this page is not in an IFrame widget.'
    )
    expect(slow.message).toContain('cockpit:setMapMesh within 5000 ms')
    expect(vi.getTimerCount()).toBe(0)
  })

  test('clear their timeout once answered, and reject at once when the message cannot be posted', async () => {
    vi.useFakeTimers()
    const set = api.setMapMesh(mesh)
    answer(result(lastRequestId()))
    await set
    expect(vi.getTimerCount()).toBe(0)

    const cloneError = new DOMException('Detached buffer', 'DataCloneError')
    vi.mocked(window.parent.postMessage).mockImplementationOnce(() => {
      throw cloneError
    })
    await expect(api.setMapMeshQuads('test-mesh', quads(), { confirm: true })).rejects.toBe(cloneError)
    expect(vi.getTimerCount()).toBe(0)
  })
})

describe('setMapMeshQuads', () => {
  test('streams without a requestId, an answer listener or a request id, transferring each buffer once', async () => {
    const buffer = new ArrayBuffer(96)
    const corners = new Float64Array(buffer, 0, 8)
    const uv = new Float32Array(buffer, 64, 8)
    const texels = new Uint8Array(new ArrayBuffer(4))
    const tint = new Uint8Array(new SharedArrayBuffer(4))
    expect(api.setMapMeshQuads('test-mesh', { first: 2, corners, uv, texels, tint })).toBeUndefined()
    expect(api.setMapMeshQuads('test-mesh', quads())).toBeUndefined()

    const [[message, origin, transfer]] = posted
    expect(message).toEqual({ type: 'cockpit:setMapMeshQuads', id: 'test-mesh', first: 2, corners, uv, texels, tint })
    expect(message).not.toHaveProperty('requestId')
    expect(origin).toBe('*')
    expect(transfer).toEqual([buffer, texels.buffer])
    expect(posted[1][0]).not.toHaveProperty('requestId')
    expect(addListener).not.toHaveBeenCalled()

    // The first request id is still the first one this page allocates.
    void api.clearMapMesh('test-mesh').catch(() => undefined)
    expect(lastRequestId()).toMatch(/-1$/)
  })

  test('waits for the slots it wrote when confirmed, still transferring its buffers', async () => {
    const sent = quads()
    const write = api.setMapMeshQuads('test-mesh', sent, { confirm: true })
    const [message, , transfer] = posted[0]
    expect(message).toMatchObject({ type: 'cockpit:setMapMeshQuads', id: 'test-mesh', requestId: expect.any(String) })
    expect(transfer).toEqual([sent.corners.buffer, sent.uv.buffer, sent.texels.buffer])
    answer(result(lastRequestId(), { first: 0, count: 1, head: 1, capacity: 4 }))
    await expect(write).resolves.toMatchObject({ first: 0, count: 1, head: 1 })
  })
})

describe('setMapMeshImage', () => {
  const bounds = { west: -48.56, east: -48.55, north: -27.59, south: -27.6 }
  const roomy = { budgetBytes: 1_000_000, usedBytes: 0 }

  // jsdom has no ImageData. Its texels are over this realm's ArrayBuffer, as a canvas's would be in a browser.
  const imageData = (width: number, height: number): ImageData =>
    ({ width, height, data: new Uint8ClampedArray(new ArrayBuffer(width * height * 4)) } as ImageData)

  // A 2D context whose getImageData returns fresh texels, as a canvas's does.
  const canvasContext = (): {
    /**
     * Records what is drawn
     */
    drawImage: ReturnType<typeof vi.fn>
    /**
     * Returns the texels of the given size
     */
    getImageData: ReturnType<typeof vi.fn>
  } => ({
    drawImage: vi.fn(),
    getImageData: vi.fn((x: number, y: number, width: number, height: number) => imageData(width, height)),
  })

  // Lets the helper reach its next request.
  const settle = (): Promise<void> => new Promise((resolve) => setTimeout(resolve))

  const answerCapabilities = async (budget = roomy): Promise<void> => {
    await settle()
    answer(externalMapCapabilities(lastRequestId(), true, budget))
    await settle()
  }

  const answerSetAndWrite = async (): Promise<void> => {
    answer(result(lastRequestId(), { id: 'test-image', head: 0, capacity: 1 }))
    await settle()
    answer(result(lastRequestId(), { id: 'test-image', first: 0, count: 1, head: 0, capacity: 1 }))
  }

  test('sets an rgba8 mesh of one quad after the capabilities, then writes the ImageData at its bounds as is', async () => {
    const image = imageData(4, 2)
    const shown = api.setMapMeshImage('test-image', 'Image', image, bounds, { filter: 'linear', opacity: 0.5 })
    await answerCapabilities()
    expect(posted.map(([message]) => message.type)).toEqual(['cockpit:getMapCapabilities', 'cockpit:setMapMesh'])
    expect(posted[1][0].mesh).toEqual({
      id: 'test-image',
      name: 'Image',
      capacity: 1,
      texels: { format: 'rgba8', width: 4, height: 2 },
      filter: 'linear',
      opacity: 0.5,
    })

    answer(result(lastRequestId(), { id: 'test-image', head: 0, capacity: 1 }))
    await settle()
    const [write, , transfer] = posted[2]
    expect(write).toMatchObject({
      type: 'cockpit:setMapMeshQuads',
      id: 'test-image',
      first: 0,
      requestId: lastRequestId(),
    })
    // NW, NE, SE, SW: the image's top-left corner, where the uv a write leaves out puts texel (0, 0).
    expect(Array.from(write.corners as Float64Array)).toEqual([
      -48.56, -27.59, -48.55, -27.59, -48.55, -27.6, -48.56, -27.6,
    ])
    expect(write).not.toHaveProperty('uv')
    expect(write.texels).toBe(image.data)
    expect(transfer).toContain(image.data.buffer)

    answer(result(lastRequestId(), { id: 'test-image', first: 0, count: 1, head: 0, capacity: 1 }))
    await expect(shown).resolves.toMatchObject({ ok: true, first: 0, count: 1 })
    expect(posted).toHaveLength(3)
  })

  test('sends a copy of the corners it is given, leaving them to the caller', async () => {
    const corners = new Float64Array(new ArrayBuffer(64))
    corners.set([-48.56, -27.59, -48.55, -27.591, -48.551, -27.6, -48.561, -27.599])
    const shown = api.setMapMeshImage('test-image', 'Image', imageData(1, 1), corners)
    await answerCapabilities()
    await answerSetAndWrite()
    await shown
    const [write, , transfer] = posted[2]
    expect(Array.from(write.corners as Float64Array)).toEqual(Array.from(corners))
    expect(write.corners).not.toBe(corners)
    expect(transfer).not.toContain(corners.buffer)
  })

  test.each([
    ['a side over maxTexelSide', imageData(2049, 1), 'The image is 2049x1 texels, more than the 2048 a side'],
    ['more bytes than maxStripBytes', imageData(800, 800), 'The image is 800x800 texels, more than the 2097056'],
  ])('rejects an image with %s before setting the mesh', async (_, image, expected) => {
    const failure = api.setMapMeshImage('test-image', 'Image', image, bounds).catch((error: Error) => error.message)
    await answerCapabilities()
    expect(await failure).toContain(expected)
    expect(await failure).toContain('Downscale it, as the maxSide option does.')
    expect(posted.map(([message]) => message.type)).toEqual(['cockpit:getMapCapabilities'])
  })

  test('rejects an image reserving more than the budget has left before setting the mesh', async () => {
    const shown = api.setMapMeshImage('test-image', 'Image', imageData(4, 2), bounds)
    const failure = shown.catch((error: Error) => error.message)
    await answerCapabilities({ budgetBytes: 2000, usedBytes: 1000 })
    // 1024 for the palette, 68 for the slot and 4x2 rgba8 texels.
    expect(await failure).toBe(
      "The image is 4x2 texels, reserving 1124 bytes, more than the 1000 left of Cockpit's map mesh budget. " +
        'Downscale it, as the maxSide option does.'
    )
    expect(posted.map(([message]) => message.type)).toEqual(['cockpit:getMapCapabilities'])
  })

  test('rejects corners that are not 4 pairs, or an image not loaded yet, before sending anything', async () => {
    await expect(api.setMapMeshImage('test-image', 'Image', imageData(1, 1), [1, 2, 3, 4, 5, 6])).rejects.toThrow(
      'Corners need 8 numbers, 4 (longitude, latitude) pairs, not 6.'
    )
    await expect(api.setMapMeshImage('test-image', 'Image', new Image(), bounds)).rejects.toThrow(
      'The image has no texels'
    )
    expect(posted).toEqual([])
  })

  test("rejects with Cockpit's answer when it refuses the set, without writing, or the write", async () => {
    const refusedSet = api.setMapMeshImage('test-image', 'Image', imageData(1, 1), bounds)
    await answerCapabilities()
    const ownerRefusal = result(lastRequestId(), { ok: false, error: 'Owned.', code: 'owner' })
    answer(ownerRefusal)
    await expect(refusedSet).rejects.toMatchObject({ name: 'MapMeshCommandError', result: ownerRefusal })
    await settle()
    expect(posted.map(([message]) => message.type)).toEqual(['cockpit:getMapCapabilities', 'cockpit:setMapMesh'])

    const refusedWrite = api.setMapMeshImage('test-image', 'Image', imageData(1, 1), bounds)
    await answerCapabilities()
    answer(result(lastRequestId()))
    await settle()
    const writeRefusal = result(lastRequestId(), { ok: false, error: "Mesh 'test-image' does not exist." })
    answer(writeRefusal)
    await expect(refusedWrite).rejects.toMatchObject({ name: 'MapMeshCommandError', result: writeRefusal })
  })

  test('draws an element on an OffscreenCanvas, downscaled to maxSide, and sends its texels as they are', async () => {
    const context = canvasContext()
    const canvasSizes: number[][] = []
    vi.stubGlobal(
      'OffscreenCanvas',
      class {
        /**
         * Records the size of the canvas
         * @param {number} width - Its width
         * @param {number} height - Its height
         */
        constructor(width: number, height: number) {
          canvasSizes.push([width, height])
        }
        getContext = (type: string): unknown => (type === '2d' ? context : null)
      }
    )
    const image = new Image()
    Object.defineProperties(image, { naturalWidth: { value: 400 }, naturalHeight: { value: 100 } })
    const shown = api.setMapMeshImage('test-image', 'Image', image, bounds, { maxSide: 200 })
    await answerCapabilities()
    expect(posted[1][0].mesh).toMatchObject({ texels: { format: 'rgba8', width: 200, height: 50 } })
    expect(canvasSizes).toEqual([[200, 50]])
    expect(context.drawImage).toHaveBeenCalledWith(image, 0, 0, 200, 50)
    expect(context.getImageData).toHaveBeenCalledWith(0, 0, 200, 50)

    await answerSetAndWrite()
    await shown
    const drawn = context.getImageData.mock.results[0].value.data
    expect(posted[2][0].texels).toBe(drawn)
    expect(posted[2][2]).toContain(drawn.buffer)
  })

  test('falls back to a document canvas, and rejects before setting the mesh without a 2D context', async () => {
    const context = canvasContext()
    const getContext = vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(context as never)
    const source = Object.assign(document.createElement('canvas'), { width: 3, height: 2 })
    const shown = api.setMapMeshImage('test-image', 'Image', source, bounds)
    await answerCapabilities()
    const drawnOn = getContext.mock.instances[0] as unknown as HTMLCanvasElement
    expect([drawnOn.width, drawnOn.height]).toEqual([3, 2])
    expect(context.drawImage).toHaveBeenCalledWith(source, 0, 0, 3, 2)
    await answerSetAndWrite()
    await shown
    expect(posted[2][0].texels).toBe(context.getImageData.mock.results[0].value.data)

    posted = []
    getContext.mockReturnValue(null)
    const failure = api.setMapMeshImage('test-image', 'Image', source, bounds).catch((error: Error) => error.message)
    await answerCapabilities()
    expect(await failure).toBe('Could not get a 2D canvas context to draw the image on.')
    expect(posted.map(([message]) => message.type)).toEqual(['cockpit:getMapCapabilities'])
  })

  test('draws ImageData that maxSide downscales through an ImageBitmap it closes, leaving the ImageData', async () => {
    const context = canvasContext()
    vi.stubGlobal(
      'OffscreenCanvas',
      class {
        getContext = (): unknown => context
      }
    )
    const bitmap = { close: vi.fn() }
    const createImageBitmap = vi.fn(async () => bitmap)
    vi.stubGlobal('createImageBitmap', createImageBitmap)
    const image = imageData(10, 20)
    const shown = api.setMapMeshImage('test-image', 'Image', image, bounds, { maxSide: 5 })
    await answerCapabilities()
    expect(createImageBitmap).toHaveBeenCalledWith(image)
    expect(context.drawImage).toHaveBeenCalledWith(bitmap, 0, 0, 3, 5)
    expect(bitmap.close).toHaveBeenCalled()
    await answerSetAndWrite()
    await shown
    expect(posted[2][0].texels).not.toBe(image.data)
    expect(posted[2][2]).not.toContain(image.data.buffer)
  })
})
