import { afterEach, describe, expect, test, vi } from 'vitest'
import { effectScope, nextTick, reactive, ref } from 'vue'

import { useExternalMapMeshes, useExternalMapMeshSummaries } from '@/composables/map/useExternalMapMeshes'
import { openSnackbar } from '@/composables/snackbar'
import {
  type GenericWebSocketConnection,
  listenToGenericWebSocketConnections,
  listenToGenericWebSocketJsonMessages,
} from '@/libs/generic-websocket'
import type { ExternalMapCapabilities, ExternalMapMeshResult } from '@/libs/map/external-map-mesh-api'
import type { MapMeshOwner } from '@/libs/map/external-map-meshes'
import { formatBytes } from '@/libs/utils'

vi.mock('@/composables/snackbar', () => ({ openSnackbar: vi.fn() }))
vi.mock('@/libs/generic-websocket', () => ({
  listenToGenericWebSocketConnections: vi.fn(),
  listenToGenericWebSocketJsonMessages: vi.fn(),
}))
let hasWebGl2 = true
vi.mock('@/libs/map/external-map-meshes-gl', () => ({ mapMeshGlRenderer: () => (hasWebGl2 ? {} : undefined) }))
vi.mock('@/stores/widgetManager', () => ({ useWidgetManagerStore: () => ({ currentProfile: profile }) }))

const profile = reactive({ views: [] as Record<'widgets', Record<'hash', string>[]>[] })
const { handleExternalMapMeshMessage, meshes, removeWidgetMeshes } = useExternalMapMeshes()
// What the generic WebSocket connections are handed, taken before any test resets the mocks.
const [[onWebSocketMessage]] = vi.mocked(listenToGenericWebSocketJsonMessages).mock.calls
const [[onWebSocketConnections]] = vi.mocked(listenToGenericWebSocketConnections).mock.calls

// `count` quads of about 10 m side, side by side eastwards from Florianópolis, each with a 1-texel strip.
const quads = (count: number): Record<string, ArrayBufferView> => {
  const corners = new Float64Array(count * 8)
  for (let i = 0; i < count; i++) {
    const lon = -48.55 + i * 0.0001
    corners.set([lon, -27.59, lon + 0.0001, -27.59, lon + 0.0001, -27.5901, lon, -27.5901], i * 8)
  }
  return { corners, uv: new Float32Array(count * 8).fill(0.5), texels: new Uint8Array(count) }
}

const mesh = (id: string, capacity = 4): Record<string, unknown> => ({
  id,
  name: 'Test',
  capacity,
  texels: { format: 'r8', width: 1, height: 1 },
})

const budgetKey = 'cockpit-map-mesh-budget-bytes'
const defaultBudgetBytes = 218 * 1024 * 1024

const send = (...messages: Record<string, unknown>[]): ExternalMapMeshResult[] => {
  const answers: (ExternalMapMeshResult | ExternalMapCapabilities)[] = []
  messages.forEach((message) => handleExternalMapMeshMessage(message, (answer) => answers.push(answer)))
  return answers as ExternalMapMeshResult[]
}

afterEach(() => {
  vi.restoreAllMocks()
  hasWebGl2 = true
})

