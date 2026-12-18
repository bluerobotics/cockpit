import { type DataLakeVariable, getAllDataLakeVariablesInfo, setDataLakeVariableData } from '@/libs/actions/data-lake'
import { scale } from '@/libs/utils'
import {
  type JoystickProtocolActionsMapping,
  type JoystickState,
  type ProtocolAction,
  CockpitModifierKeyOption,
  JoystickProtocol,
} from '@/types/joystick'

import { modifierKeyActions } from './other'

/**
 * An action to set a data lake variable
 */
export class DataLakeVariableAction implements ProtocolAction {
  readonly protocol = JoystickProtocol.DataLakeVariable
  /**
   * Variable ID
   */
  id: string
  /**
   * Human-readable name
   */
  name: string

  /**
   * Create a data lake variable action
   * @param {DataLakeVariable} variable The data lake variable to create an action for
   */
  constructor(variable: DataLakeVariable) {
    this.id = variable.id
    this.name = variable.name
  }
}

/**
 * Get all available data lake variable actions
 * @returns {DataLakeVariableAction[]} Array of available data lake variable actions
 */
export const availableDataLakeActions = (): Record<string, DataLakeVariableAction> => {
  const variables = getAllDataLakeVariablesInfo()
  const actions: Record<string, DataLakeVariableAction> = {}
  Object.entries(variables).forEach(([id, variable]) => {
    actions[id] = new DataLakeVariableAction(variable)
  })
  return actions
}

// Resting value of each variable this module has written, so it can be restored when the mapping stops feeding it.
// Axes are written after buttons, so a variable fed by both rests at the axis centre, the value it reads at rest.
const writtenVariablesRestValues = new Map<string, number>()

/**
 * Restore the resting value of every variable that the mapping no longer feeds.
 * Nothing else writes them back, so they would keep the value the last mapped input left there.
 * @param {JoystickProtocolActionsMapping} actionsMapping Active protocol mapping
 */
export const releaseUnmappedDataLakeVariables = (actionsMapping: JoystickProtocolActionsMapping): void => {
  const mappedIds = new Set<string>()
  const addIfDataLake = (action?: ProtocolAction): void => {
    if (action?.protocol === JoystickProtocol.DataLakeVariable) mappedIds.add(action.id)
  }
  Object.values(actionsMapping.buttonsCorrespondencies).forEach((buttons) =>
    Object.values(buttons).forEach((button) => addIfDataLake(button.action))
  )
  Object.values(actionsMapping.axesCorrespondencies).forEach((axis) => addIfDataLake(axis.action))

  writtenVariablesRestValues.forEach((restValue, id) => {
    if (mappedIds.has(id)) return
    setDataLakeVariableData(id, restValue)
    writtenVariablesRestValues.delete(id)
  })
}

/**
 * Write mapped joystick button and axis values into their data-lake variables.
 * @param {JoystickState} joystickState Current joystick buttons and axes
 * @param {JoystickProtocolActionsMapping} actionsMapping Active protocol mapping
 * @param {ProtocolAction[]} activeActions Actions currently held, including modifier keys
 */
export const updateDataLakeFromJoystick = (
  joystickState: JoystickState,
  actionsMapping: JoystickProtocolActionsMapping,
  activeActions: ProtocolAction[]
): void => {
  if (!joystickState || !actionsMapping) return

  const useShift = activeActions.map((a) => a.id).includes(modifierKeyActions.shift.id)

  // Handle button mappings
  joystickState.buttons
    .map((btnState, idx) => ({ id: idx, value: btnState }))
    .forEach((btn) => {
      // Check both regular and shift mappings
      const regularMapping = actionsMapping.buttonsCorrespondencies[CockpitModifierKeyOption.regular][btn.id]
      const shiftMapping = actionsMapping.buttonsCorrespondencies[CockpitModifierKeyOption.shift][btn.id]

      // Handle regular button press
      if (regularMapping?.action?.protocol === JoystickProtocol.DataLakeVariable) {
        const shouldBeActive = btn.value && !useShift
        setDataLakeVariableData(regularMapping.action.id, shouldBeActive ? Number(btn.value) : 0)
        writtenVariablesRestValues.set(regularMapping.action.id, 0)
      }

      // Handle shift+button press
      if (shiftMapping?.action?.protocol === JoystickProtocol.DataLakeVariable) {
        const shouldBeActive = btn.value && useShift
        setDataLakeVariableData(shiftMapping.action.id, shouldBeActive ? Number(btn.value) : 0)
        writtenVariablesRestValues.set(shiftMapping.action.id, 0)
      }
    })

  // Handle axes mappings
  joystickState.axes
    .map((axisState, idx) => ({ id: idx, value: axisState }))
    .forEach((axis) => {
      if (axis.value === undefined) return

      const axisMapping = actionsMapping.axesCorrespondencies[axis.id]

      // Handle axis mapped to data lake variable
      if (axisMapping?.action?.protocol === JoystickProtocol.DataLakeVariable) {
        // Scale the axis value from [-1, 1] to the configured [min, max] range
        const scaledValue = scale(axis.value, -1, 1, axisMapping.min, axisMapping.max)
        setDataLakeVariableData(axisMapping.action.id, scaledValue)
        writtenVariablesRestValues.set(axisMapping.action.id, scale(0, -1, 1, axisMapping.min, axisMapping.max))
      }
    })
}
