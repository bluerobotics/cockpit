/* eslint-disable vue/max-len */
/* eslint-disable prettier/prettier */
/* eslint-disable max-len */
import { type ArduPilotVehicleModeActionIdPattern } from '@/libs/vehicle/ardupilot/common'
import { type ProtocolAction, JoystickProtocol } from '@/types/joystick'

/**
 * Possible functions in the MAVLink `MANUAL_CONTROL` message protocol
 */
export const CockpitActionsFunction = {
  go_to_next_view: 'go_to_next_view',
  go_to_previous_view: 'go_to_previous_view',
  toggle_full_screen: 'toggle_full_screen',
  toggle_reverse_controls: 'toggle_reverse_controls',
  cycle_reversed_motions: 'cycle_reversed_motions',
  mavlink_arm: 'mavlink_arm',
  mavlink_disarm: 'mavlink_disarm',
  toggle_bottom_bar: 'toggle_bottom_bar',
  toggle_top_bar: 'toggle_top_bar',
  start_recording_all_streams: 'start_recording_all_streams',
  stop_recording_all_streams: 'stop_recording_all_streams',
  toggle_recording_all_streams: 'toggle_recording_all_streams',
  take_snapshot: 'take_snapshot',
  toggle_voice_recording: 'toggle_voice_recording',
  hold_to_confirm: 'hold_to_confirm',
  gimbal_center: 'gimbal_center',
  gimbal_point_down: 'gimbal_point_down',
  gimbal_point_home: 'gimbal_point_home',
  gimbal_retract: 'gimbal_retract',
  gimbal_toggle_yaw_lock: 'gimbal_toggle_yaw_lock',
  vehicle_camera_take_picture: 'vehicle_camera_take_picture',
  vehicle_camera_toggle_recording: 'vehicle_camera_toggle_recording',
  vehicle_camera_auto_focus: 'vehicle_camera_auto_focus',
} as const

/**
 * Predefined cockpit action IDs
 */
type PredefinedCockpitActionId = (typeof CockpitActionsFunction)[keyof typeof CockpitActionsFunction]

/**
 * All valid cockpit action IDs
 */
export type CockpitActionsFunction = PredefinedCockpitActionId | ArduPilotVehicleModeActionIdPattern

/**
 * An action to be performed by Cockpit itself
 */
export class CockpitAction implements ProtocolAction {
  id: CockpitActionsFunction
  name: string
  readonly protocol = JoystickProtocol.CockpitAction

  // eslint-disable-next-line jsdoc/require-jsdoc
  constructor(id: CockpitActionsFunction, name: string) {
    this.id = id
    this.name = name
  }
}

// Predefined actions
export const predefinedCockpitActions: { [key in CockpitActionsFunction]: CockpitAction } = {
  [CockpitActionsFunction.go_to_next_view]: new CockpitAction(CockpitActionsFunction.go_to_next_view, 'Go to next view'),
  [CockpitActionsFunction.go_to_previous_view]: new CockpitAction(CockpitActionsFunction.go_to_previous_view, 'Go to previous view'),
  [CockpitActionsFunction.toggle_full_screen]: new CockpitAction(CockpitActionsFunction.toggle_full_screen, 'Toggle full screen'),
  [CockpitActionsFunction.toggle_reverse_controls]: new CockpitAction(
    CockpitActionsFunction.toggle_reverse_controls,
    'Toggle reversed controls'
  ),
  [CockpitActionsFunction.cycle_reversed_motions]: new CockpitAction(
    CockpitActionsFunction.cycle_reversed_motions,
    'Cycle the motions reversed controls flip'
  ),
  [CockpitActionsFunction.mavlink_arm]: new CockpitAction(CockpitActionsFunction.mavlink_arm, 'Mavlink arm'),
  [CockpitActionsFunction.mavlink_disarm]: new CockpitAction(CockpitActionsFunction.mavlink_disarm, 'Mavlink disarm'),
  [CockpitActionsFunction.toggle_bottom_bar]: new CockpitAction(CockpitActionsFunction.toggle_bottom_bar, 'Toggle bottom bar'),
  [CockpitActionsFunction.toggle_top_bar]: new CockpitAction(CockpitActionsFunction.toggle_top_bar, 'Toggle top bar'),
  [CockpitActionsFunction.start_recording_all_streams]: new CockpitAction(CockpitActionsFunction.start_recording_all_streams, 'Start recording all streams'),
  [CockpitActionsFunction.stop_recording_all_streams]: new CockpitAction(CockpitActionsFunction.stop_recording_all_streams, 'Stop recording all streams'),
  [CockpitActionsFunction.toggle_recording_all_streams]: new CockpitAction(CockpitActionsFunction.toggle_recording_all_streams, 'Toggle recording all streams'),
  [CockpitActionsFunction.take_snapshot]: new CockpitAction(CockpitActionsFunction.take_snapshot, 'Take snapshot'),
  [CockpitActionsFunction.toggle_voice_recording]: new CockpitAction(CockpitActionsFunction.toggle_voice_recording, 'Toggle voice recording'),
  [CockpitActionsFunction.hold_to_confirm]: new CockpitAction(CockpitActionsFunction.hold_to_confirm, 'Hold to confirm'),
  [CockpitActionsFunction.gimbal_center]: new CockpitAction(CockpitActionsFunction.gimbal_center, 'Center gimbal'),
  [CockpitActionsFunction.gimbal_point_down]: new CockpitAction(CockpitActionsFunction.gimbal_point_down, 'Point gimbal down'),
  [CockpitActionsFunction.gimbal_point_home]: new CockpitAction(CockpitActionsFunction.gimbal_point_home, 'Point gimbal at home'),
  [CockpitActionsFunction.gimbal_retract]: new CockpitAction(CockpitActionsFunction.gimbal_retract, 'Retract gimbal'),
  [CockpitActionsFunction.gimbal_toggle_yaw_lock]: new CockpitAction(CockpitActionsFunction.gimbal_toggle_yaw_lock, 'Toggle gimbal yaw lock'),
  [CockpitActionsFunction.vehicle_camera_take_picture]: new CockpitAction(CockpitActionsFunction.vehicle_camera_take_picture, 'Take picture with vehicle camera'),
  [CockpitActionsFunction.vehicle_camera_toggle_recording]: new CockpitAction(CockpitActionsFunction.vehicle_camera_toggle_recording, 'Toggle vehicle camera recording'),
  [CockpitActionsFunction.vehicle_camera_auto_focus]: new CockpitAction(CockpitActionsFunction.vehicle_camera_auto_focus, 'Autofocus vehicle camera'),
}