describe('cockpit:getMapCapabilities', () => {
  test('tells the mesh version, limits and formats, and whether meshes are drawn', () => {
    const [capabilities] = send({ type: 'cockpit:getMapCapabilities', requestId: 'caps' }) as unknown[]
    expect(capabilities).toEqual({
      type: 'cockpit:mapCapabilities',
      requestId: 'caps',
      meshes: {
        version: 1,
        drawn: true,
        maxCapacity: 1 << 20,
        maxQuadsPerMessage: 4096,
        maxMessageBytes: 2 * 1024 * 1024,
        maxTexelSide: 2048,
        maxStripBytes: 2 * 1024 * 1024 - 96,
        budgetBytes: defaultBudgetBytes,
        usedBytes: meshes.reservedBytes(),
        formats: ['r8', 'rgba8'],
      },
    })
  })

  test('tells what all meshes reserve for their full capacity, not the bytes written so far', () => {
    const sonar = { ...mesh('capabilities-used', 11264), texels: { format: 'r8', width: 1200, height: 1 } }
    const [created, written, used] = send(
      { type: 'cockpit:setMapMesh', requestId: 'set', mesh: sonar },
      {
        type: 'cockpit:setMapMeshQuads',
        requestId: 'write',
        id: 'capabilities-used',
        ...quads(1),
        texels: new Uint8Array(1200),
      },
      { type: 'cockpit:getMapCapabilities', requestId: 'caps' }
    ) as unknown as [ExternalMapMeshResult, ExternalMapMeshResult, ExternalMapCapabilities]
    expect([created, written]).toMatchObject([{ ok: true }, { ok: true }])
    // Only the first of its 6 pages is allocated.
    expect(meshes.meshes.get('capabilities-used')?.pages.filter(Boolean)).toHaveLength(1)
    const [, freed] = send(
      { type: 'cockpit:removeMapMesh', requestId: 'remove', id: 'capabilities-used' },
      { type: 'cockpit:getMapCapabilities', requestId: 'caps' }
    ) as unknown as [ExternalMapMeshResult, ExternalMapCapabilities]
    expect(used.meshes.usedBytes - freed.meshes.usedBytes).toBe(14_283_776)
  })

  test('says meshes are not drawn without WebGL2, while mesh commands are still applied', () => {
    hasWebGl2 = false
    const answers = send(
      { type: 'cockpit:getMapCapabilities', requestId: 'caps' },
      { type: 'cockpit:setMapMesh', requestId: 'set', mesh: mesh('capabilities-undrawn') },
      { type: 'cockpit:setMapMeshQuads', requestId: 'write', id: 'capabilities-undrawn', ...quads(2) }
    )
    expect((answers[0] as unknown as ExternalMapCapabilities).meshes.drawn).toBe(false)
    expect(answers[1]).toMatchObject({ ok: true })
    expect(answers[2]).toMatchObject({ ok: true, first: 0, count: 2, head: 2 })
  })

  test('needs a requestId, since its only purpose is the answer', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    expect(send({ type: 'cockpit:getMapCapabilities' })).toEqual([])
    expect(warn).toHaveBeenCalledOnce()
  })
})

