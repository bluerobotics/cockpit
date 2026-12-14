import { expect, test } from 'vitest'

import {
  allReversibleMotions,
  defaultReversedMotions,
  invertReversedAxes,
  nextMotionsToReverse,
  reversedMotionsFrom,
  reversedMotionsValue,
} from '@/libs/joystick/reverse-controls'

test('a centred reading is untouched', () => {
  expect(invertReversedAxes([0, 0, 0, 0], ['surge', 'sway', 'heave', 'yaw'])).toEqual([0, 0, 0, 0])
})

test('surge and sway flip; heave and yaw do not', () => {
  expect(invertReversedAxes([0.5, -0.5, 0.5, -0.5], ['surge', 'sway', 'heave', 'yaw'])).toEqual([-0.5, 0.5, 0.5, -0.5])
})

test('an axis without a known motion is left alone, so an unknown vehicle flies normally', () => {
  expect(invertReversedAxes([0.5, 0.5], [undefined, undefined])).toEqual([0.5, 0.5])
})

test('a Rover layout flips its drive axis and leaves steering untouched', () => {
  // Rover: y = yaw (steering), z = surge (drive)
  const result = invertReversedAxes([0, 0.5, 0.5, 0], [undefined, 'yaw', 'surge', undefined])
  expect(result[1]).toBe(0.5)
  expect(result[2]).toBe(-0.5)
})

test('the pilot chooses the motions, and only those flip', () => {
  const axes = [0.5, 0.5, 0.5, 0.5]
  const motions = ['surge', 'sway', 'heave', 'yaw'] as const
  // Only the climb and the turn selected: the horizontal translation stays as the sticks read it.
  expect(invertReversedAxes([...axes], [...motions], ['heave', 'yaw'])).toEqual([0.5, 0.5, -0.5, -0.5])
  // Nothing selected reverses nothing.
  expect(invertReversedAxes([...axes], [...motions], [])).toEqual([0.5, 0.5, 0.5, 0.5])
})

test('an empty stored value keeps the defaults, so a fresh install behaves as it always did', () => {
  expect(reversedMotionsFrom(undefined)).toEqual(defaultReversedMotions)
  expect(reversedMotionsFrom('')).toEqual(defaultReversedMotions)
  expect(reversedMotionsFrom(42)).toEqual(defaultReversedMotions)
})

test('the stored list is read back, ignoring unknown motions and spacing', () => {
  expect(reversedMotionsFrom('surge, yaw')).toEqual(['surge', 'yaw'])
  expect(reversedMotionsFrom(' YAW , surge ')).toEqual(['yaw', 'surge'])
  expect(reversedMotionsFrom('surge,bogus')).toEqual(['surge'])
})

test('"none" is kept as a deliberate choice to reverse nothing', () => {
  expect(reversedMotionsFrom('none')).toEqual([])
  expect(reversedMotionsFrom('NONE')).toEqual([])
  expect(reversedMotionsValue([])).toBe('none')
})

test('what is written reads back the same', () => {
  for (const motions of [defaultReversedMotions, allReversibleMotions, [], ['yaw'] as const]) {
    expect(reversedMotionsFrom(reversedMotionsValue([...motions]))).toEqual([...motions])
  }
})

test('the cycle action walks the defaults, each motion, nothing, and back', () => {
  const seen: string[] = []
  let current = defaultReversedMotions
  for (let step = 0; step < 6; step++) {
    current = nextMotionsToReverse(current)
    seen.push(reversedMotionsValue(current))
  }
  expect(seen).toEqual(['surge', 'sway', 'heave', 'yaw', 'none', 'surge,sway'])
})

test('the cycle action recovers from a combination it does not offer', () => {
  // A pilot who set an exact list through the variable gets the first choice next, not a crash.
  expect(nextMotionsToReverse(['heave', 'yaw'])).toEqual(defaultReversedMotions)
})
