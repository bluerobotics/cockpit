import '@/libs/cosmos'

import { StorageSerializers, useStorage, useWindowSize } from '@vueuse/core'
import { saveAs } from 'file-saver'
import { defineStore } from 'pinia'
import { t } from 'ttag'
import { v4 as uuid4 } from 'uuid'
import { computed, onBeforeMount, onBeforeUnmount, Ref, ref, toRaw, watch } from 'vue'

import {
  blankViewsGroup,
  defaultCustomWidgetContainers,
  defaultMiniWidgetManagerVars,
  defaultWidgetManagerVars,
  miniWidgetsProfile,
  previewViewsGroup,
} from '@/assets/defaults'
import { useInteractionDialog } from '@/composables/interactionDialog'
import { useBlueOsStorage } from '@/composables/settingsSyncer'
import { openSnackbar } from '@/composables/snackbar'
import { copyDiyWidgetStorage, keepOnlyDiyWidgetStorage } from '@/libs/diy-widget-storage'
import { Words } from '@/libs/funny-name/funny-name'
import {
  availableCockpitActions,
  registerActionCallback,
  unregisterActionCallback,
} from '@/libs/joystick/protocols/cockpit-actions'
import { settingsManager } from '@/libs/settings-management'
import { isEqual, sequentialArray, snapToInterval } from '@/libs/utils'
import { isViewsGroupBlank } from '@/migration/default-profile-importer'
import { legacySavedProfilesKey, migrateLegacyViewsGroup } from '@/migration/profile-migrations'
import router, { flightRouteName } from '@/router'
import { useAppInterfaceStore } from '@/stores/appInterface'
import { useMainVehicleStore } from '@/stores/mainVehicle'
import type { Point2D, SizeRect2D } from '@/types/general'
import { fallbackVehicleId } from '@/types/settings-management'
import {
  type MiniWidget,
  type MiniWidgetContainer,
  type Profile,
  type View,
  type Widget,
  CustomWidgetElement,
  CustomWidgetElementContainer,
  DragState,
  fillMissingBarContainers,
  InternalWidgetSetupInfo,
  MiniWidgetManagerVars,
  selectViewsToShow,
  validateProfile,
  validateView,
  WidgetManagerVars,
  WidgetType,
} from '@/types/widgets'
const { showDialog } = useInteractionDialog()

const { height: windowHeight } = useWindowSize()

const viewsGroupKey = 'cockpit-views-group-v1'

/**
 * Edits made to the example layout before the first vehicle connected
 */
type PreviewViewsGroupDraft = {
  /**
   * The example layout as the user edited it
   */
  edits: Profile
  /**
   * The layout signature the edits started from, empty when an import or reset replaced it outright
   */
  startedFrom: string
}

// ponytail: only the structure counts as an edit by content, since widgets fill in their own settings on mount and
// when a stream appears, and fit their position to the window, which no comparison can tell apart from the user's.
// Moving, resizing or maximizing a widget is recorded as an edit where the user commits it instead, and a
// settings-only change to the example is not offered; recording changes made from the widget menus would lift that.
const previewLayoutSignature = (profile: Profile): string =>
  JSON.stringify(
    profile.views.map((view) => [
      view.hash,
      view.name,
      view.visible,
      view.showBottomBarOnBoot,
      view.widgets.map((widget) => [widget.hash, widget.component, widget.name]),
      view.miniWidgetContainers.map((container) => container.widgets.map((miniWidget) => miniWidget.hash)),
    ])
  )