describe('mesh command answers', () => {
  test('tell an auto-index sender which slots it wrote, wrapping at the capacity', () => {
    const answers = send(
      { type: 'cockpit:setMapMesh', requestId: 'a', mesh: mesh('answers-ring') },
      { type: 'cockpit:setMapMeshQuads', requestId: 'b', id: 'answers-ring', ...quads(3) },
      { type: 'cockpit:setMapMeshQuads', requestId: 'c', id: 'answers-ring', ...quads(3) },
      { type: 'cockpit:setMapMeshQuads', requestId: 'd', id: 'answers-ring', first: 0, ...quads(1) }
    )
    const result = { type: 'cockpit:mapMeshResult', id: 'answers-ring', ok: true, capacity: 4 }
    expect(answers).toEqual([
      { ...result, requestId: 'a', head: 0 },
      { ...result, requestId: 'b', first: 0, count: 3, head: 3 },
      { ...result, requestId: 'c', first: 3, count: 3, head: 2 },
      { ...result, requestId: 'd', first: 0, count: 1, head: 1 },
    ])
  })

  test('report the head a redefined mesh kept, so a restarted sender knows where auto-index writes go', () => {
    send({ type: 'cockpit:setMapMesh', mesh: mesh('answers-kept') })
    send({ type: 'cockpit:setMapMeshQuads', id: 'answers-kept', ...quads(2) })
    const [kept] = send({ type: 'cockpit:setMapMesh', requestId: 'again', mesh: mesh('answers-kept') })
    expect(kept).toMatchObject({ ok: true, head: 2 })
    const [cleared] = send({ type: 'cockpit:clearMapMesh', requestId: 'clear', id: 'answers-kept' })
    expect(cleared).toMatchObject({ ok: true, head: 0, capacity: 4 })
  })

  test('are never sent without a requestId, and a malformed one rejects the command unanswered', () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    const answers = send(
      { type: 'cockpit:setMapMesh', mesh: mesh('answers-quiet') },
      { type: 'cockpit:setMapMeshQuads', id: 'answers-quiet', ...quads(1) },
      { type: 'cockpit:setMapMeshQuads', requestId: 7.5, id: 'answers-quiet', ...quads(1) },
      { type: 'cockpit:setMapMeshQuads', requestId: '', id: 'answers-quiet', ...quads(1) }
    )
    expect(answers).toEqual([])
    expect(meshes.meshes.get('answers-quiet')?.head).toBe(1)
  })

  test('echo an integer requestId as a number, for rejected commands and capability queries too', () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    const answers = send(
      { type: 'cockpit:setMapMesh', requestId: 1, mesh: mesh('answers-numeric') },
      { type: 'cockpit:setMapMeshQuads', requestId: 0, id: 'answers-numeric', ...quads(1) },
      { type: 'cockpit:setMapMeshQuads', requestId: 2, id: 'answers-numeric', ...quads(1), uv: new Float32Array(2) },
      { type: 'cockpit:getMapCapabilities', requestId: -7 }
    ) as unknown as {
      /**
       *
       */
      requestId: unknown
      /**
       *
       */
      ok?: boolean
    }[]
    expect(answers.map(({ requestId, ok }) => [requestId, ok])).toEqual([
      [1, true],
      [0, true],
      [2, false],
      [-7, undefined],
    ])
  })

  test('explain rejections in the order the commands were sent, warning once per mesh and kind of rejection', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    const answers = send(
      { type: 'cockpit:setMapMesh', requestId: '1', mesh: mesh('answers-rejected') },
      { type: 'cockpit:setMapMeshQuads', requestId: '2', id: 'answers-rejected', ...quads(1), uv: new Float32Array(2) },
      { type: 'cockpit:setMapMeshQuads', requestId: '3', id: 'answers-rejected', first: 3, ...quads(2) },
      { type: 'cockpit:removeMapMeshQuads', id: 'answers-rejected', first: 4, count: 1 },
      { type: 'cockpit:setMapMeshQuads', requestId: '4', id: 'answers-rejected', ...quads(1) }
    )
    localStorage.setItem(budgetKey, String(meshes.reservedBytes()))
    const grow = { type: 'cockpit:setMapMesh', mesh: mesh('answers-rejected', 8) }
    send(grow, grow)
    localStorage.removeItem(budgetKey)
    expect(answers.map(({ requestId, ok }) => [requestId, ok])).toEqual([
      ['1', true],
      ['2', false],
      ['3', false],
      ['4', true],
    ])
    expect(answers[1].error).toContain('8 numbers per quad')
    expect(answers[2].error).toContain('do not fit')
    expect(answers[1]).not.toHaveProperty('head')
    // The removal fails like write 3, only with other slot numbers, so it is the same kind of rejection.
    expect(warn.mock.calls.map(([warning]) => warning)).toEqual([
      expect.stringContaining("mesh 'answers-rejected'. Invalid command. uv"),
      expect.stringContaining("mesh 'answers-rejected'. Slots 3 to 4 do not fit"),
      expect.stringContaining("mesh 'answers-rejected'. Mesh 'answers-rejected' needs 1576 bytes"),
    ])
  })

  test('warn once for each mesh rejected for the same kind of reason', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    const badUv = (id: string): Record<string, unknown> => ({
      type: 'cockpit:setMapMeshQuads',
      id,
      ...quads(1),
      uv: new Float32Array(2),
    })
    send({ type: 'cockpit:setMapMesh', mesh: mesh('warned-1') }, { type: 'cockpit:setMapMesh', mesh: mesh('warned-2') })
    send(badUv('warned-1'), badUv('warned-2'), badUv('warned-1'), badUv('warned-2'))
    expect(warn.mock.calls.map(([warning]) => warning)).toEqual([
      expect.stringContaining("mesh 'warned-1'. Invalid command. uv"),
      expect.stringContaining("mesh 'warned-2'. Invalid command. uv"),
    ])
  })

  test('reject commands for a mesh that does not exist, and stop reporting a removed one', () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    const answers = send(
      { type: 'cockpit:clearMapMesh', requestId: 'missing', id: 'answers-missing' },
      { type: 'cockpit:setMapMesh', mesh: mesh('answers-removed') },
      { type: 'cockpit:removeMapMesh', requestId: 'removed', id: 'answers-removed' }
    )
    expect(answers[0]).toMatchObject({
      id: 'answers-missing',
      ok: false,
      error: "Mesh 'answers-missing' does not exist.",
    })
    expect(answers[1]).toEqual({ type: 'cockpit:mapMeshResult', requestId: 'removed', id: 'answers-removed', ok: true })
  })
})

describe('texel arrays', () => {
  test("write a canvas's Uint8ClampedArray as is, and answer any other type with the types they can be", () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    const write = (texels: unknown): ExternalMapMeshResult =>
      send({
        type: 'cockpit:setMapMeshQuads',
        requestId: 'write',
        id: 'texel-arrays',
        ...quads(1),
        first: 0,
        texels,
      })[0]
    const [created] = send({ type: 'cockpit:setMapMesh', requestId: 'set', mesh: mesh('texel-arrays') })
    expect(created).toMatchObject({ ok: true })
    expect(write(Uint8ClampedArray.of(200))).toMatchObject({ ok: true, first: 0, count: 1 })
    expect(meshes.meshes.get('texel-arrays')?.pages[0]?.texels[0]).toBe(200)
    for (const texels of [new Float32Array(1), [200], new ArrayBuffer(1)]) {
      expect(write(texels)).toEqual({
        type: 'cockpit:mapMeshResult',
        requestId: 'write',
        id: 'texel-arrays',
        ok: false,
        error: 'Invalid command. texels: Expected a Uint8Array or Uint8ClampedArray, or base64 of its bytes.',
      })
    }
  })
})

