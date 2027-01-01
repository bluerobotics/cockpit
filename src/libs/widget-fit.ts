import { constrain } from '@/libs/utils'
import type { Point2D } from '@/types/general'

export type Bounds = Pick<DOMRect, 'left' | 'right' | 'top' | 'bottom'>

// Oversized widgets such as a full-screen video may span both bars.
const clamp = (value: number, min: number, max: number): number =>
  min > max ? constrain(0, max, min) : constrain(value, min, max)

const sameBounds = (a: Bounds, b: Bounds): boolean =>
  a.left === b.left && a.right === b.right && a.top === b.top && a.bottom === b.bottom

/**
 * Fit a view without changing its saved coordinates or separating intentional overlays.
 * @param {Bounds[]} layout - Widget boxes in the saved layout
 * @param {Bounds[]} rendered - Same boxes including content that sticks out
 * @param {Bounds} area - Visible portion of the view
 * @returns {Point2D[]} Temporary displacements in layout order
 */
export const fitWidgets = (layout: Bounds[], rendered: Bounds[], area: Bounds): Point2D[] => {
  const offsets = rendered.map((box) => ({
    x: clamp(0, area.left - box.left, area.right - box.right),
    y: clamp(0, area.top - box.top, area.bottom - box.bottom),
  }))

  if (offsets.every(({ x, y }, i) => !x && !y && sameBounds(layout[i], rendered[i]))) return offsets

  // Sweep from each edge so a push can travel through a whole row or column. Each
  // sweep visits a pair at most once, even when the view is too small to fit them all.
  const sweep = (axis: 'x' | 'y', direction: 1 | -1): void => {
    const [start, end, crossStart, crossEnd] =
      axis === 'x' ? (['left', 'right', 'top', 'bottom'] as const) : (['top', 'bottom', 'left', 'right'] as const)
    const cross = axis === 'x' ? 'y' : 'x'
    const order = layout.map((_, i) => i).sort((a, b) => direction * (layout[a][start] - layout[b][start]))
    for (const [index, i] of order.entries()) {
      for (let next = index + 1; next < order.length; next++) {
        const j = order[next]
        const [first, last] = direction === 1 ? [i, j] : [j, i]
        if (layout[first][end] > layout[last][start] + 1e-6) continue
        const a = rendered[i]
        const b = rendered[j]
        if (a[crossEnd] + offsets[i][cross] <= b[crossStart] + offsets[j][cross]) continue
        if (b[crossEnd] + offsets[j][cross] <= a[crossStart] + offsets[i][cross]) continue
        const overlap = rendered[first][end] + offsets[first][axis] - rendered[last][start] - offsets[last][axis]
        if (overlap <= 0) continue
        offsets[j][axis] = clamp(offsets[j][axis] + direction * overlap, area[start] - b[start], area[end] - b[end])
      }
    }
  }
  sweep('x', -1)
  sweep('x', 1)
  sweep('y', -1)
  sweep('y', 1)
  return offsets
}
