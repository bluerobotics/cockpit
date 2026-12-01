import {
  cockpitStandardToProtocols,
  defaultMavMappingHash,
  defaultProtocolMappingVehicleCorrespondency,
} from '@/assets/joystick-profiles'
import { MavType } from '@/libs/connection/m2r/messages/mavlink2rest-enum'
import { OtherProtocol } from '@/libs/joystick/protocols/other'
import { toPlain } from '@/libs/utils'
import { getVehicleTypeFromMavType } from '@/libs/vehicle/ardupilot/common'
import { Type as VehicleType } from '@/libs/vehicle/vehicle'
import {
  type AxisCorrespondence,
  type JoystickButtonActionCorrespondency,
  type JoystickProtocolActionsMapping,
  CockpitModifierKeyOption,
  JoystickButton,
} from '@/types/joystick'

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
 * Mappings of the vehicle families not being flown, kept under the family each one was made for.
 */
export type VehicleFamilyMappings = Partial<Record<VehicleType, JoystickProtocolActionsMapping>>

/**
 * The vehicle family the mapping in use was made for, and the other families' mappings, as recorded on one vehicle.
 */
export interface VehicleFamilyMappingsRecord {
  /**
   * The vehicle whose settings this was recorded in, since a vehicle's settings can start from another one's copy.
   */
  vehicleId: string
  /**
   * The vehicle family the mapping in use was made for.
   */
  family: VehicleType
  /**
   * Mappings of the other vehicle families.
   */
  others: VehicleFamilyMappings
}

/**
 * The mapping to fly a detected vehicle family with, and where the one in use goes.
 */
export interface VehicleFamilyMappingSwitch {
  /**
   * Mapping to fly the detected family with.
   */
  mapping: JoystickProtocolActionsMapping
  /**
   * Mappings of the other vehicle families, including the one put away now.
   */
  others: VehicleFamilyMappings
  /**
   * Whether the mapping in use changes, rather than being kept for the detected family.
   */
  switched: boolean
}

// Frames of one firmware (a quad and a hexa, a boat and a ground rover) are flown the same way, so they share a default.
const getFamilyDefaultMapping = (family: VehicleType): JoystickProtocolActionsMapping | undefined => {
  const mavTypes = Object.keys(defaultProtocolMappingVehicleCorrespondency) as MavType[]
  const mavType = mavTypes.find((type) => getVehicleTypeFromMavType(type) === family)
  return mavType === undefined ? undefined : getDefaultMapping(mavType)
}

// Stored mappings are padded with unassigned inputs, so only what the shipped mapping defines has to match.
const matchesShipped = <T extends AxisCorrespondence | JoystickButtonActionCorrespondency[number]>(
  entries: Record<number, T>,
  shipped: Record<number, T>,
  sameSettings: (entry: T, shippedEntry: T) => boolean = () => true
): boolean =>
  Object.entries(entries).every(([input, entry]) => {
    const shippedEntry = shipped[Number(input)]
    if (shippedEntry === undefined) return entry.action.id === OtherProtocol.no_function
    return entry.action.id === shippedEntry.action.id && sameSettings(entry, shippedEntry)
  })

// The drone default armed with A and B before arming moved to Start and Select, and a mapping loaded then is unedited.
const shippedButtonLayouts = (
  shipped: JoystickProtocolActionsMapping
): JoystickProtocolActionsMapping['buttonsCorrespondencies'][] => {
  const layout = shipped.buttonsCorrespondencies
  if (shipped.hash !== defaultMavMappingHash) return [layout]
  const { regular } = layout
  const armOnFaceButtons = {
    ...regular,
    [JoystickButton.B0]: regular[JoystickButton.B8],
    [JoystickButton.B1]: regular[JoystickButton.B9],
    [JoystickButton.B8]: regular[JoystickButton.B0],
    [JoystickButton.B9]: regular[JoystickButton.B1],
  }
  return [layout, { ...layout, regular: armOnFaceButtons }]
}

const isShippedMapping = (mapping: JoystickProtocolActionsMapping, shipped: JoystickProtocolActionsMapping): boolean =>
  mapping.hash === shipped.hash &&
  matchesShipped(
    mapping.axesCorrespondencies,
    shipped.axesCorrespondencies,
    (axis, shippedAxis) => axis.min === shippedAxis.min && axis.max === shippedAxis.max
  ) &&
  shippedButtonLayouts(shipped).some((layout) =>
    Object.entries(mapping.buttonsCorrespondencies).every(([modifier, buttons]) =>
      matchesShipped(buttons, layout[modifier as CockpitModifierKeyOption] ?? {})
    )
  )

// The vehicle family whose shipped mapping this one still is, looking at the preferred family first.
const shippedOwner = (mapping: JoystickProtocolActionsMapping, preferred: VehicleType): VehicleType | undefined =>
  [preferred, ...Object.values(VehicleType)].find((family) => {
    const shipped = getFamilyDefaultMapping(family)
    return shipped !== undefined && isShippedMapping(mapping, shipped)
  })

/**
 * Picks the mapping to fly a newly detected vehicle family with: the one that family was last flown with, or else its
 * default. The mapping in use is put away under the family it was made for, so each family keeps its own edits.
 * @param {JoystickProtocolActionsMapping} current - The mapping in use, as a plain copy
 * @param {VehicleType | undefined} currentFamily - The vehicle family the mapping in use was made for, when known
 * @param {VehicleType} detectedFamily - The vehicle family now connected
 * @param {VehicleFamilyMappings} others - The mappings of the other vehicle families, as a plain copy
 * @returns {VehicleFamilyMappingSwitch} The mapping to use and the other families' mappings
 */
export const mappingForVehicleFamily = (
  current: JoystickProtocolActionsMapping,
  currentFamily: VehicleType | undefined,
  detectedFamily: VehicleType,
  others: VehicleFamilyMappings
): VehicleFamilyMappingSwitch => {
  // A mapping kept from before Cockpit tracked its family is only put away when it is a shipped one left unedited, which
  // that family's default restores. Anything the user changed stays in use for the family now connected.
  const owner = currentFamily ?? shippedOwner(current, detectedFamily) ?? detectedFamily
  if (owner === detectedFamily) return { mapping: current, others, switched: false }

  const { [detectedFamily]: stored, ...rest } = others
  const remaining: VehicleFamilyMappings = { ...rest, [owner]: current }
  const next = stored ?? getFamilyDefaultMapping(detectedFamily)
  // A family with neither a mapping of its own nor a default keeps flying the one in use.
  if (next === undefined) return { mapping: current, others: remaining, switched: false }
  return { mapping: toPlain(next), others: remaining, switched: true }
}