describe('strip sizes', () => {
  // `count` quads as in `quads`, each with a strip of `stripBytes` texel bytes and, when asked, a tint.
  const stripQuads = (count: number, stripBytes: number, tinted = false): Record<string, ArrayBufferView> => ({
    ...quads(count),
    texels: new Uint8Array(count * stripBytes),
    ...(tinted ? { tint: new Uint8Array(count * 4).fill(255) } : {}),
  })
  const stripMesh = (id: string, format: string, width: number, height: number): Record<string, unknown> => ({
    ...mesh(id, 2),
    texels: { format, width, height },
  })

  test('accept the largest strips that fit a message as one quad, write them, and allow a tint only where it fits', () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    for (const [format, width, height] of [
      ['r8', 1846, 1136],
      ['rgba8', 923, 568],
    ] as const) {
      const id = `strips-largest-${format}`
      const stripBytes = width * height * (format === 'r8' ? 1 : 4)
      const [created, written, tinted] = send(
        { type: 'cockpit:setMapMesh', requestId: 'set', mesh: stripMesh(id, format, width, height) },
        { type: 'cockpit:setMapMeshQuads', requestId: 'write', id, ...stripQuads(1, stripBytes) },
        { type: 'cockpit:setMapMeshQuads', requestId: 'tinted', id, ...stripQuads(1, stripBytes, true) }
      )
      expect(created).toMatchObject({ ok: true, capacity: 2 })
      expect(written).toMatchObject({ ok: true, first: 0, count: 1, head: 1 })
      expect(tinted).toMatchObject({ ok: false })
      expect(tinted.error).toContain('at most 2097152 bytes')
    }

    const tintable = 1846 * 1135
    const [created, tinted] = send(
      { type: 'cockpit:setMapMesh', requestId: 'set', mesh: stripMesh('strips-tintable', 'r8', 1846, 1135) },
      { type: 'cockpit:setMapMeshQuads', requestId: 'tinted', id: 'strips-tintable', ...stripQuads(1, tintable, true) }
    )
    expect(created).toMatchObject({ ok: true })
    expect(tinted).toMatchObject({ ok: true, count: 1 })
  })

  test('refuse a strip no message could carry, leaving the mesh already under that id as it was', () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    const [created, written, refused] = send(
      { type: 'cockpit:setMapMesh', requestId: 'set', mesh: mesh('strips-refused') },
      { type: 'cockpit:setMapMeshQuads', requestId: 'write', id: 'strips-refused', ...quads(1) },
      { type: 'cockpit:setMapMesh', requestId: 'huge', mesh: stripMesh('strips-refused', 'r8', 2048, 1024) }
    )
    expect(created).toMatchObject({ ok: true })
    expect(written).toMatchObject({ ok: true, head: 1 })
    expect(refused).toMatchObject({ ok: false, id: 'strips-refused' })
    expect(refused.error).toContain('mesh.texels')
    expect(meshes.meshes.get('strips-refused')).toMatchObject({ stripWidth: 1, stripHeight: 1, capacity: 4, head: 1 })
  })
})

