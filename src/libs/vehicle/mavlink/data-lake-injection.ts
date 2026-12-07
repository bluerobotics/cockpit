import { createDataLakeVariable, getDataLakeVariableInfo, setDataLakeVariableData } from '@/libs/actions/data-lake'
import type { Package } from '@/libs/connection/m2r/messages/mavlink2rest'
import { MavAutopilot, MAVLinkType, MavModeFlag, MavType } from '@/libs/connection/m2r/messages/mavlink2rest-enum'
import type { Message } from '@/libs/connection/m2r/messages/mavlink2rest-message'
import { getVehicleTypeFromMavType } from '@/libs/vehicle/ardupilot/common'
import mavlinkDefinition from '@/libs/vehicle/mavlink/mavlink-definition'
import type { DataLakeVariable } from '@/types/data-lake'

import { flattenData } from '../common/data-flattener'

// A secondary link's message body is remote JSON, and the variable picker splices a chosen id straight into an
// expression that gets evaluated, so an id is only minted when it holds what a MAVLink path can hold.
const validVariableIdRegex = /^[\w/=.-]+$/

const setVariable = (id: string, name: string, value: string | number, getUnit?: () => string | undefined): void => {
  if (!validVariableIdRegex.test(id)) return

  if (getDataLakeVariableInfo(id) === undefined) {
    createDataLakeVariable({
      id,
      name,
      type: typeof value === 'string' ? 'string' : 'number',
      unit: getUnit?.(),
      source: 'MAVLink',
    })
  }
  setDataLakeVariableData(id, value)
}

const vehicleInfoVariables = {
  type: {
    name: 'Vehicle Type',
    type: 'string',
    description: 'The autopilot type of the vehicle (e.g. "copter", "sub", or "Unknown").',
  },
  firmware_type: {
    name: 'Firmware Type',
    type: 'string',
    description: 'The autopilot firmware family (e.g. "ArduPilot", "PX4", "Unknown").',
  },
  firmware_version: {
    name: 'Firmware Version',
    type: 'string',
    description: 'The autopilot firmware version (major.minor.patch, e.g. "4.5.7").',
  },
  armed: { name: 'Armed', type: 'boolean', description: 'The vehicle armed state.' },
} as const satisfies Record<string, Pick<DataLakeVariable, 'name' | 'type' | 'description'>>

const firmwareFamilyNames: Partial<Record<MavAutopilot, string>> = {
  [MavAutopilot.MAV_AUTOPILOT_ARDUPILOTMEGA]: 'ArduPilot',
  [MavAutopilot.MAV_AUTOPILOT_PX4]: 'PX4',
}

const setVehicleInfoVariable = (
  systemId: number,
  key: keyof typeof vehicleInfoVariables,
  value: string | boolean,
  writeLegacy: boolean
): void => {
  const { name, type, description } = vehicleInfoVariables[key]
  const id = `vehicle/${systemId}/${key}`
  if (getDataLakeVariableInfo(id) === undefined) {
    createDataLakeVariable({
      id,
      name: `${name} (MAVLink / System: ${systemId})`,
      type,
      description,
      source: 'MAVLink',
    })
  }
  setDataLakeVariableData(id, value)

  if (writeLegacy) {
    const legacyId = `vehicle/${key}`
    if (getDataLakeVariableInfo(legacyId) === undefined) {
      createDataLakeVariable({ id: legacyId, name, type, description, source: 'MAVLink' })
    }
    setDataLakeVariableData(legacyId, value)
  }
}

/**
 * Expose what a vehicle's autopilot reports about itself under `vehicle/<system id>/...`, so each vehicle
 * Cockpit receives from gets its own set.
 * @param {Package} mavlinkPackage The package to take the vehicle's info from
 * @param {boolean} writeLegacy Whether to also write the unprefixed `vehicle/<key>` variables
 * @returns {void}
 */
