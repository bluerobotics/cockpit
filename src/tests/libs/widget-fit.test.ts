import { expect, test } from 'vitest'

import { type Bounds, fitWidgets } from '@/libs/widget-fit'

const area = { left: 0, top: 10, right: 300, bottom: 190 }
const square = (left: number, top = 100): Bounds => ({ left, top, right: left + 50, bottom: top + 50 })

test('a fixed width instrument pushes a row back from the right edge without moving other rows', () => {
  const layout = [square(140), square(195), square(250), square(195, 20)]
  const rendered = [layout[0], layout[1], { ...layout[2], left: 230, right: 320 }, layout[3]]
  expect(fitWidgets(layout, rendered, area)).toEqual([
    { x: -30, y: 0 },
    { x: -35, y: 0 },
    { x: -20, y: 0 },
    { x: 0, y: 0 },
  ])
})

test('bottom overflow pushes the neighbor up and leaves deliberate overlays alone', () => {
  const layout = [square(0, 145), square(0, 95), area]
  const rendered = [{ ...layout[0], top: 140, bottom: 200 }, layout[1], area]
  expect(fitWidgets(layout, rendered, area)).toEqual([
    { x: 0, y: -10 },
    { x: 0, y: -15 },
    { x: 0, y: 0 },
  ])
})

test('a chain can move away from the top left and stop at the opposite edge when space runs out', () => {
  const layout = [square(-20, 0), square(31, 0), square(82, 0)]
  expect(fitWidgets(layout, layout, { ...area, right: 140 })).toEqual([
    { x: 20, y: 10 },
    { x: 19, y: 10 },
    { x: 8, y: 10 },
  ])
})

test('a vertical push carries through to a second row', () => {
  const layout = [{ ...square(40, 55), bottom: 65 }, square(95, 70), square(95, 120)]
  const rendered = [layout[0], { ...layout[1], left: 85 }, { ...layout[2], top: 100 }]
  expect(fitWidgets(layout, rendered, area)).toEqual([
    { x: 0, y: -15 },
    { x: 0, y: -20 },
    { x: 0, y: 0 },
  ])
})

test('a maximized widget stays at the origin even with only one bar visible', () => {
  const full = { ...area, top: 0, bottom: 200 }
  expect(fitWidgets([full], [full], { ...area, bottom: 200 })).toEqual([{ x: 0, y: 0 }])
})
