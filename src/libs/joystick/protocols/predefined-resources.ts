import { getAllActionLinks, saveActionLink } from '@/libs/actions/action-links'
import { createDataLakeVariable, DataLakeVariableType } from '@/libs/actions/data-lake'
import { ensureCockpitTransformingFunction } from '@/libs/actions/data-lake-transformations'
import {
  getAllMavlinkMessageActionConfigs,
  mavlinkMessageActionIdPrefix,
  registerMavlinkMessageActionConfig,
} from '@/libs/actions/mavlink-message-actions'
import { MavCmd, MAVLinkType } from '@/libs/connection/m2r/messages/mavlink2rest-enum'
import { mavlinkButtonInputId, mavlinkButtonsPerBitfield } from '@/libs/joystick/protocols/mavlink-buttons'
import { getUnindentedString } from '@/libs/utils'
import { MessageFieldType } from '@/types/cockpit-actions'
import { customActionTypes } from '@/types/cockpit-actions'

import { DataLakeVariableAction } from './data-lake'

export let mavlinkCameraZoomActionId: string | undefined = undefined
export let mavlinkCameraFocusActionId: string | undefined = undefined

// Info required to map joystick axis inputs to MAVLink MANUAL_CONTROL outputs, via the data lake
const joystickAxisConfig = [
  { key: 'axis_x', name: 'Axis X', inputId: 'inputs/mavlink/axis-x', outputId: 'outputs/mavlink/axis-x' },
  { key: 'axis_y', name: 'Axis Y', inputId: 'inputs/mavlink/axis-y', outputId: 'outputs/mavlink/axis-y' },
  { key: 'axis_z', name: 'Axis Z', inputId: 'inputs/mavlink/axis-z', outputId: 'outputs/mavlink/axis-z' },
  { key: 'axis_r', name: 'Axis R', inputId: 'inputs/mavlink/axis-r', outputId: 'outputs/mavlink/axis-r' },
  { key: 'axis_s', name: 'Axis S', inputId: 'inputs/mavlink/axis-s', outputId: 'outputs/mavlink/axis-s' },
  { key: 'axis_t', name: 'Axis T', inputId: 'inputs/mavlink/axis-t', outputId: 'outputs/mavlink/axis-t' },
] as const

/**
 * Pre-built data lake variable actions for joystick axis inputs, used in joystick profile mappings
 */
export const joystickInputAxes: Record<(typeof joystickAxisConfig)[number]['key'], DataLakeVariableAction> =
  Object.fromEntries(
    joystickAxisConfig.map((axis) => [
      axis.key,
      new DataLakeVariableAction({
        id: axis.inputId,
        name: axis.name,
        type: 'number' as DataLakeVariableType,
      }),
    ])
  ) as Record<(typeof joystickAxisConfig)[number]['key'], DataLakeVariableAction>