const injectVehicleInfoIntoDataLake = (mavlinkPackage: Package, writeLegacy: boolean): void => {
  const { system_id: systemId, component_id: componentId } = mavlinkPackage.header
  if (
    componentId !== 1 ||
    typeof systemId !== 'number' ||
    !Number.isInteger(systemId) ||
    systemId < 1 ||
    systemId > 255
  ) {
    return
  }

  if (mavlinkPackage.message.type === MAVLinkType.HEARTBEAT) {
    const { autopilot, mavtype, base_mode } = mavlinkPackage.message as Message.Heartbeat
    if (autopilot?.type === MavAutopilot.MAV_AUTOPILOT_INVALID || mavtype?.type === MavType.MAV_TYPE_GCS) return

    if (autopilot?.type !== undefined) {
      const firmwareFamily = Object.prototype.hasOwnProperty.call(firmwareFamilyNames, autopilot.type)
        ? firmwareFamilyNames[autopilot.type]
        : undefined
      setVehicleInfoVariable(systemId, 'firmware_type', firmwareFamily ?? 'Unknown', writeLegacy)
    }
    if (mavtype?.type !== undefined) {
      setVehicleInfoVariable(systemId, 'type', getVehicleTypeFromMavType(mavtype.type) ?? 'Unknown', writeLegacy)
    }
    if (typeof base_mode?.bits === 'number') {
      const isArmed = Boolean(base_mode.bits & MavModeFlag.MAV_MODE_FLAG_SAFETY_ARMED)
      setVehicleInfoVariable(systemId, 'armed', isArmed, writeLegacy)
    }
  } else if (mavlinkPackage.message.type === MAVLinkType.AUTOPILOT_VERSION) {
    const version = (mavlinkPackage.message as Message.AutopilotVersion).flight_sw_version
    if (typeof version !== 'number') return
    const [major, minor, patch] = [(version >> 24) & 0xff, (version >> 16) & 0xff, (version >> 8) & 0xff]
    setVehicleInfoVariable(systemId, 'firmware_version', `${major}.${minor}.${patch}`, writeLegacy)
  }
}

/**
 * Inject variable(s) from a MAVLink package into the DataLake, under
 * `/mavlink/<system id>/<component id>/<message>/<field>`.
 * @param {Package} mavlinkPackage The package to take the variables from
 * @param {number} [legacyVariablesSystemId] System that also gets the legacy, unprefixed variable names (e.g.
 * 'ATTITUDE/roll'), for its component 1 only. Omit to create the prefixed variables alone.
 * @returns {void}
 */
export const injectMavlinkPackageIntoDataLake = (mavlinkPackage: Package, legacyVariablesSystemId?: number): void => {
  const messageType = mavlinkPackage.message.type
  const { system_id: messageSystemId, component_id: messageComponentId } = mavlinkPackage.header
  const prefix = `/mavlink/${messageSystemId}/${messageComponentId}`
  const suffix = `(MAVLink / System: ${messageSystemId} / Component: ${messageComponentId})`
  const shouldCreateLegacyVariables =
    legacyVariablesSystemId !== undefined && legacyVariablesSystemId === messageSystemId && messageComponentId === 1

  injectVehicleInfoIntoDataLake(mavlinkPackage, shouldCreateLegacyVariables)

  // Inject variables from the MAVLink messages into the DataLake
  if (['NAMED_VALUE_FLOAT', 'NAMED_VALUE_INT'].includes(messageType)) {
    // Special handling for NAMED_VALUE_FLOAT/NAMED_VALUE_INT messages
    const name = `${(mavlinkPackage.message.name as string[]).join('').replace(/\0/g, '')}`
    setVariable(`${prefix}/${messageType}/${name}`, `${name} ${suffix}`, mavlinkPackage.message.value)

    if (shouldCreateLegacyVariables) {
      // Create duplicated variables for legacy purposes (that was how they were stored in the old generic-variables system)
      setVariable(name, `(Legacy) ${name}`, mavlinkPackage.message.value)
    }
  } else {
    // For all other messages, use the flattener
    flattenData(mavlinkPackage.message).forEach(({ path, field, value }) => {
      if (typeof value !== 'string' && typeof value !== 'number') return

      // Looking the unit up walks the whole dialect, so it only happens where a variable is
      // created, never on the messages that follow.
      const getUnit = (): string | undefined => mavlinkDefinition.messageField(messageType, field)?.units

      if (shouldCreateLegacyVariables) {
        // Create the variable in the old style path for legacy purposes (that was how they were stored in the old generic-variables system)
        setVariable(path, `(Legacy) ${path}`, value, getUnit)
      }

      // Create the variable in the new style path
      setVariable(`${prefix}/${path}`, `${path} ${suffix}`, value, getUnit)
    })
  }
}
