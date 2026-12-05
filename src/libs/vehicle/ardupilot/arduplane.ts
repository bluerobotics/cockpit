import type { Package } from '@/libs/connection/m2r/messages/mavlink2rest'
import { MAVLinkType, MavModeFlag } from '@/libs/connection/m2r/messages/mavlink2rest-enum'
import type { Message } from '@/libs/connection/m2r/messages/mavlink2rest-message'
import * as arduplane_metadata from '@/libs/vehicle/ardupilot/ParameterRepository/Plane-4.3/apm.pdef.json'

import * as Vehicle from '../vehicle'
import { ArduPilotVehicle } from './ardupilot'
import { PlaneMode as CustomMode } from './types/modes'

export { CustomMode }

/**
 * ArduPlane vehicle
 */
export class ArduPlane extends ArduPilotVehicle<CustomMode> {
  _mode: CustomMode = CustomMode.PRE_FLIGHT
  _metadata = arduplane_metadata
  // A quadplane reports a VTOL type and can come down on its lift motors; any other plane needs a runway.
  _isVtol = false

  /**
   * Create ArduPlane vehicle
   * @param {number} system_id
   */
  constructor(system_id: number) {
    super(Vehicle.Type.Plane, system_id, CustomMode)
  }

  /**
   * Get vehicle flight mode
   * @returns {CustomMode}
   */
  mode(): CustomMode {
    return this._mode
  }

  /**
   * Get a list of available modes
   * @returns {Map<string, CustomMode>}
   */
  modesAvailable(): Map<string, CustomMode> {
    const modeMap = new Map()
    Object.entries(CustomMode)
      .filter(([key]) => isNaN(Number(key)))
      .forEach(([key, value]) => {
        modeMap.set(key, value)
      })
    return modeMap
  }

  /**
   * Land, which a plane does without a LAND mode: a VTOL comes down vertically on its lift motors, and a fixed-wing
   * flies itself back to land along the direction it took off in.
   * @returns {Promise<void>}
   */
  async land(): Promise<void> {
    try {
      await this.setMode(this._isVtol ? CustomMode.QLAND : CustomMode.AUTOLAND)
    } catch {
      // The mode command fails both when the vehicle refuses it and when its answer is lost on the link, so this only
      // says what is known and what to check, rather than protocol codes.
      const reason = this._isVtol
        ? 'The vehicle did not confirm Q-Land. Check the flight mode before trying again.'
        : 'The vehicle did not confirm Autoland, which needs ArduPlane 4.6. Check the flight mode before trying again.'
      throw new Error(reason)
    }
  }

  /**
   * Deal with MAVLink messages necessary for vehicles of type plane
   * @param {Package} mavlink
   */
  onMAVLinkPackage(mavlink: Package): void {
    switch (mavlink.message.type) {
      case MAVLinkType.HEARTBEAT: {
        const heartbeat = mavlink.message as Message.Heartbeat
        this._isVtol = heartbeat.mavtype.type.startsWith('MAV_TYPE_VTOL')

        // The special case where base_mode was not set by the vehicle
        if ((heartbeat.base_mode.bits as number) === 0) {
          this._mode = CustomMode.PRE_FLIGHT
          this.onMode.emit()
          return
        }

        // We only deal with the custom modes since this is how ArduPilot works
        if (!(heartbeat.base_mode.bits & MavModeFlag.MAV_MODE_FLAG_CUSTOM_MODE_ENABLED)) {
          console.log(`no custom: ${JSON.stringify(heartbeat.base_mode)}`)
          return
        }

        this._mode = heartbeat.custom_mode as CustomMode
        this.onMode.emit()
      }
    }
  }
}