export type CockpitActionCallback = () => void | Promise<void>

/**
 * Callback entry
 */
interface CallbackEntry {
  /**
   * Unique ID for that callback register
   */
  action: CockpitAction
  /**
   * Callback to be called
   */
  callback: CockpitActionCallback
  /**
   * Called when the input that ran the action is released
   */
  onRelease?: () => void
}

/**
 * Responsible for routing cockpit actions
 */
export class CockpitActionsManager {
  availableActions: { [key in CockpitActionsFunction]: CockpitAction } = { ...predefinedCockpitActions }
  actionsCallbacks: Record<string, CallbackEntry> = {}

  registerNewAction = (action: CockpitAction): void => {
    this.availableActions[action.id] = action
  }

  unregisterAction = (id: CockpitActionsFunction): void => {
    delete this.availableActions[id]
  }

  registerActionCallback = (action: CockpitAction, callback: CockpitActionCallback, onRelease?: () => void): string => {
    this.actionsCallbacks[action.id] = { action, callback, onRelease }
    return action.id
  }

  unregisterActionCallback = (id: string): void => {
    delete this.actionsCallbacks[id]
  }

  executeActionCallback = (id: string, onError?: (error: unknown) => void): void => {
    const callbackEntry = this.actionsCallbacks[id]
    if (!callbackEntry) {
      console.error(`Callback for action ${id} not found.`)
      return
    }

    console.debug(`Executing action callback for action ${id}.`)
    const handleError = (error: unknown): void => {
      if (onError) onError(error)
      else console.error(`Error executing action callback for action ${id}.`, error)
    }
    try {
      void Promise.resolve(callbackEntry.callback()).catch(handleError)
    } catch (error) {
      handleError(error)
    }
  }

  releaseActionCallback = (id: string): void => {
    this.actionsCallbacks[id]?.onRelease?.()
  }
}

export const cockpitActionsManager = new CockpitActionsManager()

export const registerNewAction = (action: CockpitAction): void => {
  cockpitActionsManager.registerNewAction(action)
  console.debug(`Registered new action ${action.name} with id (${action.id}).`)
}

export const deleteAction = (id: CockpitActionsFunction): void => {
  cockpitActionsManager.unregisterAction(id)
  console.debug(`Unregistered action with id (${id}).`)
}

/**
 * Register the callback an action runs, replacing the one it had
 * @param {CockpitAction} action The action to register the callback for
 * @param {CockpitActionCallback} callback Called when the action is executed
 * @param {() => void} onRelease Called when the button or key that executed the action is released
 * @returns {string} The id to unregister the callback with
 */
export const registerActionCallback = (
  action: CockpitAction,
  callback: CockpitActionCallback,
  onRelease?: () => void
): string => {
  return cockpitActionsManager.registerActionCallback(action, callback, onRelease)
}

export const unregisterActionCallback = (id: string): void => {
  cockpitActionsManager.unregisterActionCallback(id)
}

export const executeActionCallback = (id: string, onError?: (error: unknown) => void): void => {
  cockpitActionsManager.executeActionCallback(id, onError)
}

/**
 * Tell an action that the button or key that executed it was released, which most actions ignore
 * @param {string} id The id of the action
 */
export const releaseActionCallback = (id: string): void => {
  cockpitActionsManager.releaseActionCallback(id)
}

export const availableCockpitActions = cockpitActionsManager.availableActions

/**
 * Get the name to show for an action taken from a joystick mapping, which stores the whole action and thus a name that
 * was current when the button was mapped
 * @param {Pick<ProtocolAction, 'id' | 'name'>} action - The action as it is stored in the mapping
 * @returns {string} The name of the registered action with that id, falling back to the stored one when there is none
 */
export const actionDisplayName = (action: Pick<ProtocolAction, 'id' | 'name'>): string => {
  return availableCockpitActions[action.id as CockpitActionsFunction]?.name ?? action.name
}