describe('mesh owners', () => {
  const widget = (widgetHash: string, origin = 'http://sonar.local'): MapMeshOwner => ({
    kind: 'widget',
    widgetHash,
    origin,
  })
  const sendFrom = (sender: MapMeshOwner | undefined, message: Record<string, unknown>): ExternalMapMeshResult[] => {
    const answers: ExternalMapMeshResult[] = []
    const reply = (answer: object): number => answers.push(answer as ExternalMapMeshResult)
    if (sender?.kind === 'websocket') onWebSocketMessage(message, reply, sender.url)
    else handleExternalMapMeshMessage(message, reply, sender)
    return answers
  }
  const setFrom = (sender: MapMeshOwner, id: string): void =>
    handleExternalMapMeshMessage({ type: 'cockpit:setMapMesh', mesh: mesh(id) }, undefined, sender)
  const setOverWebSocket = (url: string, id: string): void =>
    onWebSocketMessage({ type: 'cockpit:setMapMesh', mesh: mesh(id) }, () => undefined, url)
  const connections = (...urls: [string, GenericWebSocketConnection['status']][]): void =>
    onWebSocketConnections(Object.fromEntries(urls.map(([url, status]) => [url, { url, status }])))
  const ownerOf = (id: string): MapMeshOwner | undefined => meshes.meshes.get(id)?.owner

  test('refuses every change from any sender but the one that set the mesh, warning once and changing nothing', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    const owner = widget('owner-a')
    setFrom(owner, 'owner-kept-by-a')
    sendFrom(owner, { type: 'cockpit:setMapMeshQuads', id: 'owner-kept-by-a', first: 0, ...quads(2) })
    const before = structuredClone(meshes.meshes.get('owner-kept-by-a'))
    const others = [
      widget('owner-b'),
      widget('owner-a', 'http://elsewhere.local'),
      { kind: 'websocket', url: 'ws://owner-sender' } as const,
      undefined,
    ]
    const commands = (): Record<string, unknown>[] => [
      { type: 'cockpit:setMapMesh', mesh: { ...mesh('owner-kept-by-a', 8), name: 'Taken' } },
      { type: 'cockpit:setMapMeshQuads', id: 'owner-kept-by-a', first: 0, ...quads(1) },
      { type: 'cockpit:removeMapMeshQuads', id: 'owner-kept-by-a', first: 0, count: 1 },
      { type: 'cockpit:clearMapMesh', id: 'owner-kept-by-a' },
      { type: 'cockpit:removeMapMesh', id: 'owner-kept-by-a' },
    ]

    const answers = others.flatMap((sender) =>
      commands().flatMap((command) => sendFrom(sender, { ...command, requestId: 'not-yours' }))
    )
    const error = "Mesh 'owner-kept-by-a' belongs to another sender."
    const refusal = { type: 'cockpit:mapMeshResult', requestId: 'not-yours', id: 'owner-kept-by-a', ok: false, error }
    expect(answers).toEqual(Array(others.length * commands().length).fill({ ...refusal, code: 'owner' }))
    expect(meshes.meshes.get('owner-kept-by-a')).toEqual(before)
    expect(warn.mock.calls).toEqual([[`[ExternalMapMeshes] Ignoring command for mesh 'owner-kept-by-a'. ${error}`]])

    expect(sendFrom(owner, { type: 'cockpit:setMapMesh', requestId: 'mine', mesh: mesh('owner-kept-by-a') })).toEqual([
      { type: 'cockpit:mapMeshResult', requestId: 'mine', id: 'owner-kept-by-a', ok: true, head: 2, capacity: 4 },
    ])
    expect(sendFrom(owner, { type: 'cockpit:removeMapMesh', requestId: 'mine', id: 'owner-kept-by-a' })).toEqual([
      { type: 'cockpit:mapMeshResult', requestId: 'mine', id: 'owner-kept-by-a', ok: true },
    ])
  })

  test('lets anyone change a mesh set without a sender, the first sender to set it again becoming its owner', () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    send({ type: 'cockpit:setMapMesh', mesh: mesh('owner-none') })
    expect(ownerOf('owner-none')).toBeUndefined()
    const [written] = send({ type: 'cockpit:setMapMeshQuads', id: 'owner-none', requestId: 'any', ...quads(1) })
    expect(written).toMatchObject({ ok: true })
    sendFrom(widget('owner-b'), { type: 'cockpit:setMapMeshQuads', id: 'owner-none', ...quads(1) })
    expect(meshes.meshes.get('owner-none')).toMatchObject({ head: 2, owner: undefined })

    setFrom(widget('owner-b'), 'owner-none')
    expect(ownerOf('owner-none')).toEqual(widget('owner-b'))
    const [refused] = send({ type: 'cockpit:clearMapMesh', id: 'owner-none', requestId: 'any' })
    expect(refused).toMatchObject({ ok: false, code: 'owner' })
    removeWidgetMeshes('owner-b')
  })

  test('frees the id once its owner goes away, for the next sender to set it and own it', () => {
    setFrom(widget('owner-leaving'), 'owner-freed-by-widget')
    removeWidgetMeshes('owner-leaving')
    setFrom(widget('owner-next'), 'owner-freed-by-widget')
    expect(ownerOf('owner-freed-by-widget')).toEqual(widget('owner-next'))

    connections(['ws://owner-leaving', 'connected'])
    setOverWebSocket('ws://owner-leaving', 'owner-freed-by-connection')
    connections()
    setFrom(widget('owner-next'), 'owner-freed-by-connection')
    expect(ownerOf('owner-freed-by-connection')).toEqual(widget('owner-next'))
    removeWidgetMeshes('owner-next')
  })

  test('lets Cockpit itself clear or remove a mesh whoever set it, which frees its id', () => {
    setFrom(widget('owner-a'), 'owner-operated')
    sendFrom(widget('owner-a'), { type: 'cockpit:setMapMeshQuads', id: 'owner-operated', ...quads(2) })
    meshes.clear('owner-operated')
    expect(meshes.meshes.get('owner-operated')).toMatchObject({ head: 0, highWater: 0, owner: widget('owner-a') })
    meshes.remove('owner-operated')
    expect(meshes.meshes.has('owner-operated')).toBe(false)
    setOverWebSocket('ws://owner-sender', 'owner-operated')
    expect(ownerOf('owner-operated')).toEqual({ kind: 'websocket', url: 'ws://owner-sender' })
    meshes.remove('owner-operated')
  })

  test('removes only the meshes of the widget whose page went away', () => {
    setFrom(widget('owner-gone'), 'owner-gone-1')
    setFrom(widget('owner-gone'), 'owner-gone-2')
    setFrom(widget('owner-staying'), 'owner-staying')
    setOverWebSocket('ws://owner-sender', 'owner-over-websocket')
    removeWidgetMeshes('owner-gone')
    const left = ['owner-gone-1', 'owner-gone-2', 'owner-staying', 'owner-over-websocket'].filter((id) =>
      meshes.meshes.has(id)
    )
    expect(left).toEqual(['owner-staying', 'owner-over-websocket'])
    left.forEach((id) => meshes.remove(id))
  })

  test('removes the meshes of a removed WebSocket connection, and keeps those of one that only disconnected', () => {
    connections(['ws://owner-removed', 'connected'], ['ws://owner-kept', 'connected'])
    setOverWebSocket('ws://owner-removed', 'owner-removed')
    setOverWebSocket('ws://owner-kept', 'owner-kept')
    setFrom(widget('owner-widget'), 'owner-widget')
    connections(['ws://owner-removed', 'disconnected'], ['ws://owner-kept', 'disconnected'])
    connections(['ws://owner-removed', 'connecting'], ['ws://owner-kept', 'connected'])
    expect(['owner-removed', 'owner-kept', 'owner-widget'].every((id) => meshes.meshes.has(id))).toBe(true)
    connections(['ws://owner-kept', 'connected'])
    expect(meshes.meshes.has('owner-removed')).toBe(false)
    expect(meshes.meshes.has('owner-kept')).toBe(true)
    expect(meshes.meshes.has('owner-widget')).toBe(true)
  })

  test('removes the meshes of a widget that left the profile, and keeps those of one that only unmounted', async () => {
    profile.views = [
      { widgets: [{ hash: 'owner-profile-deleted' }, { hash: 'owner-profile-kept' }] },
      { widgets: [{ hash: 'owner-profile-in-deleted-view' }] },
    ]
    await nextTick()
    const ids = [
      'owner-profile-deleted',
      'owner-profile-kept',
      'owner-profile-in-deleted-view',
      'owner-profile-never-in',
    ]
    ids.forEach((id) => setFrom(widget(id), id))
    const left = (): string[] => ids.filter((id) => meshes.meshes.has(id))

    profile.views[0].widgets.splice(0, 1)
    await nextTick()
    expect(left()).toEqual(['owner-profile-kept', 'owner-profile-in-deleted-view', 'owner-profile-never-in'])
    profile.views.splice(1, 1)
    await nextTick()
    expect(left()).toEqual(['owner-profile-kept', 'owner-profile-never-in'])
    // Another profile holding the same widget, as a copy of the layout synced from the vehicle does.
    profile.views = [{ widgets: [{ hash: 'owner-profile-kept' }] }]
    await nextTick()
    expect(left()).toEqual(['owner-profile-kept', 'owner-profile-never-in'])
    profile.views = []
    await nextTick()
    expect(left()).toEqual(['owner-profile-never-in'])
    meshes.remove('owner-profile-never-in')
  })
})