const setupMavlinkCameraResources = (): void => {
  const commonVariableConfig = { type: 'number' as DataLakeVariableType, allowUserToChangeValue: true }
  // Initialize camera zoom variables
  createDataLakeVariable({ id: 'camera-zoom-decrease', name: 'Camera Zoom Decrease', ...commonVariableConfig }, 0)
  createDataLakeVariable({ id: 'camera-zoom-increase', name: 'Camera Zoom Increase', ...commonVariableConfig }, 0)

  // Initialize camera focus variables
  createDataLakeVariable({ id: 'camera-focus-decrease', name: 'Camera Focus Decrease', ...commonVariableConfig }, 0)
  createDataLakeVariable({ id: 'camera-focus-increase', name: 'Camera Focus Increase', ...commonVariableConfig }, 0)

  // Initialize camera zoom transforming function
  try {
    ensureCockpitTransformingFunction({
      id: 'camera-zoom',
      name: 'Camera Zoom',
      type: 'number',
      expression: getUnindentedString(`
        const zoom = {{camera-zoom-increase}} - {{camera-zoom-decrease}}
        return zoom < 0.05 && zoom > -0.05 ? 0 : Math.max(Math.min(1, zoom), -1)
      `),
      description:
        'Used to control the camera zoom. The value is the difference between {{camera-zoom-increase}} and {{camera-zoom-decrease}}.',
      allowUserToChangeValue: true,
    })
  } catch (error) {
    console.error('Error creating camera zoom transforming function:', error)
  }

  // Initialize camera focus transforming function
  try {
    ensureCockpitTransformingFunction({
      id: 'camera-focus',
      name: 'Camera Focus',
      type: 'number',
      expression: getUnindentedString(`
        const focus = {{camera-focus-increase}} - {{camera-focus-decrease}}
        return focus < 0.05 && focus > -0.05 ? 0 : Math.max(Math.min(1, focus), -1)
      `),
      description:
        'Used to control the camera focus. The value is the difference between {{camera-focus-increase}} and {{camera-focus-decrease}}.',
      allowUserToChangeValue: true,
    })
  } catch (error) {
    console.error('Error creating camera focus transforming function:', error)
  }

  const existingActions = getAllMavlinkMessageActionConfigs()
  // A renamed action keeps its id, so the id these were first registered under finds them before their name does.
  const findPredefinedActionId = (name: string): string | undefined => {
    const originalId = `${mavlinkMessageActionIdPrefix} (${name})`
    if (existingActions[originalId]) return originalId
    return Object.entries(existingActions).find(([, a]) => a.name === name)?.[0]
  }

  // Create MAVLink message action for camera zoom (if not already registered)
  const cameraZoomAction = {
    name: 'Camera Zoom (MAVLink)',
    messageType: MAVLinkType.COMMAND_LONG,
    messageConfig: {
      target_system: { value: '{{autopilotSystemId}}', type: MessageFieldType.NUMBER },
      target_component: { value: 1, type: MessageFieldType.NUMBER },
      command: { value: MavCmd.MAV_CMD_SET_CAMERA_ZOOM, type: MessageFieldType.TYPE_STRUCT_ENUM },
      confirmation: { value: 0, type: MessageFieldType.NUMBER },
      param1: { value: 1, type: MessageFieldType.NUMBER }, // Continously send up/down/stop commands
      param2: { value: '{{camera-zoom}}', type: MessageFieldType.NUMBER }, // Zoom value, from -1 to +1
      param3: { value: 0, type: MessageFieldType.NUMBER }, // Control all cameras (ID = 0)
      param4: { value: 0, type: MessageFieldType.NUMBER }, // Unused
      param5: { value: 0, type: MessageFieldType.NUMBER }, // Unused
      param6: { value: 0, type: MessageFieldType.NUMBER }, // Unused
      param7: { value: 0, type: MessageFieldType.NUMBER }, // Unused
    },
  }

  const existingCameraZoomActionId = findPredefinedActionId(cameraZoomAction.name)
  if (existingCameraZoomActionId) {
    mavlinkCameraZoomActionId = existingCameraZoomActionId
  } else {
    mavlinkCameraZoomActionId = registerMavlinkMessageActionConfig(cameraZoomAction)
  }

  // Create MAVLink message action for camera focus (if not already registered)
  const cameraFocusAction = {
    name: 'Camera Focus (MAVLink)',
    messageType: MAVLinkType.COMMAND_LONG,
    messageConfig: {
      target_system: { value: '{{autopilotSystemId}}', type: MessageFieldType.NUMBER },
      target_component: { value: 1, type: MessageFieldType.NUMBER },
      command: { value: MavCmd.MAV_CMD_SET_CAMERA_FOCUS, type: MessageFieldType.TYPE_STRUCT_ENUM },
      confirmation: { value: 0, type: MessageFieldType.NUMBER },
      param1: { value: 1, type: MessageFieldType.NUMBER }, // Continously send up/down/stop commands
      param2: { value: '{{camera-focus}}', type: MessageFieldType.NUMBER }, // Focus value, from -1 to +1
      param3: { value: 0, type: MessageFieldType.NUMBER }, // Control all cameras (ID = 0)
      param4: { value: 0, type: MessageFieldType.NUMBER }, // Unused
      param5: { value: 0, type: MessageFieldType.NUMBER }, // Unused
      param6: { value: 0, type: MessageFieldType.NUMBER }, // Unused
      param7: { value: 0, type: MessageFieldType.NUMBER }, // Unused
    },
  }

  const existingCameraFocusActionId = findPredefinedActionId(cameraFocusAction.name)
  if (existingCameraFocusActionId) {
    mavlinkCameraFocusActionId = existingCameraFocusActionId
  } else {
    mavlinkCameraFocusActionId = registerMavlinkMessageActionConfig(cameraFocusAction)
  }

  // Link the camera zoom and focus actions to the camera zoom and focus variables (if not already linked)
  // Enforce a minimum interval of 100ms between consecutive executions so we don't overload the autopilot
  const existingLinks = getAllActionLinks()
  if (!existingLinks[mavlinkCameraZoomActionId] || existingLinks[mavlinkCameraZoomActionId].minInterval < 100) {
    saveActionLink(mavlinkCameraZoomActionId, customActionTypes.mavlinkMessage, ['camera-zoom'], 100)
  }
  if (!existingLinks[mavlinkCameraFocusActionId] || existingLinks[mavlinkCameraFocusActionId].minInterval < 100) {
    saveActionLink(mavlinkCameraFocusActionId, customActionTypes.mavlinkMessage, ['camera-focus'], 100)
  }
}