export const useWidgetManagerStore = defineStore('widget-manager', () => {
  const interfaceStore = useAppInterfaceStore()
  const editingMode = ref(false)
  const snapToGrid = ref(true)
  const gridInterval = ref(0.01)
  const currentMiniWidgetsProfile = useBlueOsStorage('cockpit-mini-widgets-profile-v4', miniWidgetsProfile)
  const storedViewsGroup = useBlueOsStorage<Profile>(viewsGroupKey, migrateLegacyViewsGroup() ?? blankViewsGroup)
  // Until a vehicle first connects, a blank stored layout shows an example one instead. Edits to it are kept on this
  // computer only, so nothing done before connecting reaches a vehicle unless the user asks for it. The draft key only
  // exists while it holds such edits, and keeps the layout it started from so "edited" is decided by the layout.
  const previewViewsGroupExample = ref<Profile>(structuredClone(previewViewsGroup))
  const previewViewsGroupDraft = useStorage<PreviewViewsGroupDraft | null>(
    'cockpit-views-group-preview-draft',
    null,
    undefined,
    { serializer: StorageSerializers.object }
  )
  const isPreviewViewsGroupDraftEdited = (): boolean =>
    previewViewsGroupDraft.value !== null &&
    previewLayoutSignature(previewViewsGroupDraft.value.edits) !== previewViewsGroupDraft.value.startedFrom
  const hasConnectedToAVehicle = useStorage(
    'cockpit-has-connected-to-a-vehicle',
    settingsManager.currentVehicleId !== fallbackVehicleId
  )
  const isShowingPreviewViewsGroup = computed(
    () => !hasConnectedToAVehicle.value && isViewsGroupBlank(storedViewsGroup.value)
  )
  const viewsGroup = computed<Profile>({
    get: () =>
      isShowingPreviewViewsGroup.value
        ? previewViewsGroupDraft.value?.edits ?? previewViewsGroupExample.value
        : storedViewsGroup.value,
    set: (newValue) => {
      if (isShowingPreviewViewsGroup.value) previewViewsGroupDraft.value = { edits: newValue, startedFrom: '' }
      else storedViewsGroup.value = newValue
    },
  })
  const currentViewIndex = useBlueOsStorage<number>('cockpit-current-view-index-v1', 0)
  const unmountHiddenViews = useStorage('cockpit-unmount-hidden-views', false)

  // Self-heal: if we booted with a blank ViewsGroup but legacy data is reachable now (e.g. from raw localStorage or
  // from a late settings-manager import), migrate it in place so the user doesn't have to lose their profile.
  if (isViewsGroupBlank(storedViewsGroup.value)) {
    const migrated = migrateLegacyViewsGroup()
    if (migrated) storedViewsGroup.value = migrated
  }

  // Re-run migration when the vehicle sync pulls the legacy key into local storage, as long as we haven't already
  // received a real (non-blank) ViewsGroup from the user / vehicle.
  settingsManager.registerListener(legacySavedProfilesKey, () => {
    if (!isViewsGroupBlank(storedViewsGroup.value)) return
    const vehicleType = useMainVehicleStore().vehicleType
    const migrated = migrateLegacyViewsGroup(vehicleType)
    if (migrated) storedViewsGroup.value = migrated
  })

  const diyWidgetHashes = (group: Profile | undefined): string[] =>
    (Array.isArray(group?.views) ? group.views : [])
      .flatMap((view) => (Array.isArray(view?.widgets) ? view.widgets : []))
      .flatMap((widget) => (widget?.component === WidgetType.DoItYourself ? [widget.hash] : []))

  // Copies of a layout for other vehicles and users share widget hashes, so a widget's localStorage items go only once
  // no layout on this computer holds the widget, whichever way it left the current one.
  const pruneDiyWidgetStorage = (): void => {
    const storedLayouts = Object.values(settingsManager.getLocalSettings())
      .flatMap((vehicles) => Object.values(vehicles ?? {}))
      .map((settings) => settings?.[viewsGroupKey]?.value as Profile | undefined)
    const draftLayout = previewViewsGroupDraft.value?.edits
    keepOnlyDiyWidgetStorage(new Set([viewsGroup.value, draftLayout, ...storedLayouts].flatMap(diyWidgetHashes)))
  }
  pruneDiyWidgetStorage()
  settingsManager.registerListener(viewsGroupKey, pruneDiyWidgetStorage)

  // Both bars are rendered with three containers, but a profile migrated or imported from an older version can
  // carry fewer, and the stored value can still be replaced after boot by a vehicle sync or by the migration above.
  const fillBarContainers = (): void => {
    const topContainers = currentMiniWidgetsProfile.value.containers ?? []
    currentMiniWidgetsProfile.value.containers = fillMissingBarContainers(topContainers, 'Top')
    viewsGroup.value.views?.forEach((view) => {
      view.miniWidgetContainers = fillMissingBarContainers(view.miniWidgetContainers ?? [], 'Bottom')
    })
  }
  watch([currentMiniWidgetsProfile, viewsGroup], fillBarContainers, { immediate: true })

  const desiredTopBarHeightPixels = ref(48)
  const desiredBottomBarHeightPixels = ref(48)
  const visibleAreaMinClearancePixels = ref(20)
  const _widgetManagerVars: Ref<Record<string, WidgetManagerVars>> = ref({})
  const _miniWidgetManagerVars: Ref<Record<string, MiniWidgetManagerVars>> = ref({})
  const isElementsPropsDrawerVisible = ref(false)
  const elementToShowOnDrawer = ref<CustomWidgetElement>()
  const widgetToEdit = ref<Widget>()
  const miniWidgetLastValues = useBlueOsStorage<Record<string, any>>('cockpit-mini-widget-last-values', {})
  const floatingWidgetContainers = ref<MiniWidgetContainer[]>([])
  const currentContextMenu = ref<any | null>(null)
  const widgetDragState = ref<DragState>({ widget: null, position: null })

  const currentProfile = computed<Profile>({
    get() {
      return viewsGroup.value
    },
    set(newValue) {
      viewsGroup.value = newValue
    },
  })

  const editWidgetByHash = (hash: string): Widget | undefined => {
    widgetToEdit.value = currentProfile.value.views
      .flatMap((view) => view.widgets)
      .find((widget) => widget.hash === hash)
    return widgetToEdit.value
  }

  const getElementByHash = (hash: string): CustomWidgetElement | undefined => {
    let customWidgetElement = currentProfile.value.views
      .flatMap((view) => view.widgets)
      .filter((widget) => widget.component === WidgetType.CollapsibleContainer)
      .flatMap((widget) => widget.options.elementContainers)
      .flatMap((container) => container.elements)
      .find((element) => element.hash === hash)

    if (customWidgetElement) {
      return customWidgetElement
    }

    customWidgetElement = currentProfile.value.views
      .flatMap((view) => view.miniWidgetContainers || [])
      .flatMap((container) => container.widgets)
      .find((miniWidget) => miniWidget.hash === hash)

    if (customWidgetElement) {
      return customWidgetElement
    }

    customWidgetElement = currentProfile.value.views
      .flatMap((view) => view.widgets)
      .filter((widget) => widget.component === WidgetType.MiniWidgetsBar)
      .flatMap((widget) => widget.options?.miniWidgetsContainer?.widgets ?? [])
      .find((miniWidget) => miniWidget.hash === hash)

    if (customWidgetElement) {
      return customWidgetElement
    }

    customWidgetElement = currentMiniWidgetsProfile.value.containers
      .flatMap((container) => container.widgets)
      .find((widget) => widget.hash === hash)

    return customWidgetElement
  }

  const showElementPropsDrawer = (customWidgetElementHash: string): void => {
    const customWidgetElement = getElementByHash(customWidgetElementHash)
    if (!customWidgetElement) {
      openSnackbar({ variant: 'error', message: t`Could not find element with the given hash.`, duration: 3000 })
      return
    }
    elementToShowOnDrawer.value = customWidgetElement
    isElementsPropsDrawerVisible.value = true
  }

  const removeElementFromCustomWidget = (elementHash: string): void => {
    const customWidgetElement = getElementByHash(elementHash)
    if (!customWidgetElement) {
      throw new Error('Could not find element with the given hash.')
    }

    const customWidget = currentProfile.value.views
      .flatMap((view) => view.widgets)
      .filter((widget) => widget.component === WidgetType.CollapsibleContainer)
      .find((widget) =>
        widget.options.elementContainers.some((container: CustomWidgetElementContainer) =>
          container.elements.includes(customWidgetElement)
        )
      )

    if (!customWidget) {
      throw new Error('Could not find the custom widget containing the element.')
    }

    const customWidgetContainer = customWidget.options.elementContainers.find(
      (container: CustomWidgetElementContainer) => container.elements.includes(customWidgetElement)
    )
    if (!customWidgetContainer) {
      throw new Error('Could not find the container containing the element.')
    }

    customWidgetContainer.elements = customWidgetContainer.elements.filter(
      (element: CustomWidgetElement) => element.hash !== elementHash
    )
  }

  const loadWidgetFromFile = (widgetHash: string, loadedWidget: Widget): void => {
    const currentViewWidgets = currentProfile.value.views[currentViewIndex.value].widgets
    const widgetIndex = currentViewWidgets.findIndex((widget) => widget.hash === widgetHash)

    if (widgetIndex === -1) {
      openSnackbar({ variant: 'error', message: t`Widget not found with the given hash.`, duration: 3000 })
      return
    }

    const currentPosition = currentViewWidgets[widgetIndex].position

    reassignHashesToWidget(loadedWidget)

    loadedWidget.position = currentPosition
    currentViewWidgets[widgetIndex] = loadedWidget

    openSnackbar({ variant: 'success', message: t`Widget loaded successfully with new hash.`, duration: 3000 })
  }

  const reassignHashesToWidget = (widget: Widget): void => {
    const oldToNewHashMap = new Map<string, string>()

    const oldWidgetHash = widget.hash
    widget.hash = uuid4()
    oldToNewHashMap.set(oldWidgetHash, widget.hash)

    for (const container of widget.options.elementContainers) {
      for (const element of container.elements) {
        reassignHashesToElement(element, oldToNewHashMap)
      }
    }
  }

  const reassignHashesToElement = (element: CustomWidgetElement, hashMap: Map<string, string>): void => {
    const oldHash = element.hash
    element.hash = uuid4()
    hashMap.set(oldHash, element.hash)

    if (element.options && element.options.dataLakeVariable) {
      const dataLakeVariable = element.options.dataLakeVariable
      dataLakeVariable.id = `${dataLakeVariable.id}_new`
      dataLakeVariable.name = `${dataLakeVariable.name}_new`
    }
  }

  /**
   * Updates the options of a custom widget element by its hash.
   * @param {string} elementHash - The unique identifier of the element.
   * @param {Record<string, any>} newOptions - The new options to merge with the existing ones.
   */
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const updateElementOptions = (elementHash: string, newOptions: Record<string, any>): void => {
    const element = getElementByHash(elementHash)
    if (element) {
      element.options = {
        ...element.options,
        ...newOptions,
      }
    }
  }

  const allowMovingAndResizing = (widgetHash: string, forcedState: boolean): void => {
    currentProfile.value.views.forEach((view) => {
      view.widgets.forEach((widget) => {
        if (widget.hash === widgetHash) {
          widgetManagerVars(widgetHash).allowMoving = forcedState
        }
      })
    })
  }

  const widgetManagerVars = (widgetHash: string): WidgetManagerVars => {
    if (!_widgetManagerVars.value[widgetHash]) {
      _widgetManagerVars.value[widgetHash] = { ...defaultWidgetManagerVars }
    }
    return _widgetManagerVars.value[widgetHash]
  }

  const miniWidgetManagerVars = (miniWidgetHash: string): MiniWidgetManagerVars => {
    if (!isRealMiniWidget(miniWidgetHash)) {
      return { ...defaultMiniWidgetManagerVars }
    }
    if (!_miniWidgetManagerVars.value[miniWidgetHash]) {
      _miniWidgetManagerVars.value[miniWidgetHash] = { ...defaultMiniWidgetManagerVars }
    }
    return _miniWidgetManagerVars.value[miniWidgetHash]
  }

  const currentTopBarHeightPixels = computed(() => {
    return desiredTopBarHeightPixels.value
  })

  const currentBottomBarHeightPixels = computed(() => {
    return currentView.value.showBottomBarOnBoot ? desiredBottomBarHeightPixels.value : 0
  })

  // Positioning to overlays that need to hug the visible edge of top or bottom bar.
  const currentTopBarHeightPixelsScaled = computed(() => {
    return currentTopBarHeightPixels.value * interfaceStore.renderedBarScale
  })

  const currentBottomBarHeightPixelsScaled = computed(() => {
    return currentBottomBarHeightPixels.value * interfaceStore.renderedBarScale
  })

  const currentView = computed<View>({
    get() {
      const idx = Math.min(currentViewIndex.value, currentProfile.value.views.length - 1)
      return currentProfile.value.views[Math.max(idx, 0)]
    },
    set(newValue) {
      const idx = Math.min(currentViewIndex.value, currentProfile.value.views.length - 1)
      currentProfile.value.views[Math.max(idx, 0)] = newValue
    },
  })

  const viewsToShow = computed((): View[] => {
    return selectViewsToShow(currentProfile.value.views, currentViewIndex.value, unmountHiddenViews.value)
  })

  /**
   * Turn unloading of off-screen views on or off.
   * @param { unknown } value - Switch value; coerced to boolean.
   */
  const setUnmountHiddenViews = (value: unknown): void => {
    const enabled = Boolean(value)
    logUserAction(`${enabled ? 'Enabled' : 'Disabled'} unloading of hidden views`)
    unmountHiddenViews.value = enabled
  }

  const miniWidgetContainersInCurrentView = computed(() => {
    const fixedBarContainers = currentMiniWidgetsProfile.value.containers
    const viewBarContainers = currentView.value.miniWidgetContainers
    floatingWidgetContainers.value = currentView.value.widgets
      .filter((w) => w.component === WidgetType.MiniWidgetsBar)
      .filter((w) => w.options && w.options.miniWidgetsContainer)
      .map((w) => w.options.miniWidgetsContainer)
    return [...fixedBarContainers, ...viewBarContainers, ...floatingWidgetContainers.value]
  })

  /**
   * Get view where given widget is at
   * @returns { View }
   * @param { Widget } widget - Widget
   */
  function viewFromWidget(widget: Widget): View {
    for (const view of currentProfile.value.views) {
      for (const itWidget of view.widgets) {
        if (itWidget === widget) {
          return view
        }
      }
    }
    throw new Error(`No view found for widget with hash ${widget.hash}`)
  }

  /**
   * Gets whether or not the widget is on the active view
   * @returns { boolean }
   * @param { Widget } widget - Widget
   */
  const isWidgetOnActiveView = (widget: Widget): boolean => {
    return document.visibilityState === 'visible' && viewFromWidget(widget).hash === currentView.value.hash
  }

  /**
   * Gets whether the user can see this widget
   * @returns { boolean }
   * @param { Widget } widget - Widget
   */
  const isWidgetVisible = (widget: Widget): boolean => {
    return isWidgetOnActiveView(widget) && router.currentRoute.value.matched[0]?.name === flightRouteName
  }

  /**
   * Gets whether or not the widget is on the active view
   * @returns { { top: number, bottom: number } } The top and bottom clearances, in pixels, a widget should add on it's content to ensure they are not under the top/bottom bar.
   * Positive clearances mean the widget is already under the bar, while negative clearances mean the widget is that amount away from the bar.
   * @param { Widget } widget - Widget
   */
  // eslint-disable-next-line jsdoc/require-jsdoc
  const widgetClearanceForVisibleArea = (widget: Widget): { top: number; bottom: number } => {
    const clearances = { top: 0, bottom: 0 }

    const widgetTopEdgePixels = windowHeight.value * widget.position.y
    const topBarStartPixels = currentTopBarHeightPixelsScaled.value
    clearances.top = widgetTopEdgePixels - topBarStartPixels

    const widgetBottomEdgePixels = windowHeight.value * (widget.position.y + widget.size.height)
    const bottomBarStartPixels = windowHeight.value - currentBottomBarHeightPixelsScaled.value
    clearances.bottom = bottomBarStartPixels - widgetBottomEdgePixels

    return clearances
  }

  /**
   * Reset the ViewsGroup to a blank default state
   */
  function resetViewsGroup(): void {
    viewsGroup.value = {
      ...structuredClone(blankViewsGroup),
      hash: uuid4(),
      views: blankViewsGroup.views.map((v) => ({ ...structuredClone(v), hash: uuid4() })),
    }
    currentViewIndex.value = 0
  }

  const exportViewsGroup = (profile: Profile): void => {
    const blob = new Blob([JSON.stringify(profile)], { type: 'text/plain;charset=utf-8' })
    saveAs(blob, `cockpit-views-group.json`)
  }

  const importViewsGroup = (e: Event): void => {
    const reader = new FileReader()
    reader.onload = (event: Event) => {
      // @ts-ignore: We know the event type and need refactor of the event typing
      const contents = event.target.result
      const maybeProfile = JSON.parse(contents)
      try {
        validateProfile(maybeProfile)
      } catch (error) {
        showDialog({ variant: 'error', message: t`Invalid ViewsGroup file. ${error}` })
        return
      }
      maybeProfile.hash = uuid4()
      viewsGroup.value = maybeProfile
    }
    // @ts-ignore: We know the event type and need refactor of the event typing
    reader.readAsText(e.target.files[0])
  }

  /**
   * Adds new view to the store, with a randomly generated hash with UUID4 pattern
   */
  function addView(): void {
    const animal = Words.animalsOcean.random()
    currentProfile.value.views.unshift({
      hash: uuid4(),
      name: t`${animal} view`,
      widgets: [],
      miniWidgetContainers: [
        { name: 'Bottom-left container', widgets: [] },
        { name: 'Bottom-center container', widgets: [] },
        { name: 'Bottom-right container', widgets: [] },
      ],
      showBottomBarOnBoot: true,
      visible: true,
    })
    currentViewIndex.value = 0
  }

  /**
   * Deletes a view from the store
   * @param { View } view - View
   */
  function deleteView(view: View): void {
    if (currentProfile.value.views.length === 1) {
      showDialog({
        variant: 'error',
        message: t`Cannot remove last view. Please create another before deleting this one.`,
        timer: 4000,
      })
      return
    }

    const hashCurrentView = currentView.value.hash
    const index = currentProfile.value.views.indexOf(view)
    currentProfile.value.views.splice(index, 1)
    const newIndexCurrentView = currentProfile.value.views.findIndex((v) => v.hash === hashCurrentView)
    if (newIndexCurrentView === -1 || index === currentViewIndex.value) {
      currentViewIndex.value = 0
      return
    }
    currentViewIndex.value = newIndexCurrentView
  }

  /**
   * Rename a view
   * @param { View } view - View
   * @param { string } name - New name of the view
   */
  function renameView(view: View, name: string): void {
    const index = currentProfile.value.views.indexOf(view)
    if (name.length === 0) {
      showDialog({ variant: 'error', message: t`View name cannot be blank.`, timer: 2000 })
      return
    }
    currentProfile.value.views[index].name = name
  }

  /**
   * Select a view to be used
   * @param { View } view - View
   */
  const selectView = (view: View): void => {
    if (!view.visible) {
      showDialog({ variant: 'error', message: t`Cannot select a view that is not visible.`, timer: 5000 })
      return
    }
    const index = currentProfile.value.views.indexOf(view)
    currentViewIndex.value = index
  }

  const duplicateView = (view: View): void => {
    const clonedView = {
      ...structuredClone<View>(toRaw(view)),
      hash: uuid4(),
      name: view.name.concat('+'),
    }
    currentProfile.value.views.unshift(clonedView)
    currentViewIndex.value = 0
  }

  const exportView = (view: View): void => {
    const blob = new Blob([JSON.stringify(view)], { type: 'text/plain;charset=utf-8' })
    saveAs(blob, `cockpit-widget-view.json`)
  }

  const importView = (e: Event): void => {
    const reader = new FileReader()
    reader.onload = (event: Event) => {
      // @ts-ignore: We know the event type and need refactor of the event typing
      const contents = event.target.result
      const maybeView = JSON.parse(contents)
      try {
        validateView(maybeView)
      } catch (error) {
        showDialog({ variant: 'error', message: t`Invalid view file. ${error}` })
        return
      }
      maybeView.hash = uuid4()
      maybeView.miniWidgetContainers = fillMissingBarContainers(maybeView.miniWidgetContainers ?? [], 'Bottom')
      currentProfile.value.views.unshift(maybeView)
    }
    // @ts-ignore: We know the event type and need refactor of the event typing
    reader.readAsText(e.target.files[0])
  }

  const uniqueWidgetName = (name: string, view: View): string => {
    const existingNames = view.widgets.map((widget) => widget.name)
    let newName = name
    for (let i = 1; existingNames.includes(newName); i++) newName = `${name} ${i}`
    return newName
  }

  /**
   * Add widget with given type to given view
   * @param { WidgetType } widget - Type of the widget
   * @param { View } view - View
   * @param { Point2D } dropPosition - Optional position where the widget was dropped by the user
   * @returns { Widget } The created widget
   */
  function addWidget(widget: InternalWidgetSetupInfo, view: View, dropPosition?: Point2D): Widget {
    const widgetHash = uuid4()

    // A widget dropped from the edit menu lands where the cursor released it, which is not a grid multiple. The grid
    // is drawn on screen while this happens, so the position is rounded here rather than only while dragging. Only the
    // cursor drop is rounded: an authored default is where its producer meant the widget to sit.
    const snapDropToGrid = (point: Point2D): Point2D =>
      snapToGrid.value
        ? { x: snapToInterval(point.x, gridInterval.value), y: snapToInterval(point.y, gridInterval.value) }
        : point

    const newWidget: Widget = {
      hash: widgetHash,
      name: widget.name,
      component: widget.component,
      position:
        dropPosition === undefined ? widget.defaultPosition ?? { x: 0.4, y: 0.32 } : snapDropToGrid(dropPosition),
      size: widget.defaultSize ?? { width: 0.2, height: 0.36 },
      options: widget.options,
      persistentInternalState: {},
    }

    if (widget.component === WidgetType.CollapsibleContainer) {
      newWidget.options = {
        elementContainers: structuredClone(defaultCustomWidgetContainers),
        columns: 1,
        leftColumnWidth: 50,
        backgroundOpacity: 0.2,
        backgroundColor: '#FFFFFF',
        backgroundBlur: 25,
      }
    }

    view.widgets.unshift(newWidget)
    const addedWidget = view.widgets[0]
    Object.assign(widgetManagerVars(newWidget.hash), {
      ...defaultWidgetManagerVars,
      ...{ allowMoving: true },
    })

    return addedWidget
  }

  /**
   * Delete widget
   * @param { Widget } widget - Widget
   */
  function deleteWidget(widget: Widget): void {
    const view = viewFromWidget(widget)
    const index = view.widgets.indexOf(widget)
    view.widgets.splice(index, 1)
    elementToShowOnDrawer.value = undefined
  }

  /**
   * Delete mini-widget
   * @param { MiniWidget } miniWidget - Mini-widget
   */
  function deleteMiniWidget(miniWidget: MiniWidget): void {
    const container: MiniWidgetContainer | undefined = miniWidgetContainersInCurrentView.value.find((cont) => {
      return cont.widgets.includes(miniWidget)
    })
    const customWidgetContainer = getElementByHash(miniWidget.hash)
    if (container) {
      const index = container.widgets.indexOf(miniWidget)
      container.widgets.splice(index, 1)
      if (elementToShowOnDrawer.value?.hash === miniWidget.hash) elementToShowOnDrawer.value = undefined
      return
    }
    if (customWidgetContainer) {
      removeElementFromCustomWidget(miniWidget.hash)
      return
    }

    showDialog({ variant: 'error', message: t`Mini-widget container not found.` })
  }

  const customWidgetContainers = computed<MiniWidgetContainer[]>(() =>
    currentProfile.value.views
      .flatMap((view) => view.widgets)
      .filter((widget) => widget.component === WidgetType.CollapsibleContainer)
      .flatMap((widget) => widget.options.elementContainers)
      .map((container) => ({
        name: '',
        widgets: container.elements as unknown as MiniWidget[],
      }))
  )

  /**
   * States whether the given mini-widget is a real mini-widget
   * Fake mini-widgets are those used as placeholders, in the edit-menu, for example
   * @param { string } miniWidgetHash - Hash of the mini-widget
   * @returns { boolean }
   */
  function isRealMiniWidget(miniWidgetHash: string): boolean {
    const allContainers = [
      ...currentProfile.value.views.flatMap((view) => view.miniWidgetContainers),
      ...currentMiniWidgetsProfile.value.containers,
      ...floatingWidgetContainers.value,
      ...customWidgetContainers.value,
    ]

    return allContainers.some((container) => container.widgets.some((widget) => widget.hash === miniWidgetHash))
  }

  const fullScreenPosition = { x: 0, y: 0 }
  const fullScreenSize = { width: 1, height: 1 }
  const defaultRestoredPosition: Point2D = { x: 0.15, y: 0.15 }
  const defaultRestoredSize: SizeRect2D = { width: 0.7, height: 0.7 }

  const toggleFullScreen = (widget: Widget): void => {
    logUserAction(`${isFullScreen(widget) ? 'Restored' : 'Maximized'} widget '${widget.name}'`)
    markPreviewViewsGroupEdited()
    if (!isFullScreen(widget)) {
      widgetManagerVars(widget.hash).lastNonMaximizedX = widget.position.x
      widgetManagerVars(widget.hash).lastNonMaximizedY = widget.position.y
      widgetManagerVars(widget.hash).lastNonMaximizedWidth = widget.size.width
      widgetManagerVars(widget.hash).lastNonMaximizedHeight = widget.size.height
      widget.position = fullScreenPosition
      widget.size = fullScreenSize
      return
    }

    if (widgetManagerVars(widget.hash).lastNonMaximizedX === 0) {
      widgetManagerVars(widget.hash).lastNonMaximizedX = defaultRestoredPosition.x
    }
    if (widgetManagerVars(widget.hash).lastNonMaximizedY === fullScreenPosition.y) {
      widgetManagerVars(widget.hash).lastNonMaximizedY = defaultRestoredPosition.y
    }
    if (widgetManagerVars(widget.hash).lastNonMaximizedWidth === fullScreenSize.width) {
      widgetManagerVars(widget.hash).lastNonMaximizedWidth = defaultRestoredSize.width
    }
    if (widgetManagerVars(widget.hash).lastNonMaximizedHeight === fullScreenSize.height) {
      widgetManagerVars(widget.hash).lastNonMaximizedHeight = defaultRestoredSize.height
    }
    widget.position = {
      x: widgetManagerVars(widget.hash).lastNonMaximizedX,
      y: widgetManagerVars(widget.hash).lastNonMaximizedY,
    }
    widget.size = {
      width: widgetManagerVars(widget.hash).lastNonMaximizedWidth,
      height: widgetManagerVars(widget.hash).lastNonMaximizedHeight,
    }
  }

  if (currentViewIndex.value >= currentProfile.value.views.length) {
    currentViewIndex.value = 0
  }

  const resetWidgetsEditingState = (forcedState?: boolean): void => {
    currentProfile.value.views.forEach((view) => {
      view.widgets.forEach((widget) => {
        widgetManagerVars(widget.hash).allowMoving = forcedState === undefined ? editingMode.value : forcedState
      })
    })
  }

  watch(editingMode, () => resetWidgetsEditingState())
  // Edit mode on the example works on a draft that survives a restart and is dropped again when nothing changed in it.
  watch(editingMode, (isEditing) => {
    if (!isShowingPreviewViewsGroup.value) return
    if (!isEditing) {
      if (!isPreviewViewsGroupDraftEdited()) previewViewsGroupDraft.value = null
      return
    }
    if (previewViewsGroupDraft.value !== null) return
    const example = structuredClone(toRaw(previewViewsGroupExample.value))
    previewViewsGroupDraft.value = { edits: example, startedFrom: previewLayoutSignature(example) }
  })

  /**
   * Stops showing the example layout, once the first vehicle connected and its own layout was loaded
   */
  const stopShowingPreviewViewsGroup = (): void => {
    hasConnectedToAVehicle.value = true
  }

  /**
   * Whether the user changed the example layout before connecting and has not yet chosen what to do with it. An
   * unchanged draft is dropped here, since it holds nothing to offer.
   * @returns {boolean} True while there are edits waiting for the user's choice
   */
  const hasPendingPreviewViewsGroupEdits = (): boolean => {
    if (isPreviewViewsGroupDraftEdited()) return true
    previewViewsGroupDraft.value = null
    return false
  }

  /**
   * Records that the user moved, resized or maximized a widget of the example layout, which widgets also do on their
   * own when they fit the window, so the layout's content cannot tell the two apart
   */
  const markPreviewViewsGroupEdited = (): void => {
    if (isShowingPreviewViewsGroup.value && previewViewsGroupDraft.value !== null) {
      previewViewsGroupDraft.value.startedFrom = ''
    }
  }

  /**
   * Replaces the current layout with the edits made to the example layout, and forgets them
   */
  const applyPreviewViewsGroupEdits = (): void => {
    const draft = previewViewsGroupDraft.value
    if (draft === null) return
    storedViewsGroup.value = { ...structuredClone(toRaw(draft.edits)), hash: uuid4() }
    previewViewsGroupDraft.value = null
  }

  /**
   * Forgets the edits made to the example layout without using them
   */
  const discardPreviewViewsGroupEdits = (): void => {
    previewViewsGroupDraft.value = null
  }

  // Centralized logging for opening/closing of widget and mini-widget configuration menus. Their open state is
  // owned here (configMenuOpen on the manager vars), so the log lives here instead of in each individual widget.
  // The computeds only read configMenuOpen, so they don't recompute on unrelated manager-var changes (e.g. dragging).
  const widgetNameByHash = (hash: string): string =>
    currentProfile.value.views.flatMap((view) => view.widgets).find((widget) => widget.hash === hash)?.name ?? hash

  const widgetsWithOpenConfigMenu = computed(() =>
    Object.entries(_widgetManagerVars.value)
      .filter(([, vars]) => vars.configMenuOpen)
      .map(([hash]) => hash)
  )
  const silentWidgetConfigCloses = new Set<string>()
  const silentMiniWidgetConfigCloses = new Set<string>()

  const miniWidgetHashesHostedByWidget = (widget: Widget): string[] => {
    const hashes: string[] = []
    for (const miniWidget of widget.options?.miniWidgetsContainer?.widgets ?? []) {
      hashes.push(miniWidget.hash)
    }
    for (const container of widget.options?.elementContainers ?? []) {
      for (const element of container.elements ?? []) {
        hashes.push(element.hash)
      }
    }
    return hashes
  }

  watch(widgetsWithOpenConfigMenu, (newHashes, oldHashes) => {
    newHashes
      .filter((hash) => !oldHashes.includes(hash))
      .forEach((hash) => logUserAction(`Opened configuration of widget '${widgetNameByHash(hash)}'`))
    oldHashes
      .filter((hash) => !newHashes.includes(hash))
      .forEach((hash) => {
        if (silentWidgetConfigCloses.delete(hash)) return
        logUserAction(`Closed configuration of widget '${widgetNameByHash(hash)}'`)
      })
  })

  /**
   * Close open widget and in-widget mini-widget options dialogs on the mounted views without logging them as
   * operator actions. View-level bar containers stay open: those bars are still on screen in Plan.
   */
  const closeOpenWidgetConfigMenus = (): void => {
    viewsToShow.value.forEach((view) => {
      view.widgets.forEach((widget) => {
        const vars = _widgetManagerVars.value[widget.hash]
        if (vars?.configMenuOpen) {
          silentWidgetConfigCloses.add(widget.hash)
          vars.configMenuOpen = false
        }
        miniWidgetHashesHostedByWidget(widget).forEach((hash) => {
          const miniVars = _miniWidgetManagerVars.value[hash]
          if (!miniVars?.configMenuOpen) return
          silentMiniWidgetConfigCloses.add(hash)
          miniVars.configMenuOpen = false
        })
      })
    })
  }

  const miniWidgetsWithOpenConfigMenu = computed(() =>
    Object.entries(_miniWidgetManagerVars.value)
      .filter(([, vars]) => vars.configMenuOpen)
      .map(([hash]) => hash)
  )
  watch(miniWidgetsWithOpenConfigMenu, (newHashes, oldHashes) => {
    newHashes
      .filter((hash) => !oldHashes.includes(hash))
      .forEach((hash) =>
        logUserAction(`Opened configuration of mini-widget '${getElementByHash(hash)?.component ?? hash}'`)
      )
    oldHashes
      .filter((hash) => !newHashes.includes(hash))
      .forEach((hash) => {
        if (silentMiniWidgetConfigCloses.delete(hash)) return
        logUserAction(`Closed configuration of mini-widget '${getElementByHash(hash)?.component ?? hash}'`)
      })
  })

  // Closes the side config panel on view change and edit mode exit
  watch([editingMode, currentViewIndex], ([isInEditMode, newViewIdx], [, oldViewIdx]) => {
    if (!isInEditMode || newViewIdx !== oldViewIdx) {
      elementToShowOnDrawer.value = undefined
    }
  })

  const isFullScreen = (widget: Widget): boolean => {
    return isEqual(widget.position, fullScreenPosition) && isEqual(widget.size, fullScreenSize)
  }

  const selectNextView = (direction: 'forward' | 'backward' = 'forward'): void => {
    const currentViews = currentProfile.value.views
    const indexesOfVisibleViews = sequentialArray(currentViews.length).filter((i) => currentViews[i].visible)

    const numberOfVisibleViews = indexesOfVisibleViews.length
    if (numberOfVisibleViews === 1) {
      openSnackbar({
        variant: 'error',
        message: t`No visible views other the current one.`,
        duration: 2500,
      })
      return
    }

    const increment = direction === 'forward' ? 1 : -1
    let indexOfNewIndex = indexesOfVisibleViews.indexOf(currentViewIndex.value) + increment

    // Rotate indexes if out of bounds
    if (increment === 1 && indexOfNewIndex >= numberOfVisibleViews) {
      indexOfNewIndex = 0
    }
    if (increment === -1 && indexOfNewIndex < 0) {
      indexOfNewIndex = numberOfVisibleViews - 1
    }

    const realIndex = indexesOfVisibleViews[indexOfNewIndex]
    selectView(currentProfile.value.views[realIndex])
  }

  const selectPreviousView = (): void => selectNextView('backward')

  const selectNextViewCallbackId = registerActionCallback(availableCockpitActions.go_to_next_view, selectNextView)
  onBeforeUnmount(() => unregisterActionCallback(selectNextViewCallbackId))

  const selectPrevViewCBId = registerActionCallback(availableCockpitActions.go_to_previous_view, selectPreviousView)
  onBeforeUnmount(() => unregisterActionCallback(selectPrevViewCBId))

  // Profile migrations
  // TODO: remove on first stable release
  onBeforeMount(() => {
    const alreadyUsedViewHashes: string[] = []
    const alreadyUsedWidgetHashes: string[] = []
    const alreadyUsedMiniWidgetHashes: string[] = []

    currentProfile.value.views.forEach((v) => {
      v.showBottomBarOnBoot = v.showBottomBarOnBoot ?? true
      v.visible = v.visible ?? true

      if (alreadyUsedViewHashes.includes(v.hash)) {
        v.hash = uuid4()
      }
      alreadyUsedViewHashes.push(v.hash)

      v.widgets.forEach((w) => {
        if (alreadyUsedWidgetHashes.includes(w.hash)) {
          w.hash = uuid4()
        }
        alreadyUsedWidgetHashes.push(w.hash)
      })

      v.miniWidgetContainers.forEach((c) => {
        c.widgets.forEach((w) => {
          if (alreadyUsedMiniWidgetHashes.includes(w.hash)) {
            w.hash = uuid4()
          }
          alreadyUsedMiniWidgetHashes.push(w.hash)
        })
      })
    })

    currentMiniWidgetsProfile.value.containers.forEach((c) => {
      c.widgets.forEach((w) => {
        if (alreadyUsedMiniWidgetHashes.includes(w.hash)) {
          w.hash = uuid4()
        }
        alreadyUsedMiniWidgetHashes.push(w.hash)
      })
    })
  })

  const setMiniWidgetLastValue = (miniWidgetHash: string, lastValue: any): void => {
    miniWidgetLastValues.value[miniWidgetHash] = structuredClone(lastValue)
  }

  const getMiniWidgetLastValue = (miniWidgetHash: string): any => {
    const lastValue = miniWidgetLastValues.value[miniWidgetHash]
    return lastValue === undefined ? undefined : structuredClone(lastValue)
  }

  const copyWidgetToView = (widget: Widget, viewName: string): void => {
    const targetView = currentProfile.value.views.find((view) => view.name === viewName)
    if (!targetView) {
      throw new Error(`View with name "${viewName}" not found.`)
    }
    const newWidget = JSON.parse(JSON.stringify(widget))
    newWidget.hash = uuid4()
    copyDiyWidgetStorage(widget.hash, newWidget.hash)
    targetView.widgets.unshift(newWidget)
  }

  return {
    uniqueWidgetName,
    editingMode,
    snapToGrid,
    gridInterval,
    currentProfile,
    currentView,
    viewsToShow,
    unmountHiddenViews,
    setUnmountHiddenViews,
    miniWidgetContainersInCurrentView,
    currentMiniWidgetsProfile,
    viewsGroup,
    isShowingPreviewViewsGroup,
    stopShowingPreviewViewsGroup,
    hasPendingPreviewViewsGroupEdits,
    markPreviewViewsGroupEdited,
    applyPreviewViewsGroupEdits,
    discardPreviewViewsGroupEdits,
    allowMovingAndResizing,
    closeOpenWidgetConfigMenus,
    resetViewsGroup,
    exportViewsGroup,
    importViewsGroup,
    addView,
    deleteView,
    renameView,
    selectView,
    duplicateView,
    exportView,
    importView,
    addWidget,
    deleteWidget,
    deleteMiniWidget,
    toggleFullScreen,
    isFullScreen,
    isWidgetOnActiveView,
    isWidgetVisible,
    widgetClearanceForVisibleArea,
    isRealMiniWidget,
    widgetManagerVars,
    miniWidgetManagerVars,
    desiredTopBarHeightPixels,
    desiredBottomBarHeightPixels,
    visibleAreaMinClearancePixels,
    currentTopBarHeightPixels,
    currentBottomBarHeightPixels,
    currentTopBarHeightPixelsScaled,
    currentBottomBarHeightPixelsScaled,
    showElementPropsDrawer,
    isElementsPropsDrawerVisible,
    elementToShowOnDrawer,
    updateElementOptions,
    removeElementFromCustomWidget,
    loadWidgetFromFile,
    widgetDragState,
    widgetToEdit,
    editWidgetByHash,
    setMiniWidgetLastValue,
    getMiniWidgetLastValue,
    copyWidgetToView,
    currentContextMenu,
  }
})
