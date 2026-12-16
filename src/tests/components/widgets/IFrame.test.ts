import { flushPromises, shallowMount } from '@vue/test-utils'
import { afterEach, expect, test, vi } from 'vitest'
import { reactive } from 'vue'

import IFrame from '@/components/widgets/IFrame.vue'
import { useExternalMapMeshes } from '@/composables/map/useExternalMapMeshes'
import { useExternalMapOverlays } from '@/composables/map/useExternalMapOverlays'
import { getDataLakeVariableData } from '@/libs/actions/data-lake'
import { Widget, WidgetType } from '@/types/widgets'

vi.mock('@/composables/map/useExternalMapMeshes', () => {
  const meshes = { handleExternalMapMeshMessage: vi.fn(), removeWidgetMeshes: vi.fn() }
  return { useExternalMapMeshes: () => meshes }
})
vi.mock('@/composables/map/useExternalMapOverlays', () => {
  const overlays = { handleExternalMapOverlayMessage: vi.fn() }
  return { useExternalMapOverlays: () => overlays }
})
vi.mock('@/composables/usePointsOfInterest', () => ({
  usePointsOfInterest: () => ({ handleExternalPoiMessage: vi.fn() }),
}))
vi.mock('@/composables/snackbar', () => ({ openSnackbar: vi.fn() }))
vi.mock('@/assets/defaults', () => ({ defaultBlueOsAddress: 'blueos.local' }))
vi.mock('@/libs/actions/data-lake', () => ({
  getDataLakeVariableData: vi.fn(),
  listenDataLakeVariable: () => 'listener',
  unlistenDataLakeVariable: vi.fn(),
}))
vi.mock('@/stores/appInterface', () => ({ useAppInterfaceStore: () => ({ globalGlassMenuStyles: {} }) }))
vi.mock('@/stores/widgetManager', () => ({
  useWidgetManagerStore: () => ({
    editingMode: false,
    allowMovingAndResizing: vi.fn(),
    isWidgetOnActiveView: () => true,
    widgetManagerVars: () => ({ configMenuOpen: false }),
  }),
}))
vi.mock('@/components/ExpansiblePanel.vue', () => ({ default: {} }))
vi.mock('vuetify/components/VBtn', () => ({ VBtn: {} }))
vi.mock('vuetify/components/VCard', () => ({ VCard: {}, VCardActions: {}, VCardText: {}, VCardTitle: {} }))
vi.mock('vuetify/components/VDialog', () => ({ VDialog: {} }))
vi.mock('vuetify/components/VDivider', () => ({ VDivider: {} }))
vi.mock('vuetify/components/VIcon', () => ({ VIcon: {} }))
vi.mock('vuetify/components/VProgressCircular', () => ({ VProgressCircular: {} }))
vi.mock('vuetify/components/VProgressLinear', () => ({ VProgressLinear: {} }))
vi.mock('vuetify/components/VSelect', () => ({ VSelect: {} }))
vi.mock('vuetify/components/VSlider', () => ({ VSlider: {} }))
vi.mock('vuetify/components/VSwitch', () => ({ VSwitch: {} }))
vi.mock('vuetify/components/VTextField', () => ({ VTextField: {} }))
vi.mock('vuetify/lib/directives/index.mjs', () => ({ Tooltip: {} }))

const { handleExternalMapMeshMessage, removeWidgetMeshes } = useExternalMapMeshes()
const { handleExternalMapOverlayMessage } = useExternalMapOverlays()

afterEach(() => {
  vi.mocked(handleExternalMapMeshMessage).mockClear()
  vi.mocked(handleExternalMapOverlayMessage).mockClear()
  vi.mocked(removeWidgetMeshes).mockClear()
})

test('owns the meshes its page sets, removes them when its URL changes, and keeps them when it unmounts', async () => {
  globalThis.fetch = vi.fn(() => Promise.resolve(new Response())) as typeof fetch
  const widget = reactive<Widget>({
    hash: 'iframe-test',
    name: 'Sonar page',
    component: WidgetType.IFrame,
    position: { x: 0, y: 0 },
    size: { width: 0.2, height: 0.2 },
    options: { source: 'http://sonar.local/', isCollapsible: true },
  })
  const wrapper = shallowMount(IFrame, { props: { widget }, attachTo: document.body })

  try {
    await flushPromises()
    const frame = wrapper.find('iframe').element as HTMLIFrameElement
    const data = { type: 'cockpit:removeMapMesh', id: 'scan' }
    window.dispatchEvent(
      new MessageEvent('message', { data, origin: 'http://sonar.local', source: frame.contentWindow })
    )
    window.dispatchEvent(new MessageEvent('message', { data, origin: 'http://other.local', source: window }))
    const sender = { kind: 'widget', widgetHash: 'iframe-test', origin: 'http://sonar.local' }
    expect(vi.mocked(handleExternalMapMeshMessage).mock.calls).toEqual([[data, expect.any(Function), sender]])
    expect(vi.mocked(handleExternalMapOverlayMessage).mock.calls).toEqual([[data, sender]])
    expect(removeWidgetMeshes).not.toHaveBeenCalled()

    widget.options.source = 'http://sonar.local/v2/'
    await flushPromises()
    expect(vi.mocked(removeWidgetMeshes).mock.calls).toEqual([['iframe-test']])
  } finally {
    wrapper.unmount()
  }
  expect(vi.mocked(removeWidgetMeshes).mock.calls).toEqual([['iframe-test']])
})

test('keeps the meshes when it mounts on the vehicle address, as on returning to its view', async () => {
  globalThis.fetch = vi.fn(() => Promise.resolve(new Response())) as typeof fetch
  vi.mocked(getDataLakeVariableData).mockReturnValue('192.168.2.2')
  const widget = reactive<Widget>({
    hash: 'iframe-test',
    name: 'Sonar extension',
    component: WidgetType.IFrame,
    position: { x: 0, y: 0 },
    size: { width: 0.2, height: 0.2 },
    options: { source: '/extensionv2/sonar/', useVehicleAddressAsBase: true, isCollapsible: true },
  })
  const wrapper = shallowMount(IFrame, { props: { widget }, attachTo: document.body })

  try {
    await flushPromises()
    expect(wrapper.find('iframe').attributes('src')).toBe('http://192.168.2.2/extensionv2/sonar/')
    expect(removeWidgetMeshes).not.toHaveBeenCalled()
  } finally {
    wrapper.unmount()
    vi.mocked(getDataLakeVariableData).mockReset()
  }
  expect(removeWidgetMeshes).not.toHaveBeenCalled()
})
