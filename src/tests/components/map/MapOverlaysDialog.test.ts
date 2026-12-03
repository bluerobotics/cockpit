import { flushPromises, mount } from '@vue/test-utils'
import { expect, test, vi } from 'vitest'
import { type SetupContext, type VNode, ref } from 'vue'

import MapOverlaysDialog from '@/components/map/MapOverlaysDialog.vue'
import { useExternalMapMeshes } from '@/composables/map/useExternalMapMeshes'

vi.mock('@/composables/map/useExternalMapOverlays', () => ({
  useExternalMapOverlays: () => ({ overlays: ref([]), removeOverlay: vi.fn() }),
}))
vi.mock('@/composables/snackbar', () => ({ openSnackbar: vi.fn() }))
vi.mock('@/libs/generic-websocket', () => ({
  listenToGenericWebSocketConnections: vi.fn(),
  listenToGenericWebSocketJsonMessages: vi.fn(),
}))
vi.mock('@/libs/map/overlay-import', () => ({
  deleteStoredOverlay: vi.fn(),
  importGeoTiffFile: vi.fn(),
  isGeoTiffFile: vi.fn(),
  OverlayStorageQuotaError: class extends Error {},
  pickGeoTiffFiles: vi.fn(),
}))
vi.mock('@/stores/appInterface', () => ({ useAppInterfaceStore: () => ({ globalGlassMenuStyles: {} }) }))
vi.mock('@/stores/mission', () => ({ useMissionStore: () => ({ mapOverlays: [] }) }))
vi.mock('@/stores/widgetManager', () => ({
  useWidgetManagerStore: () => ({
    currentProfile: { views: [{ widgets: [{ hash: 'sonar-widget', name: 'Sonar page' }] }] },
  }),
}))
// Containers render their content and buttons keep their attributes, so the test reads and clicks the dialog as shown.
vi.mock('vuetify/components/VBtn', async () => {
  const { h } = await import('vue')
  return { VBtn: (_: unknown, { attrs }: SetupContext) => h('button', attrs) }
})
vi.mock('vuetify/components/VCard', async () => {
  const { h } = await import('vue')
  const box = (_: unknown, { slots }: SetupContext): VNode => h('div', slots.default?.())
  return { VCard: box, VCardActions: box, VCardText: box, VCardTitle: box }
})
vi.mock('vuetify/components/VDialog', async () => {
  const { h } = await import('vue')
  return { VDialog: (_: unknown, { slots }: SetupContext) => h('div', slots.default?.()) }
})
vi.mock('vuetify/components/VDivider', () => ({ VDivider: () => null }))
vi.mock('vuetify/components/VIcon', () => ({ VIcon: () => null }))
vi.mock('vuetify/components/VProgressCircular', () => ({ VProgressCircular: () => null }))
vi.mock('vuetify/components/VSelect', () => ({ VSelect: () => null }))
vi.mock('vuetify/components/VSlider', () => ({ VSlider: () => null }))
vi.mock('vuetify/components/VSwitch', () => ({ VSwitch: () => null }))
vi.mock('vuetify/lib/directives/index.mjs', () => ({ Tooltip: {} }))

const { handleExternalMapMeshMessage, meshes } = useExternalMapMeshes()

const setMesh = (id: string, sender: Parameters<typeof handleExternalMapMeshMessage>[2]): void => {
  const mesh = { id, name: `Scan ${id}`, capacity: 4, texels: { format: 'r8', width: 1, height: 1 } }
  handleExternalMapMeshMessage({ type: 'cockpit:setMapMesh', mesh }, undefined, sender)
}

test('lists the map meshes with their sender, and clears or removes the one picked whoever sent it, freeing its id', async () => {
  const logUserAction = vi.fn()
  vi.stubGlobal('logUserAction', logUserAction)
  vi.useFakeTimers()
  const wrapper = mount(MapOverlaysDialog, { props: { modelValue: true } })
  expect(wrapper.text()).toContain('No map meshes received.')

  const widget = { kind: 'widget', widgetHash: 'sonar-widget', origin: 'http://sonar.local' } as const
  setMesh('widget-scan', widget)
  const corners = Float64Array.of(-48.55, -27.59, -48.5499, -27.59, -48.5499, -27.5901, -48.55, -27.5901)
  const quad = { corners, uv: new Float32Array(8), texels: Uint8Array.of(1) }
  handleExternalMapMeshMessage({ type: 'cockpit:setMapMeshQuads', id: 'widget-scan', ...quad }, undefined, widget)
  setMesh('socket-scan', { kind: 'websocket', url: 'ws://{{ vehicle-address }}:9000' })
  await flushPromises()
  // The first change shows at once, and the ones after it within half a second.
  expect(wrapper.text()).toContain('0 of 4 quads used')
  expect(wrapper.text()).not.toContain('Scan socket-scan')
  vi.advanceTimersByTime(500)
  await flushPromises()

  const text = wrapper.text()
  expect(text).not.toContain('No map meshes received.')
  expect(text).toContain('Scan widget-scan')
  expect(text).toContain('1 of 4 quads used, 1.3 KiB of memory reserved')
  expect(text).toContain('Sent by the IFrame widget "Sonar page"')
  expect(text).toContain('Sent through the WebSocket connection ws://{{ vehicle-address }}:9000')

  await wrapper.find('button[aria-label="Clear mesh"]').trigger('click')
  expect(meshes.meshes.get('widget-scan')?.highWater).toBe(0)
  expect(meshes.meshes.has('socket-scan')).toBe(true)
  await wrapper.findAll('button[aria-label="Remove mesh"]')[1].trigger('click')
  expect([...meshes.meshes.keys()]).toEqual(['widget-scan'])
  expect(logUserAction.mock.calls).toEqual([
    ['Cleared the map mesh "Scan widget-scan" sent by external software'],
    ['Removed the map mesh "Scan socket-scan" sent by external software'],
  ])
  setMesh('socket-scan', widget)
  expect(meshes.meshes.get('socket-scan')?.owner).toEqual(widget)
  wrapper.unmount()
  vi.useRealTimers()
})
