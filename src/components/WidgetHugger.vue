<template>
  <div
    ref="widgetOverlay"
    class="widgetOverlay"
    :class="{ allowMoving, draggingWidget, hoveringWidgetOrOverlay, highlighted }"
  />
  <div v-if="showingAlignmentGuides" class="absolute inset-x-0 pointer-events-none z-40" :style="guidesBandStyle">
    <div
      v-for="guide in activeAlignmentGuides.x"
      :key="`vertical-${guide}`"
      class="absolute top-0 h-full w-0.5 bg-[#3B7B62]"
      :style="{ left: `${100 * guide}%` }"
    />
    <div
      v-for="guide in activeAlignmentGuides.y"
      :key="`horizontal-${guide}`"
      class="absolute left-0 w-full h-0.5 bg-[#3B7B62]"
      :style="{ top: `${guideOffsetInBand(guide)}%` }"
    />
  </div>
  <div ref="outerWidgetRef" class="outerWidget" @pointermove="lastPointerType = $event.pointerType">
    <div
      v-if="widgetHasOwnContextMenu[widget.component as WidgetType]"
      class="innerWidget"
      :class="{ 'overflow-hidden': hideOverflow, 'content-locked': contentLocked }"
      :style="{ opacity: widget.options.opacity ?? 1 }"
    >
      <slot></slot>
    </div>
    <div
      v-else
      ref="innerWidgetRef"
      v-contextmenu="handleContextMenu"
      class="innerWidget"
      :class="{ 'overflow-hidden': hideOverflow, 'content-locked': contentLocked }"
      :style="{ opacity: widget.options.opacity ?? 1 }"
    >
      <slot></slot>
    </div>
    <v-btn
      v-if="showMaximizeButton"
      v-tooltip="fullScreenToggleLabel"
      :icon="isWidgetFullScreen ? 'mdi-fullscreen-exit' : 'mdi-fullscreen'"
      :aria-label="fullScreenToggleLabel"
      :style="interfaceStore.globalGlassMenuStyles"
      class="editing-buttons"
      size="32"
      variant="text"
      @pointerdown="handleMaximizePointerDown"
      @click="handleMaximizeClick"
    />
    <div class="resize-handle top-left" :class="{ hoveringWidgetOrOverlay, allowResizing }" />
    <div class="resize-handle top-right" :class="{ hoveringWidgetOrOverlay, allowResizing }" />
    <div class="resize-handle bottom-left" :class="{ hoveringWidgetOrOverlay, allowResizing }" />
    <div class="resize-handle bottom-right" :class="{ hoveringWidgetOrOverlay, allowResizing }" />
    <div class="resize-handle left" :class="{ hoveringWidgetOrOverlay, allowResizing }" />
    <div class="resize-handle right" :class="{ hoveringWidgetOrOverlay, allowResizing }" />
    <div class="resize-handle top" :class="{ hoveringWidgetOrOverlay, allowResizing }" />
    <div class="resize-handle bottom" :class="{ hoveringWidgetOrOverlay, allowResizing }" />
  </div>
  <ContextMenu
    ref="contextMenuRef"
    :visible="contextMenuVisible"
    :menu-items="contextMenuItems"
    min-width="200px"
    @close="contextMenuVisible = false"
  >
    <template #default>
      <div class="flex justify-between items-center pr-4 h-10 hover:bg-[#FFFFFF11] text-[14px]">
        <div class="w-full -ml-1">
          <v-slider
            v-model="opacitySlider"
            color="white"
            :min="minWidgetOpacity"
            max="1"
            step="0.01"
            class="scale-75 h-[32px] opacity-75"
          />
        </div>
        <v-icon icon="mdi-circle-opacity" size="16" class="text-[#FFFFFF88] rotate-180" />
      </div>
    </template>
  </ContextMenu>
</template>

<script setup lang="ts">
import { useElementHover, useElementSize, useMediaQuery, useWindowSize } from '@vueuse/core'
import { t } from 'ttag'
import { computed, nextTick, onBeforeUnmount, onMounted, ref, toRefs, watch } from 'vue'