describe('memory budget', () => {
  const ping360Bytes = 14_283_776
  const sonarMesh = (id: string): Record<string, unknown> => ({
    ...mesh(id, 11264),
    texels: { format: 'r8', width: 1200, height: 1 },
  })
  const capabilities = (): ExternalMapCapabilities['meshes'] => {
    const [answer] = send({ type: 'cockpit:getMapCapabilities', requestId: 'caps' }) as unknown[]
    return (answer as ExternalMapCapabilities).meshes
  }

  afterEach(() => localStorage.removeItem(budgetKey))

  test('refuses a definition or a redefinition past the budget, telling the sender why in numbers', () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    const usedBytes = meshes.reservedBytes()
    localStorage.setItem(budgetKey, String(usedBytes + ping360Bytes - 1))
    const [refused, written] = send(
      { type: 'cockpit:setMapMesh', requestId: 'set', mesh: sonarMesh('budget-refused') },
      {
        type: 'cockpit:setMapMeshQuads',
        requestId: 'write',
        id: 'budget-refused',
        ...quads(1),
        texels: new Uint8Array(1200),
      }
    )
    expect(refused).toEqual({
      type: 'cockpit:mapMeshResult',
      requestId: 'set',
      id: 'budget-refused',
      ok: false,
      error: expect.stringContaining(`${ping360Bytes} bytes`),
      code: 'budget',
      usedBytes,
      previousBytes: 0,
      budgetBytes: usedBytes + ping360Bytes - 1,
      requestedBytes: ping360Bytes,
    })
    expect(written).toMatchObject({ ok: false, error: "Mesh 'budget-refused' does not exist." })

    // 4 slots of 68 bytes and 1 texel, plus the palette.
    const smallBytes = 1024 + 4 * 69
    send(
      { type: 'cockpit:setMapMesh', mesh: mesh('budget-refused') },
      { type: 'cockpit:setMapMeshQuads', id: 'budget-refused', ...quads(1) }
    )
    const [grown] = send({ type: 'cockpit:setMapMesh', requestId: 'grow', mesh: sonarMesh('budget-refused') })
    expect(grown).toMatchObject({
      ok: false,
      code: 'budget',
      usedBytes: usedBytes + smallBytes,
      previousBytes: smallBytes,
      requestedBytes: ping360Bytes,
    })
    expect(capabilities().usedBytes).toBe(usedBytes + smallBytes)
    expect(meshes.meshes.get('budget-refused')).toMatchObject({ capacity: 4, stripWidth: 1, head: 1, highWater: 1 })

    localStorage.setItem(budgetKey, String(usedBytes + ping360Bytes))
    const [created] = send({ type: 'cockpit:setMapMesh', requestId: 'set', mesh: sonarMesh('budget-refused') })
    expect(created).toMatchObject({ ok: true })
    send({ type: 'cockpit:removeMapMesh', id: 'budget-refused' })
  })

  test('tells the operator once a session about each mesh refused, in memory sizes', () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    vi.mocked(openSnackbar).mockClear()
    const usedBytes = meshes.reservedBytes()
    localStorage.setItem(budgetKey, String(usedBytes + 1024 * 1024))
    const refuse = (id: string): unknown[] => send({ type: 'cockpit:setMapMesh', requestId: id, mesh: sonarMesh(id) })
    expect([refuse('budget-told'), refuse('budget-told'), refuse('budget-told-too')].flat()).toMatchObject([
      { ok: false, code: 'budget' },
      { ok: false, code: 'budget' },
      { ok: false, code: 'budget' },
    ])
    expect(vi.mocked(openSnackbar).mock.calls).toEqual([
      [
        {
          message:
            'Cannot show the map mesh "Test": it needs 13.62 MiB of memory, but only 1 MiB of the ' +
            `${formatBytes(usedBytes + 1024 * 1024)} map mesh memory limit is free. Raise the limit in the general ` +
            'configuration.',
          variant: 'error',
        },
      ],
      [expect.objectContaining({ variant: 'error' })],
    ])
  })

  test('is a setting of this computer, falling back to the default when the stored value is not a positive whole number', () => {
    expect(capabilities().budgetBytes).toBe(defaultBudgetBytes)
    localStorage.setItem(budgetKey, '104857600')
    expect(capabilities().budgetBytes).toBe(104_857_600)
    localStorage.setItem(budgetKey, '1.5')
    expect(capabilities().budgetBytes).toBe(defaultBudgetBytes)
  })

  test('cannot be changed by a sender', () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    const budgetBytes = meshes.reservedBytes()
    localStorage.setItem(budgetKey, String(budgetBytes))
    const answers = send(
      { type: 'cockpit:setMapMeshBudget', requestId: 'raise', budgetBytes: 1e12 },
      {
        type: 'cockpit:setMapMesh',
        requestId: 'set',
        budgetBytes: 1e12,
        mesh: { ...mesh('budget-raise'), budgetBytes: 1e12 },
      }
    )
    expect(answers).toEqual([expect.objectContaining({ requestId: 'set', ok: false, code: 'budget', budgetBytes })])
    capabilities().budgetBytes = 1e12
    expect(capabilities().budgetBytes).toBe(budgetBytes)
    expect(localStorage.getItem(budgetKey)).toBe(String(budgetBytes))
    expect(meshes.meshes.has('budget-raise')).toBe(false)
  })
})

