import { mount } from '@vue/test-utils'
import { expect, test, vi } from 'vitest'

import GlassModal from '@/components/GlassModal.vue'

vi.mock('@/stores/appInterface', () => ({ useAppInterfaceStore: () => ({}) }))
vi.mock('@/stores/widgetManager', () => ({ useWidgetManagerStore: () => ({}) }))

test('hiding a modal clears its saved position without reporting an outside click', async () => {
  const storageKey = 'test-modal-position'
  const wrapper = mount(GlassModal, { props: { isVisible: true, noCloseOnOutsideClick: true, storageKey } })
  try {
    localStorage.setItem(storageKey, JSON.stringify({ top: 1, left: 2 }))
    document.body.click()
    await wrapper.setProps({ isVisible: false })
    expect(localStorage.getItem(storageKey)).toBeNull()
    await wrapper.setProps({ isVisible: true })
    expect(wrapper.emitted('outside-click')).toBeUndefined()
  } finally {
    wrapper.unmount()
    localStorage.removeItem(storageKey)
  }
})

test('an outside click followed by the parent hiding the modal emits only once', async () => {
  const wrapper = mount(GlassModal, { props: { isVisible: true } })
  try {
    document.body.click()
    expect(wrapper.emitted('outside-click')).toHaveLength(1)
    await wrapper.setProps({ isVisible: false })
    expect(wrapper.emitted('outside-click')).toHaveLength(1)
  } finally {
    wrapper.unmount()
  }
})