import { useWidgetGeometry } from '@/composables/useWidgetGeometry'
import { cancelLongPress, longPressMoveTolerance } from '@/directives/contextMenu'
import { constrain, snapToInterval } from '@/libs/utils'
import {
  type AxisSpan,
  type MovedEdge,
  alignmentSnapDelta,
  alignmentSnapTolerancePixels,
  alignResizedSpan,
  matchedAlignmentLines,
  widgetAlignmentLines,
} from '@/libs/widget-alignment'
import { type FingerPair, pinchedWidget } from '@/libs/widget-pinch'
import { useAppInterfaceStore } from '@/stores/appInterface'
import { useWidgetManagerStore } from '@/stores/widgetManager'
import type { Point2D, SizeRect2D } from '@/types/general'
import {
  type Widget,
  isWidgetConfigurable,
  minWidgetOpacity,
  widgetHasOwnContextMenu,
  widgetKeepsInputInEditMode,
  WidgetType,
} from '@/types/widgets'

import ContextMenu from './ContextMenu.vue'

/**
 * Props for the WidgetHugger component
 */
export interface Props {
  /**
   * Widget reference
   */
  widget: Widget
  /**
   * To allow or not the widget to be moved
   */
  allowMoving?: boolean
  /**
   * To allow or not the widget to be resized
   */
  allowResizing?: boolean
  /**
   * To hide or not content that overflows the widget area
   */
  hideOverflow?: boolean
}

const props = withDefaults(defineProps<Props>(), {
  allowMoving: true,
  allowResizing: true,
  hideOverflow: false,
})

const widget = toRefs(props).widget
// Create refs for position and size that will be updated when widget changes
const position = ref(widget.value.position)
const size = ref(widget.value.size)

// Set up watchers to update position and size when widget changes
watch(
  [() => widget.value.position, () => widget.value.size],
  ([newPosition, newSize]) => {
    position.value = newPosition
    size.value = newSize
  },
  { immediate: true }
)

const allowMoving = toRefs(props).allowMoving
const allowResizing = toRefs(props).allowResizing
const outerWidgetRef = ref<HTMLElement | undefined>()
const innerWidgetRef = ref<HTMLElement | undefined>()
const widgetView = computed(() => outerWidgetRef.value?.parentElement)
const widgetResizeHandles = computed(() => outerWidgetRef.value?.getElementsByClassName('resize-handle'))
const contextMenuRef = ref()
const contextMenuVisible = ref(false)

const opacitySlider = computed({
  get() {
    return widget.value.options?.opacity ?? 1
  },
  set(newValue) {
    if (widget.value.options) {
      widget.value.options.opacity = newValue
    }
  },
})

const handleContextMenu = {
  open: (event: MouseEvent | TouchEvent) => {
    event.preventDefault()
    event.stopPropagation()
    logUserAction(`Opened context menu for widget '${widget.value.name}'`)
    contextMenuRef.value.openAt(event)
    contextMenuVisible.value = true
  },
  close: () => {
    contextMenuVisible.value = false
  },
}

const openWidgetConfig = (): void => {
  widgetStore.widgetManagerVars(widget.value.hash).configMenuOpen = true
}

const contextMenuItems = computed(() => {
  const registered = widgetStore.widgetManagerVars(widget.value.hash).contextMenuItems ?? []
  const optionsItem = isWidgetConfigurable[widget.value.component as WidgetType]
    ? [{ item: t`Options`, action: openWidgetConfig, icon: 'mdi-cog' }]
    : []
  return [...registered, ...optionsItem]
})

const { width: windowWidth, height: windowHeight } = useWindowSize()

const widgetOverlay = ref()
const hoveringOverlay = useElementHover(widgetOverlay)
const hoveringWidgetItself = useElementHover(outerWidgetRef)
const hoveringWidgetOrOverlay = computed(() => hoveringOverlay.value || hoveringWidgetItself.value)

// Put the widget into highlighted state when in edit-mode and hovering over it
watch([hoveringWidgetOrOverlay, allowMoving], () => {
  widgetStore.widgetManagerVars(widget.value.hash).highlighted = hoveringWidgetOrOverlay.value
})

const draggingWidget = ref(false)
const isResizing = ref(false)

const { syncPositionToWidget, syncSizeToWidget } = useWidgetGeometry(widget, position, size, draggingWidget, isResizing)

const resizeHandle = ref<EventTarget | null>(null)
const getViewSize = (): {
  /**
   * Width of the view
   */
  width: number
  /**
   * Height of the view
   */
  height: number
} => ({
  width: widgetView.value?.getBoundingClientRect().width || 1,
  height: widgetView.value?.getBoundingClientRect().height || 1,
})
const initialMousePos = ref<Point2D | undefined>(undefined)
const initialWidgetPos = ref({ ...props.widget.position })
const initialWidgetSize = ref({ ...props.widget.size })

/**
 * Normalized coordinates of a set of alignment lines, one entry per axis.
 */
