import { expect, test, vi } from 'vitest'

import { createDataLakeVariable, getDataLakeVariableData, getDataLakeVariableInfo } from '@/libs/actions/data-lake'
import { ensureCockpitTransformingFunction, updateTransformingFunction } from '@/libs/actions/data-lake-transformations'
import { updateDataLakeFromJoystick } from '@/libs/joystick/protocols/data-lake'
import { joystickAxisConfig, joystickInputAxes } from '@/libs/joystick/protocols/predefined-resources'
import { renameJoystickAxisVariables } from '@/libs/joystick/stick-modes'
import { Type as VehicleType } from '@/libs/vehicle/vehicle'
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

// The shipped profiles pull in vuetify via cockpit-actions, which this test does not need.
vi.mock('@/assets/joystick-profiles', () => ({
  cockpitStandardToProtocols: [],
  defaultBoatMappingHash: '',
  defaultMavMappingHash: '',
  defaultRovMappingHash: '',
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

test('joystick axis data-lake variables are renamed for the connected vehicle type', () => {
  for (const axis of joystickAxisConfig) {
    createDataLakeVariable({ id: axis.inputId, name: axis.name, type: 'number', source: 'Joystick' }, 0)
    createDataLakeVariable({ id: axis.outputId, name: `${axis.name} Output`, type: 'number' }, 0)
  }

  renameJoystickAxisVariables(VehicleType.Sub)
  expect(getDataLakeVariableInfo('inputs/mavlink/axis-x')?.name).toBe('Forward/back (Axis X)')
  expect(getDataLakeVariableInfo('outputs/mavlink/axis-x')?.name).toBe('Forward/back (Axis X Output)')
  expect(getDataLakeVariableInfo('inputs/mavlink/axis-y')?.name).toBe('Left/right (Axis Y)')
  expect(getDataLakeVariableInfo('outputs/mavlink/axis-y')?.name).toBe('Left/right (Axis Y Output)')
  expect(getDataLakeVariableInfo('inputs/mavlink/axis-z')?.name).toBe('Up/down (Axis Z)')
  expect(getDataLakeVariableInfo('outputs/mavlink/axis-z')?.name).toBe('Up/down (Axis Z Output)')
  expect(getDataLakeVariableInfo('inputs/mavlink/axis-r')?.name).toBe('Turn left/right (Axis R)')
  expect(getDataLakeVariableInfo('outputs/mavlink/axis-r')?.name).toBe('Turn left/right (Axis R Output)')
  expect(getDataLakeVariableInfo('inputs/mavlink/axis-s')?.name).toBe('Pitch down/up (Axis S)')
  expect(getDataLakeVariableInfo('outputs/mavlink/axis-s')?.name).toBe('Pitch down/up (Axis S Output)')
  expect(getDataLakeVariableInfo('inputs/mavlink/axis-t')?.name).toBe('Roll left/right (Axis T)')
  expect(getDataLakeVariableInfo('outputs/mavlink/axis-t')?.name).toBe('Roll left/right (Axis T Output)')

  renameJoystickAxisVariables(VehicleType.Rover)
  expect(getDataLakeVariableInfo('inputs/mavlink/axis-x')?.name).toBe('Axis X')
  expect(getDataLakeVariableInfo('outputs/mavlink/axis-x')?.name).toBe('Axis X Output')
  expect(getDataLakeVariableInfo('inputs/mavlink/axis-y')?.name).toBe('Turn left/right (Axis Y)')
  expect(getDataLakeVariableInfo('outputs/mavlink/axis-y')?.name).toBe('Turn left/right (Axis Y Output)')
  expect(getDataLakeVariableInfo('inputs/mavlink/axis-z')?.name).toBe('Forward/back (Axis Z)')
  expect(getDataLakeVariableInfo('outputs/mavlink/axis-z')?.name).toBe('Forward/back (Axis Z Output)')
  expect(getDataLakeVariableInfo('inputs/mavlink/axis-r')?.name).toBe('Axis R')
  expect(getDataLakeVariableInfo('outputs/mavlink/axis-r')?.name).toBe('Axis R Output')
  expect(getDataLakeVariableInfo('inputs/mavlink/axis-s')?.name).toBe('Axis S')
  expect(getDataLakeVariableInfo('outputs/mavlink/axis-s')?.name).toBe('Axis S Output')
  expect(getDataLakeVariableInfo('inputs/mavlink/axis-t')?.name).toBe('Axis T')
  expect(getDataLakeVariableInfo('outputs/mavlink/axis-t')?.name).toBe('Axis T Output')

  renameJoystickAxisVariables(undefined)
  expect(getDataLakeVariableInfo('inputs/mavlink/axis-y')?.name).toBe('Axis Y')
  expect(getDataLakeVariableInfo('outputs/mavlink/axis-y')?.name).toBe('Axis Y Output')
  expect(getDataLakeVariableInfo('inputs/mavlink/axis-z')?.name).toBe('Axis Z')
  expect(getDataLakeVariableInfo('outputs/mavlink/axis-z')?.name).toBe('Axis Z Output')
})

test('joystick axis output names survive a transforming-function rebuild', () => {
  vi.useFakeTimers()
  try {
    ensureCockpitTransformingFunction({
      id: 'outputs/mavlink/axis-x',
      name: 'Axis X Output',
      type: 'number',
      expression: '{{inputs/mavlink/axis-x}}',
    })
    renameJoystickAxisVariables(VehicleType.Sub)
    expect(getDataLakeVariableInfo('outputs/mavlink/axis-x')?.name).toBe('Forward/back (Axis X Output)')

    // Saving another transforming function rebuilds all transforming-function variables from their stored names.
    ensureCockpitTransformingFunction({
      id: 'test/other-compound',
      name: 'Other',
      type: 'number',
      expression: '1',
    })
    vi.runAllTimers()

    expect(getDataLakeVariableInfo('outputs/mavlink/axis-x')?.name).toBe('Forward/back (Axis X Output)')

    // A user-chosen name is left alone across saves and vehicle-type changes.
    updateTransformingFunction({
      id: 'outputs/mavlink/axis-x',
      name: 'Lights gain',
      type: 'number',
      expression: '{{inputs/mavlink/axis-x}}',
    })
    vi.runAllTimers()
    expect(getDataLakeVariableInfo('outputs/mavlink/axis-x')?.name).toBe('Lights gain')

    renameJoystickAxisVariables(VehicleType.Rover)
    expect(getDataLakeVariableInfo('outputs/mavlink/axis-x')?.name).toBe('Lights gain')
  } finally {
    vi.useRealTimers()
  }
})
