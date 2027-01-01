import { useResizeObserver } from '@vueuse/core'
import { type Ref, onBeforeUnmount, ref, shallowRef, watch } from 'vue'

import type WidgetHugger from '@/components/WidgetHugger.vue'
import { type Bounds, fitWidgets } from '@/libs/widget-fit'
import { useWidgetManagerStore } from '@/stores/widgetManager'
import type { Point2D } from '@/types/general'
import type { Widget } from '@/types/widgets'

type Hugger = InstanceType<typeof WidgetHugger>

// Use overflow relative to the wrapper, never its previous displacement. This also
// cancels the edit view's scale and lets the saved layout reappear on a larger screen.
const renderedBox = (box: Bounds, hugger?: Hugger): Bounds => {
  const result = { ...box }
  const outer = hugger?.outerWidgetRef?.getBoundingClientRect()
  if (!hugger || !outer?.width || !outer.height) return result
  const dx = (box.right - box.left) / outer.width
  const dy = (box.bottom - box.top) / outer.height
  for (const rect of hugger.measureContent()) {
    if (!rect.width || !rect.height) continue
    result.left = Math.min(result.left, box.left + (rect.left - outer.left) * dx)
    result.right = Math.max(result.right, box.right + (rect.right - outer.right) * dx)
    result.top = Math.min(result.top, box.top + (rect.top - outer.top) * dy)
    result.bottom = Math.max(result.bottom, box.bottom + (rect.bottom - outer.bottom) * dy)
  }
  return result
}

const savedBox = ({ position, size }: Widget): Bounds => ({
  left: position.x,
  right: position.x + size.width,
  top: position.y,
  bottom: position.y + size.height,
})

/** Bindings shared by the view and its mounted widget wrappers. */
interface WidgetFit {
  /** Mounted widgets that measure their own content. */
  huggers: Ref<Hugger[]>
  /** Parent of the mounted views. */
  canvas: Ref<HTMLElement | undefined>
  /** Temporary positions for widgets that need moving. */
  positions: Ref<Map<string, Point2D>>
  /** Measure again when an asynchronous widget loads. */
  scheduleFit: () => void
}

/**
 * Fit each mounted view on load and when the window, bars or widget geometry change.
 * @returns {WidgetFit} View and widget refs, display positions and a callback for late widget mounts.
 */
export const useWidgetFit = (): WidgetFit => {
  const huggers = shallowRef<Hugger[]>([])
  const store = useWidgetManagerStore()
  const canvas = ref<HTMLElement>()
  const positions = shallowRef(new Map<string, Point2D>())
  let frame = 0

  const fit = (): void => {
    frame = 0
    const height = canvas.value?.clientHeight
    if (!height) return
    const elements = new Map(huggers.value.map((hugger) => [hugger.widget.hash, hugger]))
    const area = {
      left: 0,
      right: 1,
      top: store.currentTopBarHeightPixelsScaled / height,
      bottom: 1 - store.currentBottomBarHeightPixelsScaled / height,
    }
    const next = new Map<string, Point2D>()
    for (const { widgets } of store.viewsToShow) {
      const layout = widgets.map(savedBox)
      const rendered = widgets.map((widget, i) => renderedBox(layout[i], elements.get(widget.hash)))
      const offsets = fitWidgets(layout, rendered, area)
      widgets.forEach(({ hash, position }, i) => {
        const { x, y } = offsets[i]
        if (x || y) next.set(hash, { x: position.x + x, y: position.y + y })
      })
    }
    positions.value = next
  }

  const scheduleFit = (): void => {
    if (!frame) frame = requestAnimationFrame(fit)
  }

  useResizeObserver(canvas, scheduleFit)
  watch(
    () => [
      store.currentTopBarHeightPixelsScaled,
      store.currentBottomBarHeightPixelsScaled,
      ...store.viewsToShow.flatMap((view) => view.widgets.map(savedBox)),
    ],
    scheduleFit
  )
  onBeforeUnmount(() => cancelAnimationFrame(frame))
  return { canvas, huggers, positions, scheduleFit }
}