type AxisAlignmentLines = {
  /**
   * Lines running vertically, at these horizontal coordinates
   */
  x: number[]
  /**
   * Lines running horizontally, at these vertical coordinates
   */
  y: number[]
}

const availableAlignmentLines = ref<AxisAlignmentLines>({ x: [], y: [] })
const activeAlignmentGuides = ref<AxisAlignmentLines>({ x: [], y: [] })

const barInsetsNormalized = computed(() => ({
  top: widgetStore.currentTopBarHeightPixels / windowHeight.value,
  bottom: widgetStore.currentBottomBarHeightPixels / windowHeight.value,
}))

// Taken once per gesture from what is on screen, since the other widgets cannot move while this one is being dragged.
const collectAlignmentLines = (): void => {
  availableAlignmentLines.value = { x: [], y: [] }
  // MiniMap grants itself allowMoving for the duration of a drag outside edit mode, and editor guides have no business
  // on the flight screen.
  if (!widgetStore.editingMode) return

  const viewRect = widgetView.value?.getBoundingClientRect()
  if (!viewRect || viewRect.width === 0 || viewRect.height === 0) return

  const x = [0.5]
  const y = [(barInsetsNormalized.value.top + 1 - barInsetsNormalized.value.bottom) / 2]

  for (const element of Array.from(widgetView.value?.getElementsByClassName('outerWidget') ?? [])) {
    if (element === outerWidgetRef.value) continue
    const rect = element.getBoundingClientRect()
    if (rect.width === 0 || rect.height === 0) continue
    const start = { x: (rect.left - viewRect.left) / viewRect.width, y: (rect.top - viewRect.top) / viewRect.height }
    const length = { x: rect.width / viewRect.width, y: rect.height / viewRect.height }
    x.push(...widgetAlignmentLines({ start: start.x, length: length.x }))
    y.push(...widgetAlignmentLines({ start: start.y, length: length.y }))
  }

  availableAlignmentLines.value = { x, y }
}

const updateAlignmentGuides = (): void => {
  activeAlignmentGuides.value = {
    x: matchedAlignmentLines(
      widgetAlignmentLines({ start: position.value.x, length: size.value.width }),
      availableAlignmentLines.value.x
    ),
    y: matchedAlignmentLines(
      widgetAlignmentLines({ start: position.value.y, length: size.value.height }),
      availableAlignmentLines.value.y
    ),
  }
}

const handleDragStart = (event: MouseEvent): void => {
  const storeAllowMoving = widgetStore.widgetManagerVars(widget.value.hash).allowMoving
  if ((!allowMoving.value && !storeAllowMoving) || isResizing.value || !outerWidgetRef.value) return
  draggingWidget.value = true
  initialMousePos.value = { x: event.clientX, y: event.clientY }
  initialWidgetPos.value = { x: position.value.x, y: position.value.y }
  collectAlignmentLines()
  outerWidgetRef.value.style.cursor = 'grabbing'
  document.documentElement.classList.add('widget-dragging')
  event.stopPropagation()
  event.preventDefault()
}

const handleResizeStart = (event: PointerEvent): void => {
  if (!allowResizing.value || draggingWidget.value || !outerWidgetRef.value) return
  if (event.pointerType === 'touch') {
    // Keep the middle available for moving even when a resize handle's touch target reaches it.
    const { left, top, width, height } = outerWidgetRef.value.getBoundingClientRect()
    const fromCenterX = event.clientX - left - width / 2
    const fromCenterY = event.clientY - top - height / 2
    if (Math.abs(fromCenterX) < width / 4 && Math.abs(fromCenterY) < height / 4) return
  }
  isResizing.value = true
  resizeHandle.value = event.target
  initialMousePos.value = { x: event.clientX, y: event.clientY }
  initialWidgetPos.value = { x: position.value.x, y: position.value.y }
  initialWidgetSize.value = { width: size.value.width, height: size.value.height }
  collectAlignmentLines()
  event.stopPropagation()
  event.preventDefault()
}

/**
 * Clamps a desired position to a valid range that keeps the widget within the viewport.
 * When the widget is taller than the visible area between bars, it cannot fit between them,
 * so the clamp switches to [0, 1 - size.height] to avoid snapping past the viewport (issue #2608).
 * @param {Point2D} desiredPos - The candidate position to clamp
 * @param {SizeRect2D} widgetSize - The widget's size used for bounds calculation
 * @returns {Point2D} The position clamped to the valid range
 */
