import { flushPromises } from '@vue/test-utils'
import { afterEach, describe, expect, test, vi } from 'vitest'

import { useExternalMapMeshes } from '@/composables/map/useExternalMapMeshes'
import { useExternalMapOverlays } from '@/composables/map/useExternalMapOverlays'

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
vi.mock('@/composables/snackbar', () => ({ openSnackbar: vi.fn() }))
vi.mock('@/libs/generic-websocket', () => ({ listenToGenericWebSocketJsonMessages: vi.fn() }))
vi.mock('@/libs/map/overlay-import', () => ({
  deleteStoredOverlay: vi.fn(),
  importGeoTiffFile: vi.fn(),
  OverlayStorageQuotaError: class extends Error {},
}))
vi.mock('@/libs/utils-data-lake', () => ({ replaceDataLakeInputsInString: (text: string) => text }))

const { handleExternalMapOverlayMessage, overlays } = useExternalMapOverlays()
const { handleExternalMapMeshMessage, meshes } = useExternalMapMeshes()

const setMesh = (id: string): void =>
  handleExternalMapMeshMessage({
    type: 'cockpit:setMapMesh',
    mesh: { id, name: 'Scan', capacity: 4, texels: { format: 'r8', width: 1, height: 1 } },
  })

const setOverlay = async (id: string): Promise<void> => {
  const geojson = { type: 'FeatureCollection', features: [] }
  handleExternalMapOverlayMessage({
    type: 'cockpit:setMapOverlay',
    overlay: { id, name: 'Track', live: true, geojson },
  })
  await flushPromises()
}

const removeMapOverlay = async (id: string): Promise<void> => {
  handleExternalMapOverlayMessage({ type: 'cockpit:removeMapOverlay', id })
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
})
