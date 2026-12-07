import { expect, test, vi } from 'vitest'

import { getDataLakeVariableData, setDataLakeVariableData } from '@/libs/actions/data-lake'
import { updateDataLakeFromJoystick } from '@/libs/joystick/protocols/data-lake'
import {
  joystickInputAxes,
  setupPredefinedLakeAndActionResources,
} from '@/libs/joystick/protocols/predefined-resources'
import {
  type JoystickProtocolActionsMapping,
  type ProtocolAction,
  CockpitModifierKeyOption,
  JoystickProtocol,
} from '@/types/joystick'

// The data lake reaches the settings manager at import time, and constructing the real one needs a working
// localStorage that this environment does not provide.
vi.mock('@/libs/settings-management', () => ({
  settingsManager: { getKeyValue: () => undefined, setKeyValue: () => undefined, registerListener: () => undefined },
}))

// MAVLink message actions pull the wasm parser, which this environment cannot instantiate.
vi.mock('@/libs/communication/mavlink', () => ({
  sendMavlinkMessage: (): void => undefined,
  sendManualControl: (): void => undefined,
}))

test('predefined joystick axis actions are initialized', () => {
  expect(joystickInputAxes.axis_x.id).toBe('inputs/mavlink/axis-x')
  expect(joystickInputAxes.axis_y.id).toBe('inputs/mavlink/axis-y')
})

test('MANUAL_CONTROL button outputs are bitfields of the button inputs', () => {
  setupPredefinedLakeAndActionResources()
  expect(getDataLakeVariableData('outputs/mavlink/buttons')).toBe(0)

  setDataLakeVariableData('inputs/mavlink/btn1', 1)
  setDataLakeVariableData('inputs/mavlink/btn15', 1)
  setDataLakeVariableData('inputs/mavlink/btn16', 1)
  setDataLakeVariableData('inputs/mavlink/btn31', 1)

  expect(getDataLakeVariableData('outputs/mavlink/buttons')).toBe(2 ** 1 + 2 ** 15)
  expect(getDataLakeVariableData('outputs/mavlink/buttons2')).toBe(2 ** 0 + 2 ** 15)

  // Values outside 0/1 must threshold at 0.5 and never bleed into neighbouring bits
  setDataLakeVariableData('inputs/mavlink/btn0', -1)
  setDataLakeVariableData('inputs/mavlink/btn2', 0.5)
  setDataLakeVariableData('inputs/mavlink/btn3', 2)
  setDataLakeVariableData('inputs/mavlink/btn4', NaN)
  expect(getDataLakeVariableData('outputs/mavlink/buttons')).toBe(2 ** 1 + 2 ** 3 + 2 ** 15)
})

const dataLakeAction = (id: string): ProtocolAction => ({
  protocol: JoystickProtocol.DataLakeVariable,
  id,
  name: id,
})

test('mapped joystick inputs write into data-lake variables', () => {
  const buttonAction = dataLakeAction('test/joystick/button')
  const axisAction = dataLakeAction('test/joystick/axis')
  const mapping: JoystickProtocolActionsMapping = {
    name: 'test',
    hash: 'test',
    axesCorrespondencies: {
      0: { action: axisAction, min: -1000, max: 1000 },
    },
    buttonsCorrespondencies: {
      [CockpitModifierKeyOption.regular]: { 0: { action: buttonAction } },
      [CockpitModifierKeyOption.shift]: {},
    },
  }

  updateDataLakeFromJoystick({ buttons: [1], axes: [1] }, mapping, [])

  expect(getDataLakeVariableData('test/joystick/button')).toBe(1)
  expect(getDataLakeVariableData('test/joystick/axis')).toBe(1000)
})
