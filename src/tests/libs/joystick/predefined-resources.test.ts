import { expect, test, vi } from 'vitest'

import { getDataLakeVariableData } from '@/libs/actions/data-lake'
import { releaseUnmappedDataLakeVariables, updateDataLakeFromJoystick } from '@/libs/joystick/protocols/data-lake'
import { joystickInputAxes } from '@/libs/joystick/protocols/predefined-resources'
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

const mappingOf = (
  axes: JoystickProtocolActionsMapping['axesCorrespondencies'],
  buttonActions: ProtocolAction[] = []
): JoystickProtocolActionsMapping => ({
  name: 'test',
  hash: 'test',
  axesCorrespondencies: axes,
  buttonsCorrespondencies: {
    [CockpitModifierKeyOption.regular]: Object.fromEntries(buttonActions.map((action, idx) => [idx, { action }])),
    [CockpitModifierKeyOption.shift]: {},
  },
})

test('an axis that is no longer mapped goes back to its resting value', () => {
  const axisAction = dataLakeAction('test/release/axis')
  const mapped = mappingOf({ 0: { action: axisAction, min: 0, max: 1000 } })
  updateDataLakeFromJoystick({ buttons: [], axes: [1] }, mapped, [])
  expect(getDataLakeVariableData('test/release/axis')).toBe(1000)

  releaseUnmappedDataLakeVariables(mappingOf({}))
  expect(getDataLakeVariableData('test/release/axis')).toBe(500)
})

test('a variable still fed by another axis keeps its value', () => {
  const axisAction = dataLakeAction('test/release/shared')
  const mapped = mappingOf({
    0: { action: axisAction, min: -1000, max: 1000 },
    1: { action: axisAction, min: -1000, max: 1000 },
  })
  updateDataLakeFromJoystick({ buttons: [], axes: [0.5, 0.5] }, mapped, [])

  releaseUnmappedDataLakeVariables(mappingOf({ 1: { action: axisAction, min: -1000, max: 1000 } }))
  expect(getDataLakeVariableData('test/release/shared')).toBe(500)
})

test('a button that is unmapped while held is released', () => {
  const buttonAction = dataLakeAction('test/release/button')
  const mapped = mappingOf({}, [buttonAction])
  updateDataLakeFromJoystick({ buttons: [1], axes: [] }, mapped, [])
  expect(getDataLakeVariableData('test/release/button')).toBe(1)

  updateDataLakeFromJoystick({ buttons: [1], axes: [] }, mappingOf({}), [])
  expect(getDataLakeVariableData('test/release/button')).toBe(0)
})