const clampPositionToValidArea = (desiredPos: Point2D, widgetSize: SizeRect2D): Point2D => {
  const { top: topBarNormalized, bottom: bottomBarNormalized } = barInsetsNormalized.value
  const visibleAreaHeight = 1 - topBarNormalized - bottomBarNormalized

  // A widget exactly as tall as the area (resized or pinched up to the bars) still fits between them; the margin keeps
  // rounding from tipping it into the taller-than case, which would let it slide under a bar.
  const widgetTallerThanVisibleArea = widgetSize.height > visibleAreaHeight + 1e-6
  const minY = widgetTallerThanVisibleArea ? 0 : topBarNormalized
  const maxY = widgetTallerThanVisibleArea
    ? Math.max(0, 1 - widgetSize.height)
    : Math.max(minY, 1 - widgetSize.height - bottomBarNormalized)

  return {
    x: constrain(desiredPos.x, 0, Math.max(0, 1 - widgetSize.width)),
    y: constrain(desiredPos.y, minY, maxY),
  }
}

const snapCoordinateToGrid = (coordinate: number): number => {
  if (!widgetStore.snapToGrid) return coordinate
  return snapToInterval(coordinate, widgetStore.gridInterval)
}

// Alignment wins over the grid, otherwise the grid would pull the widget back off the line it just glued to.
const alignDraggedPosition = (desiredPos: Point2D, viewSize: ReturnType<typeof getViewSize>): Point2D => {
  const deltaX = alignmentSnapDelta(
    widgetAlignmentLines({ start: desiredPos.x, length: size.value.width }),
    availableAlignmentLines.value.x,
    alignmentSnapTolerancePixels / viewSize.width
  )
  const deltaY = alignmentSnapDelta(
    widgetAlignmentLines({ start: desiredPos.y, length: size.value.height }),
    availableAlignmentLines.value.y,
    alignmentSnapTolerancePixels / viewSize.height
  )

  return {
    x: deltaX === undefined ? snapCoordinateToGrid(desiredPos.x) : desiredPos.x + deltaX,
    y: deltaY === undefined ? snapCoordinateToGrid(desiredPos.y) : desiredPos.y + deltaY,
  }
}

// A finger held a moment before a gesture reads as a long press, and its menu would ride along with the widget.
const dismissLongPressMenu = (): void => {
  cancelLongPress()
  contextMenuVisible.value = false
}

const handleDrag = (event: MouseEvent): void => {
  if (!draggingWidget.value || !initialMousePos.value) return

  const viewSize = getViewSize()
  const dx = (event.clientX - initialMousePos.value.x) / viewSize.width
  const dy = (event.clientY - initialMousePos.value.y) / viewSize.height

  const desiredPos = { x: initialWidgetPos.value.x + dx, y: initialWidgetPos.value.y + dy }
  position.value = clampPositionToValidArea(alignDraggedPosition(desiredPos, viewSize), size.value)
  updateAlignmentGuides()
  // A finger held still for the menu drifts a little, so only a real drag takes the menu away.
  const moved = Math.hypot(event.clientX - initialMousePos.value.x, event.clientY - initialMousePos.value.y)
  if (moved > longPressMoveTolerance) dismissLongPressMenu()
}

// Fingers on this widget's gesture, kept per pointer so a second finger can turn a drag into a pinch.
const touchPoints = new Map<number, Point2D>()
let pinchStart:
  | {
      /**
       * The two fingers when the pinch began
       */
      fingers: FingerPair
      /**
       * The widget's center when the pinch began, normalized to the view
       */
      center: Point2D
      /**
       * The widget's size when the pinch began, normalized to the view
       */
      size: SizeRect2D
    }
  | undefined

const pointOf = (event: PointerEvent): Point2D => ({ x: event.clientX, y: event.clientY })

const trackTouch = (event: PointerEvent): void => {
  if (event.pointerType === 'touch' && draggingWidget.value) touchPoints.set(event.pointerId, pointOf(event))
}

// Listens on the whole document while capturing, since the second finger may land beside a widget too small for two,
// and must reach neither the widget nor whatever it lands on.
const handlePinchStart = (event: PointerEvent): void => {
  const dragging = draggingWidget.value && touchPoints.size === 1
  if (event.pointerType !== 'touch' || !dragging || !allowResizing.value || touchPoints.has(event.pointerId)) return
  event.stopPropagation()
  dismissLongPressMenu()
  touchPoints.set(event.pointerId, pointOf(event))
  draggingWidget.value = false
  isResizing.value = true
  pinchStart = {
    fingers: [...touchPoints.values()] as FingerPair,
    center: { x: position.value.x + size.value.width / 2, y: position.value.y + size.value.height / 2 },
    size: { ...size.value },
  }
  activeAlignmentGuides.value = { x: [], y: [] }
}

