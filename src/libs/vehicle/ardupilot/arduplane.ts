import type { Package } from '@/libs/connection/m2r/messages/mavlink2rest'
import { MAVLinkType, MavModeFlag } from '@/libs/connection/m2r/messages/mavlink2rest-enum'
import type { Message } from '@/libs/connection/m2r/messages/mavlink2rest-message'
import * as arduplane_metadata from '@/libs/vehicle/ardupilot/ParameterRepository/Plane-4.3/apm.pdef.json'

import * as Vehicle from '../vehicle'
import { ArduPilotVehicle } from './ardupilot'
import { PlaneMode as CustomMode } from './types/modes'

export { CustomMode }

const vtolOnlyModes = [
  CustomMode.QSTABILIZE,
  CustomMode.QHOVER,
  CustomMode.QLOITER,
  CustomMode.QLAND,
  CustomMode.QRTL,
  CustomMode.QAUTOTUNE,
  CustomMode.QACRO,
  CustomMode.LOITER_ALT_QLAND,
]

/**
 * ArduPlane vehicle
 */
export class ArduPlane extends ArduPilotVehicle<CustomMode> {
  _mode: CustomMode = CustomMode.PRE_FLIGHT
  _metadata = arduplane_metadata
  // A quadplane reports MAV_TYPE_FIXED_WING unless Q_MAV_TYPE says otherwise, so whether it is one is read from
  // Q_ENABLE. Unknown until that answer arrives.
  _isVtol: boolean | undefined = undefined
  _vtolRequested = false

  /**
   * Create ArduPlane vehicle
   * @param {number} system_id
   */
  constructor(system_id: number) {
    super(Vehicle.Type.Plane, system_id, CustomMode)
    // Every Q_ENABLE answer counts, whether asked for on connect, on reconnect or by the parameter editor.
    this.onParameter.add(([parameter]) => {
      if (parameter?.name !== 'Q_ENABLE') return
      const isVtol = parameter.value > 0
      if (isVtol === this._isVtol) return
      this._isVtol = isVtol
      // The modes on offer depend on the answer.
      this.onMode.emit()
    })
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
    const unavailable: CustomMode[] =
      this._isVtol === undefined ? [] : this._isVtol ? [CustomMode.AUTOLAND] : vtolOnlyModes
    Object.entries(CustomMode)
      .filter(([key, value]) => isNaN(Number(key)) && !unavailable.includes(value as CustomMode))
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
    const isVtol = this._isVtol ?? (await this.readIsVtol())
    try {
      await this.setMode(isVtol ? CustomMode.QLAND : CustomMode.AUTOLAND)
    } catch {
      // The mode command fails both when the vehicle refuses it and when its answer is lost on the link, so this only
      // says what is known and what to check, rather than protocol codes.
      const reason = isVtol
        ? 'The vehicle did not confirm Q-Land. Check the flight mode before trying again.'
        : 'The vehicle did not confirm Autoland, which needs ArduPlane 4.6 and a takeoff it saw in flight. Check the vehicle messages for the reason.'
      throw new Error(reason)
    }
  }

  /**
   * Reads whether the plane is a quadplane from Q_ENABLE, which firmware built without quadplane support never answers.
   * @returns {Promise<boolean | undefined>} Whether it is a VTOL, or undefined when the vehicle did not say
   */
  async readIsVtol(): Promise<boolean | undefined> {
    await this.requestParameterValue('Q_ENABLE')
    return this._isVtol
  }

  /**
   * Deal with MAVLink messages necessary for vehicles of type plane
   * @param {Package} mavlink
   */
  onMAVLinkPackage(mavlink: Package): void {
    switch (mavlink.message.type) {
      case MAVLinkType.HEARTBEAT: {
        const heartbeat = mavlink.message as Message.Heartbeat
        if (!this._vtolRequested) {
          this._vtolRequested = true
          this.readIsVtol()
        }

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
