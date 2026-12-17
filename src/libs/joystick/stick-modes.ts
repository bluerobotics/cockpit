import { t } from 'ttag'

import {
  cockpitStandardToProtocols,
  defaultBoatMappingHash,
  defaultMavMappingHash,
  defaultRovMappingHash,
} from '@/assets/joystick-profiles'
import {
  getDataLakeVariableInfo,
  listenToDataLakeVariablesInfoChanges,
  updateDataLakeVariableInfo,
} from '@/libs/actions/data-lake'
import { otherAvailableActions } from '@/libs/joystick/protocols/other'
import { joystickAxisConfig, joystickInputAxes } from '@/libs/joystick/protocols/predefined-resources'
import { Type as VehicleType } from '@/libs/vehicle/vehicle'
import { type JoystickAxisActionCorrespondency, type ProtocolAction, JoystickAxis } from '@/types/joystick'

/**
 * The stick layouts that RC transmitters, QGroundControl and other ground stations call "modes".
 */
export enum StickMode {
  Mode1 = 1,
  Mode2 = 2,
  Mode3 = 3,
  Mode4 = 4,
}

const stickFunctions = ['axis_x', 'axis_y', 'axis_z', 'axis_r'] as const

type StickFunction = (typeof stickFunctions)[number]

type AxisFunction = keyof typeof joystickInputAxes

const rcNames: Record<StickFunction, string> = {
  axis_x: 'Pitch',
  axis_y: 'Roll',
  axis_z: 'Throttle',
  axis_r: 'Yaw',
}

// Each layout lists the function on the left horizontal, left vertical, right horizontal and right vertical stick
// axis, which is the order Cockpit numbers them in as A0 to A3.
const stickModeLayouts: Record<StickMode, StickFunction[]> = {
  [StickMode.Mode1]: ['axis_r', 'axis_x', 'axis_y', 'axis_z'],
  [StickMode.Mode2]: ['axis_r', 'axis_z', 'axis_y', 'axis_x'],
  [StickMode.Mode3]: ['axis_y', 'axis_x', 'axis_r', 'axis_z'],
  [StickMode.Mode4]: ['axis_y', 'axis_z', 'axis_r', 'axis_x'],
}

export const stickModes = [StickMode.Mode1, StickMode.Mode2, StickMode.Mode3, StickMode.Mode4]

/**
 * The axes each physical stick is made of, in the order the layouts above are written in.
 */
export const stickAxes = [
  { name: 'Left', horizontal: JoystickAxis.A0, vertical: JoystickAxis.A1 },
  { name: 'Right', horizontal: JoystickAxis.A2, vertical: JoystickAxis.A3 },
]

const stickSlots = stickAxes.flatMap((stick) => [stick.horizontal, stick.vertical])

// A gamepad's vertical stick axes read negative when pushed up, so they hold an inverted range on every mapping
// Cockpit ships. Only used for an axis that is not flying a stick function today, whose range says nothing about
// how the stick reads.
const invertedByDefault = [JoystickAxis.A1, JoystickAxis.A3]

const defaultProfileHashes: Partial<Record<VehicleType, string>> = {
  [VehicleType.Sub]: defaultRovMappingHash,
  [VehicleType.Copter]: defaultMavMappingHash,
  [VehicleType.Rover]: defaultBoatMappingHash,
}

// Span to fall back to with no vehicle to read one from. A sub and a drone take MANUAL_CONTROL.z as 0 to 1000 with 500
// at rest, so the throttle is the one that cannot be symmetric: centering the stick would command full descend.
const offlineFunctionSpans: Record<StickFunction, [number, number]> = {
  axis_x: [-1000, 1000],
  axis_y: [-1000, 1000],
  axis_z: [0, 1000],
  axis_r: [-1000, 1000],
}

const functionOf = (action?: ProtocolAction): StickFunction | undefined =>
  stickFunctions.find((stickFunction) => joystickInputAxes[stickFunction].id === action?.id)

const spanOf = (axis: JoystickAxisActionCorrespondency[number]): [number, number] => [
  Math.min(axis.min, axis.max),
  Math.max(axis.min, axis.max),
]

// The span a function carries belongs to the vehicle reading it rather than to the function: a boat throttle spans the
// full range so it can reverse where a sub's spans 0 to 1000. The shipped profiles already record that, so read it from
// them instead of restating it here.
const defaultSpan = (stickFunction: StickFunction, vehicleType?: VehicleType): [number, number] => {
  const hash = vehicleType === undefined ? undefined : defaultProfileHashes[vehicleType]
  const profile = cockpitStandardToProtocols.find((mapping) => mapping.hash === hash)
  const source = Object.values(profile?.axesCorrespondencies ?? {}).find(
    (axis) => functionOf(axis.action) === stickFunction
  )
  return source === undefined ? offlineFunctionSpans[stickFunction] : spanOf(source)
}