const handlePinch = (event: PointerEvent): void => {
  if (!touchPoints.has(event.pointerId)) return
  touchPoints.set(event.pointerId, pointOf(event))
  if (!pinchStart) return

  const pinched = pinchedWidget(
    pinchStart.center,
    pinchStart.size,
    pinchStart.fingers,
    [...touchPoints.values()] as FingerPair,
    getViewSize(),
    minWidgetSize,
    // Like the resize handles, a pinch stops at the bars.
    { width: 1, height: 1 - barInsetsNormalized.value.top - barInsetsNormalized.value.bottom }
  )
  const centeredPosition = {
    x: pinched.center.x - pinched.size.width / 2,
    y: pinched.center.y - pinched.size.height / 2,
  }
  size.value = pinched.size
  position.value = clampPositionToValidArea(centeredPosition, pinched.size)
}

const minWidgetSize = 0.01

// Only the edge being dragged may move, and it stops at the visible area. The opposite edge caps it last, so a widget
// that starts outside that area cannot be resized into a negative size.
const constrainResizedSpan = (span: AxisSpan, movedEdge: MovedEdge, min: number, max: number): AxisSpan => {
  const end = span.start + span.length
  if (movedEdge === 'start') {
    const start = Math.min(constrain(span.start, min, max), end - minWidgetSize)
    return { start, length: end - start }
  }
  if (movedEdge === 'end') {
    const constrainedEnd = Math.max(constrain(end, min, max), span.start + minWidgetSize)
    return { start: span.start, length: constrainedEnd - span.start }
  }
  return span
}

const handleResize = (event: MouseEvent): void => {
  if (!isResizing.value || !initialMousePos.value || !resizeHandle.value) return

  const viewSize = getViewSize()
  const dx = (event.clientX - initialMousePos.value.x) / viewSize.width
  const dy = (event.clientY - initialMousePos.value.y) / viewSize.height

  let newLeft = initialWidgetPos.value.x
  let newTop = initialWidgetPos.value.y
  let newWidth = initialWidgetSize.value.width
  let newHeight = initialWidgetSize.value.height
  let movedEdgeX: MovedEdge = 'none'
  let movedEdgeY: MovedEdge = 'none'

  const handleClasses = (resizeHandle.value as HTMLElement).classList
  if (handleClasses.contains('top-left')) {
    newWidth -= dx
    newHeight -= dy
    newLeft += dx
    newTop += dy
    movedEdgeX = 'start'
    movedEdgeY = 'start'
  } else if (handleClasses.contains('top-right')) {
    newWidth += dx
    newHeight -= dy
    newTop += dy
    movedEdgeX = 'end'
    movedEdgeY = 'start'
  } else if (handleClasses.contains('bottom-left')) {
    newWidth -= dx
    newHeight += dy
    newLeft += dx
    movedEdgeX = 'start'
    movedEdgeY = 'end'
  } else if (handleClasses.contains('bottom-right')) {
    newWidth += dx
    newHeight += dy
    movedEdgeX = 'end'
    movedEdgeY = 'end'
  } else if (handleClasses.contains('left')) {
    newWidth -= dx
    newLeft += dx
    movedEdgeX = 'start'
  } else if (handleClasses.contains('right')) {
    newWidth += dx
    movedEdgeX = 'end'
  } else if (handleClasses.contains('top')) {
    newHeight -= dy
    newTop += dy
    movedEdgeY = 'start'
  } else if (handleClasses.contains('bottom')) {
    newHeight += dy
    movedEdgeY = 'end'
  }

  const gridInterval = widgetStore.snapToGrid ? widgetStore.gridInterval : undefined
  const alignedX = alignResizedSpan(
    { start: newLeft, length: newWidth },
    movedEdgeX,
    availableAlignmentLines.value.x,
    alignmentSnapTolerancePixels / viewSize.width,
    gridInterval
  )
  const alignedY = alignResizedSpan(
    { start: newTop, length: newHeight },
    movedEdgeY,
    availableAlignmentLines.value.y,
    alignmentSnapTolerancePixels / viewSize.height,
    gridInterval
  )

  const { top: topBarNormalized, bottom: bottomBarNormalized } = barInsetsNormalized.value
  const constrainedX = constrainResizedSpan(alignedX, movedEdgeX, 0, 1)
  const constrainedY = constrainResizedSpan(alignedY, movedEdgeY, topBarNormalized, 1 - bottomBarNormalized)

  position.value = { x: constrainedX.start, y: constrainedY.start }
  size.value = { width: constrainedX.length, height: constrainedY.length }
  updateAlignmentGuides()
}

