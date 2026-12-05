import { cockpitStandardToProtocols, defaultProtocolMappingVehicleCorrespondency } from '@/assets/joystick-profiles'
import { MavType } from '@/libs/connection/m2r/messages/mavlink2rest-enum'
import { isEqual, toPlain } from '@/libs/utils'
import type { AxisCorrespondence, JoystickProtocolActionsMapping } from '@/types/joystick'

/**
 * The joystick mapping Cockpit ships for a vehicle type.
 * @param {MavType} vehicleType - The vehicle's type
 * @returns {JoystickProtocolActionsMapping | undefined} The default mapping, or undefined when the type has none
 */
export const getDefaultMapping = (vehicleType: MavType): JoystickProtocolActionsMapping | undefined => {
  // @ts-ignore: We know that the value is a string
  const hash = defaultProtocolMappingVehicleCorrespondency[vehicleType]
  return cockpitStandardToProtocols.find((m) => m.hash === hash)
}

/**
 * Finds the vehicle-type default axis mapping for a function, wherever the default puts it.
 * @param {MavType} vehicleType - The vehicle's type
 * @param {string} actionId - The axis function id
 * @returns {AxisCorrespondence | undefined} The default correspondence, or undefined when the vehicle has none for it
 */
export const getDefaultAxisCorrespondence = (
  vehicleType: MavType,
  actionId: string
): AxisCorrespondence | undefined => {
  const defaultMapping = getDefaultMapping(vehicleType)
  if (!defaultMapping) return undefined
  return Object.values(defaultMapping.axesCorrespondencies).find((corr) => corr.action.id === actionId)
}

/** Ways an axis range can make the vehicle misbehave */
export type AxisRangeIssue = 'off-center' | 'beyond-limits'

/**
 * Compares an axis range with the default for the same function. Swapped endpoints are a user preference (like
 * reversed scrolling) and a narrower range only limits the gain, so neither is an issue.
 * @param {Pick<AxisCorrespondence, 'min' | 'max'>} range - The user's axis range
 * @param {Pick<AxisCorrespondence, 'min' | 'max'>} defaultRange - The default range for the same function
 * @returns {AxisRangeIssue[]} 'off-center' when the stick at rest commands movement, and 'beyond-limits' when the
 * range reaches values past the default ones, which the vehicle may ignore
 */
export const findAxisRangeIssues = (
  range: Pick<AxisCorrespondence, 'min' | 'max'>,
  defaultRange: Pick<AxisCorrespondence, 'min' | 'max'>
): AxisRangeIssue[] => {
  const issues: AxisRangeIssue[] = []
  if (range.min + range.max !== defaultRange.min + defaultRange.max) issues.push('off-center')
  const reachesPastLow = Math.min(range.min, range.max) < Math.min(defaultRange.min, defaultRange.max)
  const reachesPastHigh = Math.max(range.min, range.max) > Math.max(defaultRange.min, defaultRange.max)
  if (reachesPastLow || reachesPastHigh) issues.push('beyond-limits')
  return issues
}

/**
 * Which endpoints of an axis range differ from both default endpoints, so a reversed axis is not flagged.
 * @param {Pick<AxisCorrespondence, 'min' | 'max'>} range - The user's axis range
 * @param {Pick<AxisCorrespondence, 'min' | 'max'>} defaultRange - The default range for the same function
 * @returns {('min' | 'max')[]} The endpoints matching neither default endpoint
 */
export const findOffDefaultAxisEndpoints = (
  range: Pick<AxisCorrespondence, 'min' | 'max'>,
  defaultRange: Pick<AxisCorrespondence, 'min' | 'max'>
): ('min' | 'max')[] =>
  (['min', 'max'] as const).filter(
    (endpoint) => range[endpoint] !== defaultRange.min && range[endpoint] !== defaultRange.max
  )

/**
 * The mapped axes whose range is off-center against the vehicle-type default, so they move the vehicle at rest.
 * @param {JoystickProtocolActionsMapping} mapping - The joystick mapping to check
 * @param {MavType} vehicleType - The vehicle's type
 * @returns {AxisCorrespondence[]} The off-center axes, empty when none is or the vehicle type has no default
 */
export const findOffCenterAxes = (
  mapping: JoystickProtocolActionsMapping,
  vehicleType: MavType
): AxisCorrespondence[] =>
  Object.values(mapping.axesCorrespondencies).filter((correspondence) => {
    const defaultRange = getDefaultAxisCorrespondence(vehicleType, correspondence.action.id)
    return defaultRange !== undefined && findAxisRangeIssues(correspondence, defaultRange).includes('off-center')
  })

/**
 * Mappings of the vehicle types not being flown, kept under the type each one was made for.
 */
export type VehicleTypeMappings = Partial<Record<MavType, JoystickProtocolActionsMapping>>

/**
 * The mapping to fly a detected vehicle type with, and where the one in use goes.
 */
export interface VehicleTypeMappingSwitch {
  /**
   * Mapping to fly the detected type with.
   */
  mapping: JoystickProtocolActionsMapping
  /**
   * Mappings of the other vehicle types, including the one put away now.
   */
  others: VehicleTypeMappings
  /**
   * Whether the mapping in use changes, rather than being kept for the detected type.
   */
  switched: boolean
}

// The vehicle type whose shipped mapping this one still is, unedited, looking at the preferred type first.
const unchangedShippedOwner = (mapping: JoystickProtocolActionsMapping, preferred: MavType): MavType | undefined =>
  [preferred, ...(Object.keys(defaultProtocolMappingVehicleCorrespondency) as MavType[])].find((vehicleType) => {
    const shipped = getDefaultMapping(vehicleType)
    return shipped !== undefined && isEqual(toPlain(shipped), mapping)
  })

/**
 * Picks the mapping to fly a newly detected vehicle type with: the one that type was last flown with, or else its
 * default. The mapping in use is put away under the type it was made for, so each type keeps its own edits.
 * @param {JoystickProtocolActionsMapping} current - The mapping in use, as a plain copy
 * @param {MavType | undefined} currentType - The vehicle type the mapping in use was made for, when known
 * @param {MavType} detectedType - The vehicle type now connected
 * @param {VehicleTypeMappings} others - The mappings of the other vehicle types, as a plain copy
 * @returns {VehicleTypeMappingSwitch} The mapping to use and the other types' mappings
 */
export const mappingForVehicleType = (
  current: JoystickProtocolActionsMapping,
  currentType: MavType | undefined,
  detectedType: MavType,
  others: VehicleTypeMappings
): VehicleTypeMappingSwitch => {
  // A mapping kept from before Cockpit tracked its type is only put away when it is a shipped one left unedited, which
  // its default can always restore. Anything the user changed stays in use for the type now connected.
  const owner = currentType ?? unchangedShippedOwner(current, detectedType) ?? detectedType
  if (owner === detectedType) return { mapping: current, others, switched: false }

  const { [detectedType]: stored, ...rest } = others
  const remaining: VehicleTypeMappings = { ...rest, [owner]: current }
  const next = stored ?? getDefaultMapping(detectedType)
  // A type with neither a mapping of its own nor a default keeps flying the one in use.
  if (next === undefined) return { mapping: current, others: remaining, switched: false }
  return { mapping: toPlain(next), others: remaining, switched: true }
}
