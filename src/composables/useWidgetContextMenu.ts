import { t } from 'ttag'
import { type Ref, onBeforeUnmount, watch } from 'vue'

import { useInteractionDialog } from '@/composables/interactionDialog'
import { openSnackbar } from '@/composables/snackbar'
import { useWidgetManagerStore } from '@/stores/widgetManager'
import type { ContextMenuItem } from '@/types/user-interface'
import type { Widget } from '@/types/widgets'

/**
 * Lets a widget contribute items to the context menu the WidgetHugger shows on right-click. The getter is
 * reactive, so labels and actions that depend on widget state stay in sync, and the registration is cleared
 * when the widget unmounts.
 * @param {string} widgetHash - Hash of the owning widget, used to key its entry in the widget-manager vars.
 * @param {() => ContextMenuItem[]} items - Reactive getter returning the current menu items.
 * @returns {void}
 */
export const useWidgetContextMenu = (widgetHash: string, items: () => ContextMenuItem[]): void => {
  const widgetStore = useWidgetManagerStore()

  watch(items, (currentItems) => (widgetStore.widgetManagerVars(widgetHash).contextMenuItems = currentItems), {
    immediate: true,
    deep: true,
  })

  onBeforeUnmount(() => {
    widgetStore.widgetManagerVars(widgetHash).contextMenuItems = []
  })
}

/**
 * Offers the same confirmed deletion in the shared widget menu and in widgets with their own menu.
 * @param {Ref<Widget>} widget - The widget whose menu was opened.
 * @returns {ContextMenuItem} The delete action for this widget.
 */
export const useWidgetDeleteMenuItem = (widget: Ref<Widget>): ContextMenuItem => {
  const store = useWidgetManagerStore()
  const { confirmAction } = useInteractionDialog()

  const deleteWidget = async (): Promise<void> => {
    const { hash, name } = widget.value
    const profileHash = store.currentProfile.hash
    const viewHash = store.currentProfile.views.find((view) => view.widgets.includes(widget.value))?.hash
    logUserAction(`Requested deletion of widget '${name}'`)
    if (!(await confirmAction(t`Delete widget`, t`Delete "${name}" from this view?`, t`Delete`))) {
      logUserAction(`Cancelled deleting widget '${name}'`)
      return
    }

    // A settings sync can replace the objects, and duplicated views can share widget hashes.
    const view = store.currentProfile.views.find((candidate) => candidate.hash === viewHash)
    const target = view?.widgets.find((candidate) => candidate.hash === hash)
    if (store.currentProfile.hash !== profileHash || !target) {
      openSnackbar({ message: t`The layout changed and the widget could not be deleted`, variant: 'warning' })
      return
    }

    store.deleteWidget(target)
    logUserAction(`Deleted widget '${name}'`)
  }

  return { item: t`Delete`, action: deleteWidget, icon: 'mdi-delete' }
}