// A connection that drops and comes back keeps the shared store, so the mesh is as the sender last left it.
describe('replaying a mesh on a new connection', () => {
  const write = (id: string, first: number, texels: number[]): Record<string, unknown> => ({
    type: 'cockpit:setMapMeshQuads',
    requestId: `write-${first}`,
    id,
    first,
    ...quads(texels.length),
    texels: Uint8Array.from(texels),
  })
  // Texel of every slot, and whether it holds a quad, of a 4-slot mesh of 1-texel strips on one page.
  const slots = (id: string): [number, boolean][] => {
    const page = meshes.meshes.get(id)?.pages[0]
    const floats = page ? page.instanceFloats.length / page.slotCount : 0
    return [0, 1, 2, 3].map((slot) => [
      page?.texels[slot] ?? 0,
      page?.instanceFloats.subarray(slot * floats, (slot + 1) * floats).some((value) => value !== 0) ?? false,
    ])
  }
  const shown = (id: string): void => {
    send({ type: 'cockpit:setMapMesh', mesh: mesh(id) }, write(id, 0, [1, 2, 3, 4]))
  }

  test('keeps every quad the replay leaves out when the mesh is set again without clearing it', () => {
    shown('replay-kept')
    send({ type: 'cockpit:setMapMesh', mesh: mesh('replay-kept') }, write('replay-kept', 2, [9]))
    expect(slots('replay-kept')).toEqual([
      [1, true],
      [2, true],
      [9, true],
      [4, true],
    ])
  })

  test('holds only the replayed quads after setting, clearing and replaying it, with the same numbering', () => {
    shown('replay-cleared')
    const answers = send(
      { type: 'cockpit:setMapMesh', requestId: 'set', mesh: mesh('replay-cleared') },
      { type: 'cockpit:clearMapMesh', requestId: 'clear', id: 'replay-cleared' },
      write('replay-cleared', 2, [9])
    )
    expect(answers.map(({ requestId, ok }) => [requestId, ok])).toEqual([
      ['set', true],
      ['clear', true],
      ['write-2', true],
    ])
    expect(slots('replay-cleared')).toEqual([
      [0, false],
      [0, false],
      [9, true],
      [0, false],
    ])
  })
})

