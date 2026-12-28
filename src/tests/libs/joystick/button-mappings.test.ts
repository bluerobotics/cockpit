import { expect, test } from 'vitest'

import { findButtonMappings } from '@/libs/joystick/button-mappings'
import { modifierKeyActions, otherAvailableActions } from '@/libs/joystick/protocols/other'
import { JoystickProtocol } from '@/types/joystick'

const mappings = {
  regular: {
    0: { action: modifierKeyActions.shift },
    2: { action: otherAvailableActions.no_function, label: 'Old gripper' },
    5: { action: { protocol: JoystickProtocol.DataLakeVariable, id: 'open', name: 'Open gripper' } },
  },
  shift: {
    5: { action: { protocol: JoystickProtocol.DataLakeVariable, id: 'close', name: 'Close gripper' } },
    23: {
      action: { protocol: JoystickProtocol.CockpitAction, id: 'go_to_next_view', name: 'Old name' },
      label: 'Sonar',
    },
  },
}

test('keeps both layers of a button and ignores labels left on unassigned buttons', () => {
  expect(findButtonMappings(mappings, '  GRIPPER ')).toEqual([
    { button: 5, modifier: 'regular', name: 'Open gripper' },
    { button: 5, modifier: 'shift', name: 'Close gripper' },
  ])
})

test('finds extra buttons by their current display name or custom label', () => {
  const expected = [{ button: 23, modifier: 'shift', name: 'Go to next view', label: 'Sonar' }]
  expect(findButtonMappings(mappings, 'next view')).toEqual(expected)
  expect(findButtonMappings(mappings, 'sonar')).toEqual(expected)
  expect(findButtonMappings(mappings, 'old name')).toEqual([])
})

test('an empty search shows all assigned buttons including the modifier itself', () => {
  const results = findButtonMappings(mappings, '   ')
  expect(results).toHaveLength(4)
  expect(results[0]).toEqual({ button: 0, modifier: 'regular', name: 'Shift' })
})
