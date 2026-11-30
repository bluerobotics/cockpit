import { flushPromises } from '@vue/test-utils'
import { afterEach, describe, expect, test, vi } from 'vitest'

import { useExternalMapMeshes } from '@/composables/map/useExternalMapMeshes'
import { useExternalMapOverlays } from '@/composables/map/useExternalMapOverlays'
import { listenToGenericWebSocketJsonMessages } from '@/libs/generic-websocket'
import type { MapMeshOwner } from '@/libs/map/external-map-meshes'

vi.mock('localforage', () => ({
  default: {
    INDEXEDDB: 'indexeddb',
    createInstance: () => ({
      iterate: () => Promise.resolve(),
      setItem: () => Promise.resolve(),
      removeItem: () => Promise.resolve(),
    }),
  },
}))
vi.mock('@/stores/mission', () => ({
  useMissionStore: () => ({ mapOverlays: [], addMapOverlay: vi.fn(), removeMapOverlay: vi.fn() }),
}))
vi.mock('@/stores/widgetManager', () => ({ useWidgetManagerStore: () => ({ currentProfile: { views: [] } }) }))
vi.mock('@/composables/snackbar', () => ({ openSnackbar: vi.fn() }))
vi.mock('@/libs/generic-websocket', () => ({
  listenToGenericWebSocketConnections: vi.fn(),
  listenToGenericWebSocketJsonMessages: vi.fn(),
}))
vi.mock('@/libs/map/overlay-import', () => ({
  deleteStoredOverlay: vi.fn(),
  importGeoTiffFile: vi.fn(),
  OverlayStorageQuotaError: class extends Error {},
}))
vi.mock('@/libs/utils-data-lake', () => ({ replaceDataLakeInputsInString: (text: string) => text }))

const { handleExternalMapOverlayMessage, overlays } = useExternalMapOverlays()
const { handleExternalMapMeshMessage, meshes } = useExternalMapMeshes()
// Every command listener, as a connection hands each message to all of them, taken before any test resets the mocks.
const webSocketListeners = vi.mocked(listenToGenericWebSocketJsonMessages).mock.calls.map(([listener]) => listener)

const widget: MapMeshOwner = { kind: 'widget', widgetHash: 'sonar-widget', origin: 'http://sonar.local' }

const setMesh = (id: string, sender?: MapMeshOwner): void =>
  handleExternalMapMeshMessage(
    {
      type: 'cockpit:setMapMesh',
      mesh: { id, name: 'Scan', capacity: 4, texels: { format: 'r8', width: 1, height: 1 } },
    },
    undefined,
    sender
  )

const setOverlay = async (id: string): Promise<void> => {
  const geojson = { type: 'FeatureCollection', features: [] }
  handleExternalMapOverlayMessage({
    type: 'cockpit:setMapOverlay',
    overlay: { id, name: 'Track', live: true, geojson },
  })
  await flushPromises()
}

const removeMapOverlay = async (id: string, sender?: MapMeshOwner): Promise<void> => {
  handleExternalMapOverlayMessage({ type: 'cockpit:removeMapOverlay', id }, sender)
  await flushPromises()
}

afterEach(() => {
  vi.restoreAllMocks()
})

describe('cockpit:removeMapOverlay', () => {
  test('removes the map mesh with that id when no overlay has it, without warning', async () => {
    const warn = vi.spyOn(console, 'warn')
    setMesh('remove-mesh')
    await removeMapOverlay('remove-mesh')
    expect(meshes.meshes.has('remove-mesh')).toBe(false)
    expect(warn).not.toHaveBeenCalled()
  })

  test('removes the overlay when a mesh shares its id, keeping the mesh for a second removal', async () => {
    setMesh('remove-shared')
    await setOverlay('remove-shared')
    await removeMapOverlay('remove-shared')
    expect(overlays.value.map(({ id }) => id)).not.toContain('remove-shared')
    expect(meshes.meshes.has('remove-shared')).toBe(true)

    await removeMapOverlay('remove-shared')
    expect(meshes.meshes.has('remove-shared')).toBe(false)
  })

  test('leaves a map mesh another sender set, warning once, and removes it for the sender that set it', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    setMesh('remove-owned', widget)
    await removeMapOverlay('remove-owned', { ...widget, origin: 'http://elsewhere.local' })
    await removeMapOverlay('remove-owned')
    expect(meshes.meshes.has('remove-owned')).toBe(true)
    const error = "Mesh 'remove-owned' belongs to another sender."
    expect(warn.mock.calls).toEqual([[`[ExternalMapMeshes] Ignoring command for mesh 'remove-owned'. ${error}`]])

    await removeMapOverlay('remove-owned', widget)
    expect(meshes.meshes.has('remove-owned')).toBe(false)
  })

  test('tells a removal sent over a generic WebSocket connection apart by the connection', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    const receive = async (url: string, message: Record<string, unknown>): Promise<void> => {
      webSocketListeners.forEach((listener) => listener(message, vi.fn(), url))
      await flushPromises()
    }
    const mesh = { id: 'remove-socket', name: 'Scan', capacity: 4, texels: { format: 'r8', width: 1, height: 1 } }
    await receive('ws://sonar.local', { type: 'cockpit:setMapMesh', mesh })
    await receive('ws://other.local', { type: 'cockpit:removeMapOverlay', id: 'remove-socket' })
    expect(meshes.meshes.has('remove-socket')).toBe(true)
    await receive('ws://sonar.local', { type: 'cockpit:removeMapOverlay', id: 'remove-socket' })
    expect(meshes.meshes.has('remove-socket')).toBe(false)
  })
})