// A press that ends where it started is not an edit, which matters while the example layout's draft is open.
const gestureChangedGeometry = (): boolean => {
  const startSize = pinchStart?.size ?? initialWidgetSize.value
  const moved = position.value.x !== initialWidgetPos.value.x || position.value.y !== initialWidgetPos.value.y
  const resized = size.value.width !== startSize.width || size.value.height !== startSize.height
  return moved || (isResizing.value && resized)
}

const handleEnd = (): void => {
  if (!outerWidgetRef.value) return
  if (draggingWidget.value || isResizing.value) {
    if (gestureChangedGeometry()) widgetStore.markPreviewViewsGroupEdited()
    activeAlignmentGuides.value = { x: [], y: [] }
    touchPoints.clear()
    pinchStart = undefined
    document.documentElement.classList.remove('widget-dragging')
  }
  if (draggingWidget.value) {
    const x = position.value.x.toFixed(3)
    const y = position.value.y.toFixed(3)
    logUserAction(`Moved widget '${widget.value.name}' to x:${x}, y:${y}`)
    draggingWidget.value = false
    syncPositionToWidget()
    outerWidgetRef.value.style.cursor = 'grab'
  } else if (isResizing.value) {
    const width = size.value.width.toFixed(3)
    const height = size.value.height.toFixed(3)
    logUserAction(`Resized widget '${widget.value.name}' to width:${width}, height:${height}`)
    isResizing.value = false
    resizeHandle.value = null
    syncPositionToWidget()
    syncSizeToWidget()
  }
}

const resizeWidgetToMinimalSize = (): void => {
  let stillAutoResizing = false
  if (innerWidgetRef.value === undefined) return
  const { clientHeight, clientWidth, scrollWidth, scrollHeight } = innerWidgetRef.value
  if (scrollWidth > 1.05 * clientWidth) {
    size.value.width = (1.1 * scrollWidth) / windowWidth.value
    stillAutoResizing = true
  }
  if (scrollHeight > 1.05 * clientHeight) {
    size.value.height = (1.1 * scrollHeight) / windowHeight.value
    stillAutoResizing = true
  }

  if (stillAutoResizing) nextTick(resizeWidgetToMinimalSize)
}

onMounted(async () => {
  if (widgetStore.widgetManagerVars(widget.value.hash).everMounted === false) {
    resizeWidgetToMinimalSize()
  }
  widgetStore.widgetManagerVars(widget.value.hash).everMounted = true

  // Sanitize persisted layouts so widgets that were previously dragged past the
  // visible area (e.g., covering the top/bottom bar) get snapped back into bounds
  // automatically on load, without requiring the user to drag them (issue #2608).
  const sanitizedPosition = clampPositionToValidArea(position.value, size.value)
  if (sanitizedPosition.x !== position.value.x || sanitizedPosition.y !== position.value.y) {
    position.value = sanitizedPosition
  }

  if (widgetResizeHandles.value) {
    for (let i = 0; i < widgetResizeHandles.value.length; i++) {
      const handle = widgetResizeHandles.value[i]
      // @ts-ignore
      handle.addEventListener('pointerdown', handleResizeStart)
    }
  }

  outerWidgetRef.value?.addEventListener('pointerdown', function (event: PointerEvent) {
    // A pointerdown prevented inside never produced the mousedown this listened to before, so it still starts no drag.
    lastPointerType.value = event.pointerType
    if (event.button === 0 && !event.defaultPrevented) {
      handleDragStart(event)
      trackTouch(event)
    }
  })

  document.addEventListener('pointerdown', handlePinchStart, true)
  document.addEventListener('pointermove', handleDrag)
  document.addEventListener('pointermove', handleResize)
  document.addEventListener('pointermove', handlePinch)
  document.addEventListener('pointerup', handleEnd)
  document.addEventListener('pointercancel', handleEnd)
})

onBeforeUnmount(() => {
  document.removeEventListener('pointerdown', handlePinchStart, true)
  document.removeEventListener('pointermove', handleDrag)
  document.removeEventListener('pointermove', handleResize)
  document.removeEventListener('pointermove', handlePinch)
  document.removeEventListener('pointerup', handleEnd)
  document.removeEventListener('pointercancel', handleEnd)
  document.documentElement.classList.remove('widget-dragging')
})

