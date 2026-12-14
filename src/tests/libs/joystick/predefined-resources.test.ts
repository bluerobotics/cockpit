import { expect, test, vi } from 'vitest'

import { getDataLakeVariableData, getDataLakeVariableInfo, setDataLakeVariableData } from '@/libs/actions/data-lake'
import { updateDataLakeFromJoystick } from '@/libs/joystick/protocols/data-lake'
import {
  joystickInputAxes,
  reversedMotionsVariableId,
  setupPredefinedLakeAndActionResources,
} from '@/libs/joystick/protocols/predefined-resources'
import { defaultReversedMotions, reversedMotionsFrom, reversedMotionsValue } from '@/libs/joystick/reverse-controls'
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

// The variables are created by the same call `main.ts` makes at boot.
setupPredefinedLakeAndActionResources()

test('predefined joystick axis actions are initialized', () => {
  expect(joystickInputAxes.axis_x.id).toBe('inputs/mavlink/axis-x')
  expect(joystickInputAxes.axis_y.id).toBe('inputs/mavlink/axis-y')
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

test("the reversed motions variable exists, is the pilot's to change and keeps its value", () => {
  const info = getDataLakeVariableInfo(reversedMotionsVariableId)
  expect(info?.type).toBe('string')
  // A widget or the Data Lake page may set it, which is what lets the pilot choose the motions.
  expect(info?.allowUserToChangeValue).toBe(true)
  // A pilot who flies a reversed vehicle flies it reversed with the same motions next session.
  expect(info?.persistValue).toBe(true)
  expect(reversedMotionsFrom(getDataLakeVariableData(reversedMotionsVariableId))).toEqual(defaultReversedMotions)
})

test('writing the variable changes what the joystick hot path reverses', () => {
  setDataLakeVariableData(reversedMotionsVariableId, 'yaw')
  expect(reversedMotionsFrom(getDataLakeVariableData(reversedMotionsVariableId))).toEqual(['yaw'])
  setDataLakeVariableData(reversedMotionsVariableId, reversedMotionsValue(defaultReversedMotions))
})