/**
 * Reads the RC name of a stick function, for the four axis functions an RC mode is defined over.
 * @param {ProtocolAction} action - Action assigned to a stick axis.
 * @returns {string | undefined} 'Pitch', 'Roll', 'Throttle' or 'Yaw', or undefined for anything else.
 */
export const rcFunctionName = (action?: ProtocolAction): string | undefined => {
  const stickFunction = functionOf(action)
  return stickFunction === undefined ? undefined : rcNames[stickFunction]
}

/**
 * A motion of the vehicle along or about one of its own axes, positive forward, right, up and turning right. A plane
 * is flown by attitude and engine power instead: pitch is positive nose down, as the stick pushed forward commands it,
 * roll is positive right wing down, and throttle is positive for more power.
 */
export type VehicleMotion = 'surge' | 'sway' | 'heave' | 'yaw' | 'pitch' | 'roll' | 'throttle'

const motionNames: Record<VehicleMotion, string> = {
  surge: 'Forward/back',
  sway: 'Left/right',
  heave: 'Up/down',
  yaw: 'Turn left/right',
  pitch: t`Pitch down/up`,
  roll: t`Roll left/right`,
  throttle: t`Throttle`,
}

// Each firmware reads the manual-control axes its own way, so the same stick drives a different motion on each
// vehicle. Taken from the handlers themselves: ArduSub/joystick.cpp, Rover/GCS_MAVLink_Rover.cpp,
// ArduCopter/GCS_MAVLink_Copter.cpp and ArduPlane/GCS_MAVLink_Plane.cpp. A rover only reads two of the six, so
// the other four do nothing on a boat.
const vehicleMotions: Partial<Record<VehicleType, Partial<Record<AxisFunction, VehicleMotion>>>> = {
  [VehicleType.Sub]: {
    axis_x: 'surge',
    axis_y: 'sway',
    axis_z: 'heave',
    axis_r: 'yaw',
    axis_s: 'pitch',
    axis_t: 'roll',
  },
  [VehicleType.Copter]: { axis_x: 'surge', axis_y: 'sway', axis_z: 'heave', axis_r: 'yaw' },
  [VehicleType.Rover]: { axis_y: 'yaw', axis_z: 'surge' },
  [VehicleType.Plane]: { axis_x: 'pitch', axis_y: 'roll', axis_z: 'throttle', axis_r: 'yaw' },
}

/**
 * Tells whether Cockpit knows how a vehicle reads the manual-control axes, and so can name the motions they command.
 * @param {VehicleType} vehicleType - Vehicle to check.
 * @returns {boolean} True when that vehicle has motion names for the stick functions.
 */
export const hasVehicleMotionNames = (vehicleType?: VehicleType): boolean =>
  vehicleType !== undefined && vehicleMotions[vehicleType] !== undefined

/**
 * Lists the motions the sticks can command on a given vehicle.
 * @param {VehicleType} vehicleType - Vehicle to list them for.
 * @returns {VehicleMotion[]} Its motions, or none when Cockpit does not know its manual-control handling.
 */
export const vehicleMotionsOf = (vehicleType?: VehicleType): VehicleMotion[] =>
  stickFunctions
    .map((stickFunction) => (vehicleType === undefined ? undefined : vehicleMotions[vehicleType]?.[stickFunction]))
    .filter((motion): motion is VehicleMotion => motion !== undefined)

/**
 * Reads the motion a stick function commands on a given vehicle.
 * @param {ProtocolAction} action - Action assigned to a stick axis.
 * @param {VehicleType} vehicleType - Vehicle the action would be flying.
 * @returns {VehicleMotion | undefined} The motion it commands, or undefined when the action is not a stick function,
 * the vehicle ignores it, or the vehicle is not one Cockpit knows the manual-control handling of.
 */
export const vehicleMotion = (action?: ProtocolAction, vehicleType?: VehicleType): VehicleMotion | undefined => {
  const stickFunction = functionOf(action)
  if (stickFunction === undefined || vehicleType === undefined) return undefined
  return vehicleMotions[vehicleType]?.[stickFunction]
}

/**
 * Reads the motion a stick function commands on a given vehicle, rather than the RC name of the function itself.
 * @param {ProtocolAction} action - Action assigned to a stick axis.
 * @param {VehicleType} vehicleType - Vehicle the action would be flying.
 * @returns {string | undefined} The motion it commands, 'Not used' when that vehicle ignores the axis, or undefined
 * when the action is not a stick function or the vehicle is not one Cockpit knows the manual-control handling of.
 */
export const vehicleMotionName = (action?: ProtocolAction, vehicleType?: VehicleType): string | undefined => {
  if (functionOf(action) === undefined || !hasVehicleMotionNames(vehicleType)) return undefined
  const motion = vehicleMotion(action, vehicleType)
  return motion === undefined ? 'Not used' : motionNames[motion]
}

const isGeneratedAxisName = (currentName: string, baseName: string): boolean =>
  currentName === baseName || Object.values(motionNames).some((motion) => currentName === `${motion} (${baseName})`)