// Change cursor when moving is allowed or disallowed, preventing the cursor to be a grab on exit of edit-mode
watch(allowMoving, (isAllowing, wasAllowing) => {
  if (wasAllowing && !isAllowing) {
    outerWidgetRef.value?.style.setProperty('cursor', 'default')
  } else if (!wasAllowing && isAllowing) {
    outerWidgetRef.value?.style.setProperty('cursor', 'grab')
  }
})

const widgetStore = useWidgetManagerStore()
const interfaceStore = useAppInterfaceStore()

const sizeStyle = computed(() => ({
  width: `${100 * size.value.width}%`,
  height: `${100 * size.value.height}%`,
}))

const positionStyle = computed(() => ({
  left: `${100 * position.value.x}%`,
  top: `${100 * position.value.y}%`,
}))

const overlayDisplayStyle = computed(() => {
  return allowMoving.value || allowResizing.value ? 'block' : 'none'
})

// While the layout is edited a widget is something to move and resize, so its own controls stop taking input.
const contentLocked = computed(
  () => widgetStore.editingMode && !widgetKeepsInputInEditMode[widget.value.component as WidgetType]
)

const userInteractionStyle = computed(() => {
  return allowMoving.value || allowResizing.value ? 'none' : ''
})

const cursorStyle = computed(() => {
  if (!allowMoving.value) {
    return 'default'
  }
  if (draggingWidget.value) {
    return 'grabbing'
  }
  return 'grab'
})

const lastPointerType = ref<string>()
const hasNoHover = useMediaQuery('(hover: none)')
const editingWidget = computed(() => (widgetStore.editingMode ? outerWidgetRef.value : undefined))
const { width: widgetWidth, height: widgetHeight } = useElementSize(editingWidget)
// Leave space to grab the widget on either side of the 32px button, even on the scaled edit canvas.
const hasRoomForTouchControls = computed(() => Math.min(widgetWidth.value, widgetHeight.value) >= 144)
const showMaximizeButton = computed(() => {
  if (!widgetStore.editingMode) return false
  if (hasNoHover.value || lastPointerType.value === 'touch') return hasRoomForTouchControls.value
  return hoveringWidgetOrOverlay.value
})
const handleMaximizePointerDown = (event: PointerEvent): void => {
  lastPointerType.value = event.pointerType
  if (event.pointerType !== 'touch' || hasRoomForTouchControls.value) event.stopPropagation()
}
const handleMaximizeClick = (): void => {
  if (lastPointerType.value !== 'touch' || hasRoomForTouchControls.value) {
    widgetStore.toggleFullScreen(widget.value)
  }
}

const isWidgetFullScreen = computed(() => widgetStore.isFullScreen(widget.value))
const fullScreenToggleLabel = computed(() => (isWidgetFullScreen.value ? t`Restore widget size` : t`Maximize widget`))

// Resizing stops each edge at its bar, but a widget can already be under one (maximized, taller than the visible area,
// or from an older layout), so each handle is inset past its bar as drawn (the scaled height) to stay clickable.
const handleTopOffset = computed(() => {
  const underBarPixels = widgetStore.currentTopBarHeightPixelsScaled - position.value.y * windowHeight.value
  return underBarPixels > 0 ? `${underBarPixels + 5}px` : '-5px'
})
const handleBottomOffset = computed(() => {
  const gapBelowPixels = (1 - position.value.y - size.value.height) * windowHeight.value
  const underBarPixels = widgetStore.currentBottomBarHeightPixelsScaled - gapBelowPixels
  return underBarPixels > 0 ? `${underBarPixels + 5}px` : '-5px'
})
const handleSideOffset = computed(() => (isWidgetFullScreen.value ? '5px' : '-5px'))

const highlighted = computed(() => widgetStore.widgetManagerVars(widget.value.hash).highlighted)

// The overlay spans only the band between the bars, since a widget cannot be placed under them and a full-bleed line
// would paint across both. Horizontal guides therefore carry view coordinates that have to be restated in band ones.
const guidesBandStyle = computed(() => ({
  top: `${100 * barInsetsNormalized.value.top}%`,
  bottom: `${100 * barInsetsNormalized.value.bottom}%`,
}))

const guideOffsetInBand = (guide: number): number => {
  const bandHeight = 1 - barInsetsNormalized.value.top - barInsetsNormalized.value.bottom
  if (bandHeight <= 0) return 0
  return (100 * (guide - barInsetsNormalized.value.top)) / bandHeight
}

const showingAlignmentGuides = computed(
  () => activeAlignmentGuides.value.x.length > 0 || activeAlignmentGuides.value.y.length > 0
)
</script>