describe('meshCount', () => {
  test('follows meshes being added and removed, but not quads being written', () => {
    const { meshCount } = useExternalMapMeshes()
    const before = meshCount.value
    send({ type: 'cockpit:setMapMesh', mesh: mesh('count') })
    expect(meshCount.value).toBe(before + 1)
    send({ type: 'cockpit:setMapMeshQuads', id: 'count', ...quads(2) })
    expect(meshCount.value).toBe(before + 1)
    send({ type: 'cockpit:removeMapMesh', id: 'count' })
    expect(meshCount.value).toBe(before)
  })
})

describe('mesh summaries', () => {
  test('follow the meshes only while shown, and stop once their scope ends', async () => {
    // The store's own listeners, private, read as is rather than through a test-only API.
    const listeners = (): number => Reflect.get(meshes, 'listeners').size
    const before = listeners()
    const shown = ref(false)
    const scope = effectScope()
    const summaries = scope.run(() => useExternalMapMeshSummaries(() => shown.value))
    const summaryOf = (id: string): unknown => summaries?.value.find((summary) => summary.id === id)
    send({ type: 'cockpit:setMapMesh', mesh: mesh('summary-scan') })
    expect(listeners()).toBe(before)
    expect(summaryOf('summary-scan')).toBeUndefined()

    shown.value = true
    await nextTick()
    expect(listeners()).toBe(before + 1)
    expect(summaryOf('summary-scan')).toEqual({
      id: 'summary-scan',
      name: 'Test',
      usedQuads: 0,
      capacity: 4,
      reservedBytes: 1024 + 4 * 69,
      owner: undefined,
    })

    shown.value = false
    await nextTick()
    expect(listeners()).toBe(before)
    shown.value = true
    await nextTick()
    scope.stop()
    expect(listeners()).toBe(before)
    send({ type: 'cockpit:removeMapMesh', id: 'summary-scan' })
  })
})