const renameDataLakeVariable = (id: string, baseName: string, motionName?: string): void => {
  const variable = getDataLakeVariableInfo(id)
  if (!variable || !isGeneratedAxisName(variable.name, baseName)) return

  const name = motionName === undefined ? baseName : `${motionName} (${baseName})`
  if (variable.name !== name) {
    updateDataLakeVariableInfo({ ...variable, name })
  }
}

let appliedVehicleType: VehicleType | undefined
let axisRenameListenerRegistered = false

/**
 * Renames the `inputs/mavlink/axis-*` and `outputs/mavlink/axis-*` data-lake variables to include the motion each axis
 * commands on the given vehicle, or reverts them to their generic axis name when the vehicle does not use the axis.
 * @param {VehicleType} vehicleType - Connected vehicle type, if known.
 */
export const renameJoystickAxisVariables = (vehicleType?: VehicleType): void => {
  appliedVehicleType = vehicleType
  if (!axisRenameListenerRegistered) {
    axisRenameListenerRegistered = true
    // Saving any transforming function rebuilds the output variables from their stored generic names, so reapply.
    listenToDataLakeVariablesInfoChanges(() => renameJoystickAxisVariables(appliedVehicleType))
  }

  for (const axis of joystickAxisConfig) {
    const motion = vehicleType === undefined ? undefined : vehicleMotions[vehicleType]?.[axis.key]
    const motionName = motion === undefined ? undefined : motionNames[motion]
    renameDataLakeVariable(axis.inputId, axis.name, motionName)
    renameDataLakeVariable(axis.outputId, `${axis.name} Output`, motionName)
  }
}

/**
 * Reads which way a deflection of an axis drives the vehicle, through the range the axis is mapped to.
 * @param {JoystickAxisActionCorrespondency[number]} axis - Correspondency of the deflected axis.
 * @param {number} deflection - Reading of the axis, from -1 to +1.
 * @returns {number} 1 for the positive direction of its motion, -1 for the opposite one, or 0 at rest.
 */
export const motionDirection = (axis: JoystickAxisActionCorrespondency[number], deflection: number): number =>
  Math.sign(deflection * (axis.max - axis.min))

/**
 * Reads which RC mode the four stick axes of a mapping are laid out as.
 * @param {JoystickAxisActionCorrespondency} axes - Axis correspondencies to read.
 * @returns {StickMode | null} The mode that matches, or null when the layout is a custom one.
 */
export const detectStickMode = (axes: JoystickAxisActionCorrespondency): StickMode | null => {
  const current = stickSlots.map((slot) => functionOf(axes[slot]?.action))
  const match = Object.entries(stickModeLayouts).find(([, layout]) =>
    layout.every((stickFunction, index) => stickFunction === current[index])
  )
  return match === undefined ? null : (Number(match[0]) as StickMode)
}

/**
 * Lays the four stick functions out as the given RC mode, leaving every axis that flies none of them alone.
 *
 * The value range travels with the function, since it is what the vehicle expects of it (an ArduSub throttle spans 0
 * to 1000 where the other three span -1000 to 1000), while the inversion stays with the physical axis, since it is
 * how that stick reads. A function no axis holds today takes the range the vehicle's own default profile gives it.
 * @param {JoystickAxisActionCorrespondency} axes - Axis correspondencies to lay out.
 * @param {StickMode} mode - Mode to lay them out as.
 * @param {VehicleType} vehicleType - Vehicle the layout will be flying, for the ranges no axis carries yet.
 * @returns {JoystickAxisActionCorrespondency} A new correspondency map with the four stick axes reassigned.
 */
export const remapToStickMode = (
  axes: JoystickAxisActionCorrespondency,
  mode: StickMode,
  vehicleType?: VehicleType
): JoystickAxisActionCorrespondency => {
  const remapped = { ...axes }
  const slots = Object.keys(axes).map(Number) as JoystickAxis[]

  // A function parked on a trigger or an extra axis is about to be written onto a stick as well, and the controller
  // store settles that duplicate by unmapping the older entry behind a warning dialog, so clear it here instead.
  slots
    .filter((slot) => !stickSlots.includes(slot) && functionOf(axes[slot]?.action) !== undefined)
    .forEach((slot) => {
      remapped[slot] = { ...axes[slot], action: otherAvailableActions.no_function }
    })

  stickModeLayouts[mode].forEach((stickFunction, index) => {
    const slot = stickSlots[index]
    const source = slots.map((s) => axes[s]).find((axis) => functionOf(axis?.action) === stickFunction)
    const [low, high] = source === undefined ? defaultSpan(stickFunction, vehicleType) : spanOf(source)

    const target = axes[slot]
    const holdsAStick = functionOf(target?.action) !== undefined
    const inverted = holdsAStick ? target.min > target.max : invertedByDefault.includes(slot)

    remapped[slot] = {
      action: joystickInputAxes[stickFunction],
      min: inverted ? high : low,
      max: inverted ? low : high,
    }
  })

  return remapped
}