const setupJoystickAxesResources = (): void => {
  const commonVariableConfig = { type: 'number' as DataLakeVariableType, allowUserToChangeValue: true }

  for (const axis of joystickAxisConfig) {
    createDataLakeVariable({ id: axis.inputId, name: axis.name, source: 'Joystick', ...commonVariableConfig }, 0)

    try {
      ensureCockpitTransformingFunction({
        id: axis.outputId,
        name: `${axis.name} Output`,
        type: 'number',
        expression: `{{${axis.inputId}}}`,
        description: `Output value for MANUAL_CONTROL ${axis.name}.`,
        allowUserToChangeValue: true,
      })
    } catch (error) {
      console.error(`Error creating transforming function for ${axis.name}:`, error)
    }
  }
}

const mavlinkButtonsOutputs = [
  { id: 'outputs/mavlink/buttons', name: 'Buttons Output', firstButton: 0 },
  { id: 'outputs/mavlink/buttons2', name: 'Buttons 2 Output', firstButton: mavlinkButtonsPerBitfield },
]

const setupMavlinkButtonsResources = (): void => {
  const commonVariableConfig = { type: 'number' as DataLakeVariableType, allowUserToChangeValue: true }
  const buttonsCount = mavlinkButtonsOutputs.length * mavlinkButtonsPerBitfield

  for (let button = 0; button < buttonsCount; button++) {
    createDataLakeVariable(
      { id: mavlinkButtonInputId(button), name: `Button ${button}`, source: 'Joystick', ...commonVariableConfig },
      0
    )
  }

  for (const output of mavlinkButtonsOutputs) {
    const expression = Array.from({ length: mavlinkButtonsPerBitfield }, (_, bit) => {
      const operator = bit < mavlinkButtonsPerBitfield - 1 ? ' |' : ''
      return `({{ ${mavlinkButtonInputId(output.firstButton + bit)} }} > 0.5) << ${bit}${operator}`
    }).join('\n')

    try {
      ensureCockpitTransformingFunction({
        id: output.id,
        name: output.name,
        type: 'number',
        expression,
        description: `Output bitfield for MANUAL_CONTROL ${output.id.split('/').pop()}, one bit per vehicle button.`,
        allowUserToChangeValue: true,
      })
    } catch (error) {
      console.error(`Error creating transforming function for ${output.name}:`, error)
    }
  }
}

export const setupPredefinedLakeAndActionResources = (): void => {
  setupMavlinkCameraResources()
  setupJoystickAxesResources()
  setupMavlinkButtonsResources()
}