<style>
.widgetOverlay {
  position: absolute;
  left: v-bind('positionStyle.left');
  top: v-bind('positionStyle.top');
  width: v-bind('sizeStyle.width');
  height: v-bind('sizeStyle.height');
  user-select: none;
  display: v-bind('overlayDisplayStyle');
}
.widgetOverlay.allowMoving {
  background-color: rgba(0, 0, 0, 0.1);
}
.widgetOverlay.allowMoving.highlighted {
  background-color: rgba(255, 255, 255, 0.3);
}
.widgetOverlay.hoveringWidgetOrOverlay.allowMoving {
  box-shadow: 0 0 0 1px white;
  outline: dashed 1px black;
}
.widgetOverlay.draggingWidget.allowMoving {
  box-shadow: 0 0 0 1px white;
  outline: solid 1px black;
}
.outerWidget {
  position: absolute;
  cursor: v-bind('cursorStyle');
  touch-action: v-bind('userInteractionStyle');
  left: v-bind('positionStyle.left');
  top: v-bind('positionStyle.top');
  width: v-bind('sizeStyle.width');
  height: v-bind('sizeStyle.height');
}
.innerWidget {
  width: 100%;
  height: 100%;
  display: flex;
  flex-direction: column;
  justify-content: center;
  align-items: center;
  user-select: v-bind('userInteractionStyle');
}
/* Every descendant, since some (POI markers, map buttons) set pointer-events back on themselves. */
.innerWidget.content-locked * {
  pointer-events: none !important;
}
.editing-buttons {
  position: absolute;
  left: calc(50% - 16px);
  bottom: calc(50% - 16px);
}

.resize-handle {
  position: absolute;
  width: 10px;
  height: 10px;
  z-index: 2;
  opacity: 0;
  transition: opacity 0.3s ease;
}

/* The box stays a 10px anchor centered on the edge; ::before widens the hit area for fingers, ::after is the drawing. */
.resize-handle::before,
.resize-handle::after {
  content: '';
  position: absolute;
  top: 50%;
  left: 50%;
  transform: translate(-50%, -50%);
}

/* Sized only while the handles show, or the invisible box would swallow presses meant for content or a neighbour. */
.resize-handle.allowResizing.hoveringWidgetOrOverlay::before {
  width: 28px;
  height: 28px;
}

.resize-handle::after {
  width: 12px;
  height: 12px;
  border-radius: 9999px;
  background: white;
  box-shadow: 0 0 0 1px rgba(0, 0, 0, 0.6), 0 1px 4px rgba(0, 0, 0, 0.5);
  transition: transform 0.15s ease;
  pointer-events: none;
}

.resize-handle.top::after,
.resize-handle.bottom::after {
  width: 24px;
  height: 6px;
}

.resize-handle.left::after,
.resize-handle.right::after {
  width: 6px;
  height: 24px;
}

.resize-handle:hover::after {
  transform: translate(-50%, -50%) scale(1.25);
}

.resize-handle.hoveringWidgetOrOverlay.allowResizing {
  opacity: 1;
}

.resize-handle.top-left.allowResizing {
  top: v-bind('handleTopOffset');
  left: v-bind('handleSideOffset');
  cursor: nwse-resize;
}

.resize-handle.top-right.allowResizing {
  top: v-bind('handleTopOffset');
  right: v-bind('handleSideOffset');
  cursor: nesw-resize;
}

.resize-handle.bottom-left.allowResizing {
  bottom: v-bind('handleBottomOffset');
  left: v-bind('handleSideOffset');
  cursor: nesw-resize;
}

.resize-handle.bottom-right.allowResizing {
  bottom: v-bind('handleBottomOffset');
  right: v-bind('handleSideOffset');
  cursor: nwse-resize;
}

.resize-handle.left.allowResizing {
  top: 50%;
  left: v-bind('handleSideOffset');
  transform: translateY(-50%);
  cursor: ew-resize;
}

.resize-handle.right.allowResizing {
  top: 50%;
  right: v-bind('handleSideOffset');
  transform: translateY(-50%);
  cursor: ew-resize;
}

.resize-handle.top.allowResizing {
  top: v-bind('handleTopOffset');
  left: 50%;
  transform: translateX(-50%);
  cursor: ns-resize;
}

.resize-handle.bottom.allowResizing {
  bottom: v-bind('handleBottomOffset');
  left: 50%;
  transform: translateX(-50%);
  cursor: ns-resize;
}

html.widget-dragging iframe {
  pointer-events: none !important;
}

iframe.widget-dragging-self {
  visibility: hidden;
}
</style>
