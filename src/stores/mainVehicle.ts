import { useStorage, useTimestamp } from '@vueuse/core'
import { useThrottleFn } from '@vueuse/core'
import { differenceInSeconds } from 'date-fns'
import { defineStore } from 'pinia'
import { t } from 'ttag'
import { v4 as uuid } from 'uuid'
import { computed, reactive, ref, watch } from 'vue'

import { defaultGlobalAddress, defaultVehicleBatteryPack } from '@/assets/defaults'
import { useBlueOsStorage } from '@/composables/settingsSyncer'
import { useSnackbar } from '@/composables/snackbar'
import { getAllDataLakeVariablesInfo, getDataLakeVariableInfo, setDataLakeVariableData } from '@/libs/actions/data-lake'
import { createDataLakeVariable } from '@/libs/actions/data-lake'
import { altitude_setpoint } from '@/libs/altitude-slider'
import {
  counterDeltaToMbps,
  getCpusInfo,
  getCpuTempCelsius,
  getIpsInformationFromVehicle,
  getKeyDataFromCockpitVehicleStorage,
  getNetworkInfo,
  getStatus,
  getVehicleName,
  setKeyDataOnCockpitVehicleStorage,
} from '@/libs/blueos'
import * as Connection from '@/libs/connection/connection'
import { ConnectionManager } from '@/libs/connection/connection-manager'
import type { Package } from '@/libs/connection/m2r/messages/mavlink2rest'
import { MavAutopilot, MavFrame, MAVLinkType, MavType } from '@/libs/connection/m2r/messages/mavlink2rest-enum'
import type { Message } from '@/libs/connection/m2r/messages/mavlink2rest-message'
import eventTracker from '@/libs/external-telemetry/event-tracking'
import { availableCockpitActions, registerActionCallback } from '@/libs/joystick/protocols/cockpit-actions'
import {
  type UnassignedButtonFunction,
  MavlinkManualControlManager,
} from '@/libs/joystick/protocols/mavlink-manual-control'
import { canByPassCategory, EventCategory, slideToConfirm } from '@/libs/slide-to-confirm'
import type { ArduPilot } from '@/libs/vehicle/ardupilot/ardupilot'
import { CustomMode } from '@/libs/vehicle/ardupilot/ardurover'
import { getVehicleTypeFromMavType, renameModeActions } from '@/libs/vehicle/ardupilot/common'
import { type FlightModeNames, flightModeName } from '@/libs/vehicle/ardupilot/mode-names'
import { defaultMessageIntervalsOptions } from '@/libs/vehicle/mavlink/defaults'
import type { MAVLinkParameterSetData, MessageIntervalOptions } from '@/libs/vehicle/mavlink/types'
import { MAVLINK_MESSAGE_INTERVALS_STORAGE_KEY } from '@/libs/vehicle/mavlink/vehicle'
import * as Protocol from '@/libs/vehicle/protocol/protocol'
import type {
  Altitude,
  Attitude,
  BatteryChemistry,
  PageDescription,
  PowerSupply,
  StatusGPS,
  StatusText,
  VehicleConfigurationSettings,
  VehiclePayloadParameters,
  Velocity,
} from '@/libs/vehicle/types'
import { Coordinates } from '@/libs/vehicle/types'
import * as Vehicle from '@/libs/vehicle/vehicle'
import { VehicleFactory } from '@/libs/vehicle/vehicle-factory'
import { canSuggestCabledLink, createWirelessTrafficWatcher } from '@/libs/wireless-traffic-warning'
import type { FenceStorageExpansion, FenceStorageExpansionOutcome, GeoFencePlan } from '@/types/geofence'
import type { MissionLoadingCallback, Waypoint, WaypointCoordinates } from '@/types/mission'

import { useControllerStore } from './controller'
import { useMissionStore } from './mission'
/**
 * Custom parameter data description interface
 */
interface CustomParameter<T> {
  /**
   * Real data associated with the parameter
   */
  data: T

  /**
   * Indicates if the custom parameter data is enabled
   */
  enabled: boolean
}

const defaultRtcConfiguration = {
  bundlePolicy: 'max-bundle',
  iceServers: [],
} as RTCConfiguration

const { openSnackbar } = useSnackbar()

export const useMainVehicleStore = defineStore('main-vehicle', () => {
  const controllerStore = useControllerStore()
  const missionStore = useMissionStore()
  const ws_protocol = location?.protocol === 'https:' ? 'wss' : 'ws'
  const http_protocol = location?.protocol === 'https:' ? 'https' : 'http'

  const cpuLoad = ref<number>()
  const rawGlobalAddress = useStorage('cockpit-vehicle-address', defaultGlobalAddress)
  const globalAddress = computed({
    get() {
      if (rawGlobalAddress.value.includes('://')) {
        return rawGlobalAddress.value.split('://')[1]
      }
      return rawGlobalAddress.value
    },
    set(newValue) {
      rawGlobalAddress.value = newValue
    },
  })

  const defaultMAVLink2RestWebsocketURI = computed(
    () => `${ws_protocol}://${globalAddress.value}/mavlink2rest/ws/mavlink`
  )
  const defaultMAVLink2RestHttpURI = computed(() => `${http_protocol}://${globalAddress.value}/mavlink2rest/v1/mavlink`)
  const defaultWebRTCSignallingURI = computed(() => `${ws_protocol}://${globalAddress.value}:6021/`)
  const customMAVLink2RestWebsocketURI = useStorage('cockpit-vehicle-custom-main-connection-uri', {
    data: defaultMAVLink2RestWebsocketURI.value,
    enabled: false,
  } as CustomParameter<string>)
  const customWebRTCSignallingURI = useStorage('cockpit-vehicle-custom-webrtc-signalling-uri', {
    data: defaultWebRTCSignallingURI.value,
    enabled: false,
  } as CustomParameter<string>)
  const customWebRTCConfiguration = useBlueOsStorage('cockpit-custom-rtc-config', {
    data: defaultRtcConfiguration,
    enabled: false,
  })

  const currentlyConnectedVehicleId = ref<string | undefined>()

  const lastHeartbeat = ref<Date>()

  /**
   * Set to true the first time {@link isVehicleOnline} becomes true in this app session, and not reset
   * until a full page reload. Used to distinguish "never had a link" from "had a link, now lost".
   */
  const hasVehicleBeenOnlineThisSession = ref(false)
  const firmwareType = ref<MavAutopilot>()
  const vehicleType = ref<MavType>()
  const subFrameConfig = ref<number>()
  // Machine-local, since it describes what this computer last flew rather than a setting of any one vehicle.
  const lastConnectedVehicleType = useStorage<MavType | null>('cockpit-last-connected-vehicle-type', null)
  const altitude: Altitude = reactive({} as Altitude)
  const attitude: Attitude = reactive({} as Attitude)
  const coordinates: Coordinates = reactive({} as Coordinates)
  const powerSupply: PowerSupply = reactive({} as PowerSupply)
  const instantaneousWatts = ref<number | undefined>(undefined)
  const velocity: Velocity = reactive({} as Velocity)
  const mainVehicle = ref<ArduPilot | undefined>(undefined)
  const isArmed = ref<boolean | undefined>(undefined)
  const flying = ref<boolean | undefined>(undefined)
  const icon = ref<string | undefined>(undefined)
  const configurationPages = ref<PageDescription[]>([])
  const timeNow = useTimestamp({ interval: 100 })
  const statusText: StatusText = reactive({} as StatusText)
  const statusGPS: StatusGPS = reactive({} as StatusGPS)
  const vehicleArmingTime = ref<Date | undefined>(undefined)
  const currentVehicleName = ref<string | undefined>(undefined)
  const vehiclePositionMaxSampleRate = useStorage('cockpit-vehicle-position-max-sampling-ms', 200) // Limits the frequency of vehicle position updates
  const reachedMissionItemSequences = ref<number[]>([])
  const currentMissionSeq = ref<number | undefined>(undefined)
  const capabilities = ref<number | undefined>(undefined)

  const markMissionItemAsReached = (sequence: number): void => {
    if (reachedMissionItemSequences.value.includes(sequence)) return
    reachedMissionItemSequences.value = [...reachedMissionItemSequences.value, sequence]
  }

  const clearReachedMissionItems = (): void => {
    reachedMissionItemSequences.value = []
  }

  const defaultVehiclePayload: VehiclePayloadParameters = {
    extraPayloadKg: 0,
    batteryCapacity: defaultVehicleBatteryPack[vehicleType.value || MavType.MAV_TYPE_GENERIC],
    batteryChemistry: 'li-ion' as BatteryChemistry,
    hasHighDragSensor: false,
  }

  const vehiclePayloadParameters = useBlueOsStorage<VehiclePayloadParameters>(
    'cockpit-vehicle-payload',
    defaultVehiclePayload
  )

  const mode = ref<string | undefined>(undefined)
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const modes = ref<Map<string, any>>()

  const customFlightModeNames = useBlueOsStorage<FlightModeNames>('cockpit-custom-flight-mode-names', {})

  // The joystick mode actions are registered once at startup, so they have to be renamed when the names change
  watch(customFlightModeNames, (names) => renameModeActions(names), { deep: true, immediate: true })

  const ardupilotVehicleType = computed(() =>
    vehicleType.value === undefined ? undefined : getVehicleTypeFromMavType(vehicleType.value)
  )

  /**
   * Name to show the user for one of the modes of the connected vehicle
   * @param {string} modeName - Mode name as reported by the vehicle, e.g. 'ALT_HOLD'
   * @returns {string} The name chosen by the user, the ArduPilot one, or the mode name itself
   */
  function flightModeDisplayName(modeName: string): string {
    return flightModeName(modeName, ardupilotVehicleType.value, customFlightModeNames.value)
  }

  // Store custom message intervals in BlueOS storage
  const mavlinkMessageIntervalOptions = useBlueOsStorage(
    MAVLINK_MESSAGE_INTERVALS_STORAGE_KEY,
    defaultMessageIntervalsOptions
  )

  // Store setting to enable/disable creation of datalake variables from other MAVLink systems
  const enableDatalakeVariablesFromOtherSystems = useBlueOsStorage(
    'cockpit-enable-datalake-variables-from-other-systems',
    false
  )

  // Store setting to enable/disable legacy data lake variable names (e.g., 'ATTITUDE/roll' in addition to '/mavlink/1/1/ATTITUDE/roll')
  // Enabled by default for backward compatibility reasons - users with old devices may want to disable this to improve performance
  const enableLegacyDataLakeVariableNames = useBlueOsStorage('cockpit-enable-legacy-datalake-variable-names', true)

  // Maximum time without heartbeats before the vehicle is considered offline. Configurable so users on
  // high-latency or lossy links (e.g. cellular modems) can extend the window beyond the 5 s default.
  const vehicleConnectionTimeoutMs = useBlueOsStorage('cockpit-vehicle-connection-timeout-ms', 5000)

  // Maximum time the MAVLink websocket may stay open without receiving any message before it is
  // forcibly recycled. Decoupled from the heartbeat timeout: keeping it shorter than the heartbeat
  // window lets the socket recover silently before the UI ever flips to "offline" on a brief drop;
  // keeping it longer trades responsiveness for fewer recycles on high-latency links.
  const vehicleConnectionWatchdogTimeoutMs = useBlueOsStorage('cockpit-vehicle-connection-watchdog-timeout-ms', 4000)

  const MAVLink2RestWebsocketURI = computed(() => {
    const queryURI = new URLSearchParams(window.location.search).get('MAVLink2RestWebsocketURI')
    const customURI = customMAVLink2RestWebsocketURI.value.enabled
      ? customMAVLink2RestWebsocketURI.value.data
      : undefined
    return new Connection.URI(queryURI ?? customURI ?? defaultMAVLink2RestWebsocketURI.value)
  })

  const webRTCSignallingURI = computed(() => {
    const queryWebRTCSignallingURI = new URLSearchParams(window.location.search).get('webRTCSignallingURI')
    const customURI = customWebRTCSignallingURI.value.enabled ? customWebRTCSignallingURI.value.data : undefined
    try {
      return new Connection.URI(queryWebRTCSignallingURI ?? customURI ?? defaultWebRTCSignallingURI.value)
    } catch (error) {
      console.error('Failed to create WebRTC Signalling URI.', error)
      return undefined
    }
  })

  /**
   * Check if vehicle is online (no more than {@link vehicleConnectionTimeoutMs} passed since last heartbeat)
   * @returns { boolean } True if vehicle is online
   */
  const isVehicleOnline = computed(() => {
    return (
      lastHeartbeat.value !== undefined &&
      new Date(timeNow.value).getTime() - lastHeartbeat.value.getTime() < vehicleConnectionTimeoutMs.value
    )
  })

  /**
   * True when a vehicle was online in this session (heartbeats received) and is now offline. Use for
   * alarming disconnection UI; omit when the user never established a link this session.
   * @returns {boolean} True if the user should see connection-lost (red border, pulsing comm indicator, etc.)
   */
  const isVehicleConnectionLost = computed(() => {
    return hasVehicleBeenOnlineThisSession.value && !isVehicleOnline.value
  })

  watch(isVehicleOnline, (isOnline) => {
    if (isOnline) {
      hasVehicleBeenOnlineThisSession.value = true
      dispatchEvent(new CustomEvent('vehicle-online', { detail: { vehicleAddress: globalAddress.value } }))
      return
    }
    dispatchEvent(new CustomEvent('vehicle-offline'))
    isArmed.value = undefined
    // A fetch that started on the old link must not write home after this. The vehicle id stays: it is stable
    // for the process (a new address reloads), and isVehicleOnline is what says the link is down.
    homeMarkerWriteGeneration++
  })

  watch(enableDatalakeVariablesFromOtherSystems, (newValue) => {
    if (!mainVehicle.value) return
    mainVehicle.value.shouldCreateDatalakeVariablesFromOtherSystems = newValue
  })

  watch(enableLegacyDataLakeVariableNames, (newValue) => {
    if (!mainVehicle.value) return
    mainVehicle.value.shouldCreateLegacyDataLakeVariables = newValue
  })

  watch(
    globalAddress,
    (newAddress) => {
      if (newAddress === undefined) return

      // Clean the address by removing trailing slashes
      let cleanedAddress = newAddress
      if (cleanedAddress.endsWith('/')) {
        cleanedAddress = cleanedAddress.slice(0, -1)
        globalAddress.value = cleanedAddress
      }

      // Register vehicle address variables if they don't exist
      const vehicleAddressVariableId = 'vehicle-address'
      if (!getDataLakeVariableInfo(vehicleAddressVariableId)) {
        createDataLakeVariable({
          id: vehicleAddressVariableId,
          name: 'Vehicle Address',
          type: 'string',
          description: 'The address of the vehicle, without protocol.',
        })
      }

      const vehicleMavlink2RestHttpEndpointVariableId = 'mavlink2rest-http-endpoint'
      if (!getDataLakeVariableInfo(vehicleMavlink2RestHttpEndpointVariableId)) {
        createDataLakeVariable({
          id: vehicleMavlink2RestHttpEndpointVariableId,
          name: 'MAVLink2REST HTTP Endpoint',
          type: 'string',
          description: 'The HTTP endpoint of the vehicle MAVLink2REST service.',
        })
      }

      if (!getDataLakeVariableInfo('vehicle/type')) {
        createDataLakeVariable({
          id: 'vehicle/type',
          name: 'Vehicle Type',
          type: 'string',
          description: 'The autopilot type of the vehicle currently being controlled (e.g. "copter", "sub").',
          source: 'MAVLink',
        })
      }

      if (!getDataLakeVariableInfo('vehicle/firmware_type')) {
        createDataLakeVariable({
          id: 'vehicle/firmware_type',
          name: 'Firmware Type',
          type: 'string',
          description: 'The autopilot firmware family (e.g. "ArduPilot", "PX4", "Unknown").',
          source: 'MAVLink',
        })
      }

      if (!getDataLakeVariableInfo('vehicle/firmware_version')) {
        createDataLakeVariable({
          id: 'vehicle/firmware_version',
          name: 'Firmware Version',
          type: 'string',
          description: 'The autopilot firmware version (major.minor.patch, e.g. "4.5.7").',
          source: 'MAVLink',
        })
      }

      if (!getDataLakeVariableInfo('vehicle/armed')) {
        createDataLakeVariable({
          id: 'vehicle/armed',
          name: 'Armed',
          type: 'boolean',
          description: 'The vehicle armed state.',
          source: 'MAVLink',
        })
      }

      // Update the variables with the new address
      setDataLakeVariableData(vehicleAddressVariableId, cleanedAddress)
      setDataLakeVariableData(vehicleMavlink2RestHttpEndpointVariableId, defaultMAVLink2RestHttpURI.value)
    },
    { immediate: true }
  )

  watch(isArmed, (isNowArmed, wasPreviouslyArmed) => {
    if (isNowArmed === true && wasPreviouslyArmed !== true) {
      clearReachedMissionItems()
    }
  })

  const rtcConfiguration = computed(() => {
    const queryWebRtcConfiguration = new URLSearchParams(window.location.search).get('webRTCConfiguration')
    if (queryWebRtcConfiguration) {
      console.log('Using WebRTC configuration from query parameter')
      console.log(queryWebRtcConfiguration)
      try {
        return JSON.parse(queryWebRtcConfiguration)
      } catch (error) {
        console.error('Failed to parse WebRTC configuration from query parameter.', error)
      }
    }
    console.log('Using WebRTC configuration from storage.')
    return customWebRTCConfiguration.value.enabled ? customWebRTCConfiguration.value.data : defaultRtcConfiguration
  })

  /**
   * Arm the vehicle.
   * Awaits user confirmation before arming the vehicle. Resolves when arming is successful or rejects if the action is cancelled.
   * @returns {Promise<void>}
   */
  async function arm(): Promise<void> {
    if (!mainVehicle.value) {
      throw new Error('No vehicle available to arm.')
    }

    await mainVehicle.value.arm()
  }

  /**
   * Disarm the vehicle.
   * Awaits user confirmation before disarming the vehicle. Resolves when disarming is successful or rejects if the action is cancelled.
   * @returns {Promise<void>}
   */
  async function disarm(): Promise<void> {
    if (!mainVehicle.value) {
      throw new Error('No vehicle available to disarm.')
    }

    await mainVehicle.value.disarm()
  }

  /**
   * Initiates the takeoff process, requiring user confirmation.
   * @returns {Promise<void>} A Promise that resolves when the takeoff is successful or rejects if an error occurs or the action is cancelled.
   */
  async function takeoff(): Promise<void> {
    if (!mainVehicle.value) {
      throw new Error('No vehicle available for takeoff')
    }

    await mainVehicle.value.takeoff(altitude_setpoint.value)
  }
  /**
   * Change the altitude of the vehicle.
   * @returns {Promise<void>} A Promise that resolves when the altitude is changed or rejects if the action is cancelled.
   */
  async function changeAlt(): Promise<void> {
    if (!mainVehicle.value) {
      throw new Error('No vehicle available to change altitude.')
    }

    mainVehicle.value.changeAltitude(altitude.rel - altitude_setpoint.value)
  }

  /**
   * Land the vehicle.
   * @returns {Promise<void>} A Promise that resolves when landing is successful or rejects if the action is cancelled.
   */
  async function land(): Promise<void> {
    if (!mainVehicle.value) {
      throw new Error('No vehicle available to land.')
    }

    await mainVehicle.value.land()
  }

  /**
   * Go to a given position.
   * Awaits user confirmation before moving the vehicle to a specified waypoint. Resolves when the vehicle reaches the waypoint or rejects if the action is cancelled.
   * @param {number} hold Time to hold position in seconds.
   * @param {number} acceptanceRadius Radius in meters to consider the waypoint reached.
   * @param {number} passRadius Radius in meters to pass the waypoint.
   * @param {number} yaw Yaw angle in degrees.
   * @param {number} latitude Latitude in degrees.
   * @param {number} longitude Longitude in degrees.
   * @param {number} alt Altitude in meters.
   * @param {boolean} skipConfirmation Skip the slide-to-confirm prompt (the arm and GUIDED-mode setup
   * still run), used when retargeting an already-active GoTo so the user isn't re-prompted on every
   * update (e.g. following a moving target).
   * @returns {Promise<void>}
   */
  async function goTo(
    hold: number,
    acceptanceRadius: number,
    passRadius: number,
    yaw: number,
    latitude: number,
    longitude: number,
    alt: number,
    skipConfirmation = false
  ): Promise<void> {
    if (!mainVehicle.value) {
      throw new Error('No vehicle available to execute go to command.')
    }

    if (mainVehicle.value.firmware() !== Vehicle.Firmware.ArduPilot) {
      throw new Error('Go to command is not supported by this vehicle.')
    }

    const askArmConfirm = !mainVehicle.value.isArmed() && !canByPassCategory(EventCategory.ARM)
    const askGoToConfirm = !canByPassCategory(EventCategory.GOTO)

    if (!skipConfirmation && (askArmConfirm || askGoToConfirm)) {
      const command = askArmConfirm && askGoToConfirm ? t`Arm and GoTo` : askArmConfirm ? t`Arm` : t`GoTo`
      try {
        await slideToConfirm({ command })
      } catch (error) {
        throw new Error(`${command} command ignored or cancelled by the user.`)
      }
    }

    if (!mainVehicle.value.isArmed()) {
      try {
        console.log('GoTo command requested while vehicle was not armed. Arming vehicle...')
        await mainVehicle.value.arm()
      } catch (error) {
        throw new Error('Arm command ignored or cancelled by the user.')
      }
    }

    if (mainVehicle.value.type() === Vehicle.Type.Rover && mainVehicle.value.mode() !== CustomMode.GUIDED) {
      console.log('GoTo command requested while vehicle was not in GUIDED mode. Setting vehicle to GUIDED mode...')
      try {
        await mainVehicle.value.setMode(CustomMode.GUIDED)
      } catch (error) {
        throw new Error(`Could not set vehicle to GUIDED mode. Error: ${(error as Error).message}`)
      }
    }

    const waypoint = new Coordinates()
    waypoint.latitude = latitude
    waypoint.altitude = alt
    waypoint.longitude = longitude
    await mainVehicle.value.goTo(hold, acceptanceRadius, passRadius, yaw, waypoint)
  }

  /**
   * Send an occasional external position estimate for dead-reckoning, after the user confirms it.
   * @param {number} latitude Latitude in decimal degrees.
   * @param {number} longitude Longitude in decimal degrees.
   * @param {number} accuracy Estimated one-standard-deviation accuracy of the position, in meters.
   * @returns {Promise<void>}
   */
  async function sendExternalPositionEstimate(latitude: number, longitude: number, accuracy: number): Promise<void> {
    if (!mainVehicle.value) {
      throw new Error('No vehicle available to send a position estimate.')
    }

    if (mainVehicle.value.firmware() !== Vehicle.Firmware.ArduPilot) {
      throw new Error('Setting the vehicle position is not supported by this vehicle.')
    }

    const command = t`Set Position`
    try {
      await slideToConfirm({ command }, canByPassCategory(EventCategory.SET_POSITION))
    } catch (error) {
      throw new Error(`${command} command ignored or cancelled by the user.`)
    }

    openSnackbar({ message: t`Sending the new position to the vehicle...`, variant: 'info' })
    try {
      await mainVehicle.value.sendExternalPositionEstimate(latitude, longitude, accuracy)
    } catch (error) {
      console.error('External position estimate failed:', error)
      throw new Error('the vehicle did not accept the new position. Check the connection and try again.')
    }
  }

  /**
   * Configure the vehicle somehow
   * @param { VehicleConfigurationSettings } settings Configuration data
   */
  function configure(settings: VehicleConfigurationSettings): void {
    if (mainVehicle.value?.firmware() === Vehicle.Firmware.ArduPilot) {
      mainVehicle.value?.setParameter(settings as MAVLinkParameterSetData)
    }
  }

  /**
   * Send heartbeat from GCS
   */
  function sendGcsHeartbeat(): void {
    mainVehicle.value?.sendGcsHeartbeat()
  }

  /**
   * Upload mission items to vehicle
   * @param { Waypoint[] } items Mission items that will be sent
   * @param { MissionLoadingCallback } loadingCallback Callback that returns the state of the loading progress
   * @returns { Promise<Waypoint[]> } Mission items that were on the vehicle
   */
  async function uploadMission(items: Waypoint[], loadingCallback: MissionLoadingCallback): Promise<void> {
    await mainVehicle.value?.uploadMission(items, loadingCallback)
    // Reached sequences have no mission identity, so they cannot outlive a replacement.
    clearReachedMissionItems()
  }

  // Prevent multiple mission fetches from happening at the same time
  let inflightMissionFetch: Promise<Waypoint[]> | undefined
  const inflightMissionFetchCallbacks = new Set<MissionLoadingCallback>()

  /**
   * Get current mission from vehicle
   * @param { MissionLoadingCallback } loadingCallback Callback that returns the state of the loading progress
   * @returns { Promise<Waypoint[]> } Mission items that were on the vehicle
   */
  async function fetchMission(loadingCallback: MissionLoadingCallback): Promise<Waypoint[]> {
    inflightMissionFetchCallbacks.add(loadingCallback)
    if (inflightMissionFetch) return inflightMissionFetch

    const fanoutLoadingCallback: MissionLoadingCallback = async (perc) => {
      await Promise.all(
        Array.from(inflightMissionFetchCallbacks).map((cb) =>
          cb(perc).catch((e) => console.warn('Mission loading callback error:', e))
        )
      )
    }

    inflightMissionFetch = (async () => {
      try {
        return (await mainVehicle.value?.fetchMission(fanoutLoadingCallback)) ?? []
      } finally {
        inflightMissionFetch = undefined
        inflightMissionFetchCallbacks.clear()
      }
    })()

    return inflightMissionFetch
  }

  /**
   * Mission items exactly as the vehicle numbers them, from the last mission download
   * @returns { Message.MissionItemInt[] } Raw mission items, empty before the first download
   */
  function lastDownloadedMissionItems(): Message.MissionItemInt[] {
    return mainVehicle.value?._currentMavlinkMissionItemsOnVehicle ?? []
  }

  // Prevent multiple home fetches from happening at the same time
  let inflightHomeFetch: Promise<Waypoint> | undefined
  // Bumped when a newer claim about home lands (a set-home ack, or the link dropping) so a fetch that started
  // before that cannot write the position it was asking about over the newer one.
  let homeMarkerWriteGeneration = 0

  /**
   * Fetch home waypoint from vehicle
   * @param { object } options Options for the fetch
   * @param { boolean } options.fresh Whether to require an answer to a request sent after this call, rather than
   * accepting one already in flight, which a caller that just moved home needs
   * @returns { Promise<Waypoint> } Home waypoint
   */
  async function fetchHomeWaypoint(options?: {
    /** Whether to require an answer to a request sent after this call */
    fresh?: boolean
  }): Promise<Waypoint> {
    const vehicle = mainVehicle.value
    if (!vehicle) {
      throw new Error('No vehicle available to fetch home waypoint.')
    }
    if (vehicle.firmware() !== Vehicle.Firmware.ArduPilot) {
      throw new Error('Home waypoint retrieval is only supported for ArduPilot vehicles.')
    }
    // A caller that just moved home needs the answer to its own request. One already in flight may have been sent
    // before the move, and would happily report the position home held back then.
    if (options?.fresh && inflightHomeFetch) await inflightHomeFetch.catch(() => undefined)
    if (inflightHomeFetch) return inflightHomeFetch

    const startedAt = homeMarkerWriteGeneration
    inflightHomeFetch = (async () => {
      try {
        const homeWaypoint = await vehicle.fetchHomeWaypoint()
        if (startedAt === homeMarkerWriteGeneration) {
          missionStore.setHomeMarker(homeWaypoint.coordinates, 'vehicle')
        }
        return homeWaypoint
      } finally {
        inflightHomeFetch = undefined
      }
    })()

    return inflightHomeFetch
  }

  /**
   * Set home waypoint on vehicle
   * @param { [ number, number ] } coordinate Coordinate of the home waypoint
   * @param { number } height Height of the home waypoint
   * @param { MavFrame } frame Reference frame the height is expressed in. Defaults to home-relative, where a height
   * of zero moves home horizontally and leaves its altitude untouched.
   * @returns { Promise<void> }
   */
  async function setHomeWaypoint(
    coordinate: [number, number],
    height: number,
    frame: MavFrame = MavFrame.MAV_FRAME_GLOBAL_RELATIVE_ALT
  ): Promise<void> {
    if (!mainVehicle.value) {
      throw new Error('No vehicle available to set home waypoint.')
    }
    await mainVehicle.value.setHomeWaypoint(coordinate, height, frame)
    homeMarkerWriteGeneration++
    missionStore.setHomeMarker(coordinate, 'operator')
    // Read back where the vehicle settled home, which is also what lets the marker stop being signed as unconfirmed.
    // Not awaited, as the command is already acknowledged and callers should not wait on the reply to that read.
    fetchHomeWaypoint({ fresh: true }).catch(() => undefined)
  }

  /**
   * Take the home position from the first item of a mission read off the vehicle. Only ArduPilot reports home there,
   * so on any other firmware the item is a plain waypoint and is offered to the stored-mission writer, which leaves
   * a home the operator just set alone.
   * @param { WaypointCoordinates } firstItemCoordinates Coordinates of the mission's first item
   * @returns { void }
   */
  function setHomeFromVehicleMission(firstItemCoordinates: WaypointCoordinates): void {
    if (mainVehicle.value?.firmware() === Vehicle.Firmware.ArduPilot) {
      missionStore.setHomeMarker(firstItemCoordinates, 'vehicle')
      return
    }
    // Item 0 is a plain waypoint on any other firmware, so it has the same claim as a mission restored from storage.
    missionStore.setHomeFromStoredMission(firstItemCoordinates)
  }

  /**
   * Clear all missions that are on the vehicle
   */
  async function clearMissions(): Promise<void> {
    mainVehicle.value?.clearMissions()
    clearReachedMissionItems()
    openSnackbar({ message: t`Mission deleted from vehicle`, variant: 'info' })
  }

  /**
   * Upload a geofence plan to the vehicle.
   * @param { GeoFencePlan } plan The plan to upload.
   * @param { MissionLoadingCallback } loadingCallback Callback invoked with upload progress.
   * @param { number | undefined } capacityBytes Fence storage the vehicle has room for, from
   * `fenceCapacityBytes`, or `undefined` when it is unknown.
   * @returns { Promise<void> } Resolves when the vehicle acks the upload.
   */
  async function uploadFence(
    plan: GeoFencePlan,
    loadingCallback: MissionLoadingCallback,
    capacityBytes: number | undefined
  ): Promise<void> {
    if (!mainVehicle.value) throw new Error('No vehicle available to upload fence.')
    return await mainVehicle.value.uploadFence(plan, loadingCallback, capacityBytes)
  }

  /**
   * Fence storage the vehicle has room for.
   * @returns { Promise<number | undefined> } Room for the fence in bytes, or `undefined` when unknown.
   */
  async function fenceCapacityBytes(): Promise<number | undefined> {
    if (!mainVehicle.value) throw new Error('No vehicle available to upload fence.')
    return await mainVehicle.value.fenceCapacityBytes()
  }

  /**
   * Room the fence would gain once moved to the vehicle's SD card.
   * @returns { Promise<FenceStorageExpansion | undefined> } The expansion, or `undefined` when it cannot grow.
   */
  async function fenceStorageExpansion(): Promise<FenceStorageExpansion | undefined> {
    return await mainVehicle.value?.fenceStorageExpansion()
  }

  /**
   * Moves the vehicle's fence to its SD card and reboots the autopilot.
   * @returns { Promise<FenceStorageExpansionOutcome> } How far the attempt got.
   */
  async function expandFenceStorage(): Promise<FenceStorageExpansionOutcome> {
    if (!mainVehicle.value) throw new Error('No vehicle available to expand fence storage.')
    return await mainVehicle.value.expandFenceStorage()
  }

  /**
   * Download the geofence plan currently stored on the vehicle.
   * @param { MissionLoadingCallback } loadingCallback Callback invoked with download progress.
   * @returns { Promise<GeoFencePlan> } The decoded geofence plan from the vehicle.
   */
  async function fetchFence(loadingCallback: MissionLoadingCallback): Promise<GeoFencePlan> {
    if (!mainVehicle.value) throw new Error('No vehicle available to fetch fence.')
    return await mainVehicle.value.fetchFence(loadingCallback)
  }

  /**
   * Clear the geofence currently stored on the vehicle.
   * @returns { Promise<void> } Resolves once the vehicle acknowledges the clear.
   */
  async function clearFence(): Promise<void> {
    if (!mainVehicle.value) throw new Error('No vehicle available to clear fence.')
    await mainVehicle.value.clearFence()
  }

  /**
   * Request a single onboard parameter from the vehicle by name.
   * The reply arrives asynchronously via the standard `PARAM_VALUE` channel.
   * @param { string } paramName Onboard parameter id (max 16 chars).
   */
  function requestParameter(paramName: string): void {
    if (!mainVehicle.value) return
    mainVehicle.value.requestParameter(paramName)
  }

  /**
   * Start mission that is on the vehicle
   */
  async function startMission(): Promise<void> {
    if (!mainVehicle.value) throw new Error('No vehicle available to start mission.')

    await mainVehicle.value.startMission()
  }

  /**
   * Pause mission that is on the vehicle
   */
  async function pauseMission(): Promise<void> {
    if (!mainVehicle.value) throw new Error('No vehicle available to pause mission.')
    await mainVehicle.value.pauseMission()
  }

  /**
   * Send the vehicle home (RTL)
   */
  async function returnHome(): Promise<void> {
    if (!mainVehicle.value) throw new Error('No vehicle available to return home.')
    await mainVehicle.value.returnHome()
  }

  /**
   * List of available flight modes
   * @returns {Array<string>}
   */
  function modesAvailable(): Array<string> {
    return [...(modes.value?.entries() ?? [])]
      .filter(([, value]) => value >= 0) // Remove cockpit internal flight modes
      .map(([key]) => key)
  }

  /**
   * Set vehicle flight mode
   * @param {string} modeName
   */
  async function setFlightMode(modeName: string): Promise<void> {
    const enumMode = modes.value?.get(modeName)
    if (enumMode !== undefined) {
      await mainVehicle.value?.setMode(enumMode)
    }
  }

  /**
   * Get vehicle address. Waits until the vehicle address is available.
   * @returns {Promise<string>} The vehicle address
   */
  async function getVehicleAddress(): Promise<string> {
    // Wait until we have a global address
    while (globalAddress.value === undefined) {
      console.debug('Waiting for vehicle global address to be available...')
      await new Promise((r) => setTimeout(r, 1000))
    }

    return globalAddress.value
  }

  ConnectionManager.onMainConnection.add(() => {
    const newMainConnection = ConnectionManager.mainConnection()
    console.log('Main connection changed:', newMainConnection?.uri().toString())
    // A simulator link must not replace the address of the user's own vehicle
    if (newMainConnection !== undefined && newMainConnection.uri().type() !== Connection.Type.Sitl) {
      customMAVLink2RestWebsocketURI.value.data = newMainConnection.uri().toString()
    }
  })

  ConnectionManager.addConnection(MAVLink2RestWebsocketURI.value, Protocol.Type.MAVLink, {
    websocket: { getWatchdogTimeoutMs: () => vehicleConnectionWatchdogTimeoutMs.value },
  }).catch((error: Error) => openSnackbar({ message: error.message, variant: 'error', persistent: true }))

  let applyThrottledCoordinates = useThrottleFn(
    (nc: Coordinates) => Object.assign(coordinates, nc),
    vehiclePositionMaxSampleRate.value,
    true,
    true
  )

  const getAutoPilot = (vehicles: WeakRef<Vehicle.Abstract>[]): ArduPilot => {
    const vehicle = vehicles?.last()?.deref()
    return (vehicle as ArduPilot) || undefined
  }

  VehicleFactory.onVehicles.once(async (vehicles: WeakRef<Vehicle.Abstract>[]) => {
    mainVehicle.value = getAutoPilot(vehicles)
    modes.value = mainVehicle.value.modesAvailable()
    icon.value = mainVehicle.value.icon()
    configurationPages.value = mainVehicle.value.configurationPages()

    // Set callback to check if datalake variables from other systems should be created
    mainVehicle.value.shouldCreateDatalakeVariablesFromOtherSystems = enableDatalakeVariablesFromOtherSystems.value
    // Set whether to create legacy data lake variable names
    mainVehicle.value.shouldCreateLegacyDataLakeVariables = enableLegacyDataLakeVariableNames.value

    // Set callback for mission's current waypoint updates
    mainVehicle.value.onMissionCurrent.add(MAVLinkType.MISSION_CURRENT, (seq: number) => {
      currentMissionSeq.value = seq
    })

    // Track autopilot capability bitmask so feature gates (e.g. geofence) can react.
    capabilities.value = mainVehicle.value.capabilities()
    mainVehicle.value.onCapabilities.add((bits: number) => {
      capabilities.value = bits
    })

    mainVehicle.value.onAltitude.add((newAltitude: Altitude) => {
      Object.assign(altitude, newAltitude)
    })
    mainVehicle.value.onAttitude.add((newAttitude: Attitude) => {
      Object.assign(attitude, newAttitude)
    })
    mainVehicle.value.onArm.add((armed: boolean) => {
      const wasArmed = isArmed.value
      isArmed.value = armed

      // Clear vehicle history on disarm/arm transition only when not persistent (persistent history is cleared only via map context menu)
      if (wasArmed !== undefined && wasArmed !== armed && !missionStore.isVehiclePositionHistoryPersistent) {
        missionStore.clearVehicleHistory()
      }

      // Expose through data-lake, for use in custom triggers and Actions
      setDataLakeVariableData('vehicle/armed', armed)

      // If the vehicle was already in the desired state or it's the first time we are checking, do not capture an event
      if (wasArmed === undefined || wasArmed === armed) return

      if (armed) {
        vehicleArmingTime.value = new Date()
        eventTracker.capture('Vehicle armed')
      } else {
        const armDurationInSeconds = differenceInSeconds(new Date(), vehicleArmingTime.value ?? new Date())
        eventTracker.capture('Vehicle disarmed', { armDurationInSeconds })
      }
    })
    mainVehicle.value.onTakeoff.add((inAir: boolean) => {
      flying.value = inAir
    })
    mainVehicle.value.onCpuLoad.add((newCpuLoad: number) => {
      cpuLoad.value = newCpuLoad
    })
    mainVehicle.value.onPosition.add((newCoordinates: Coordinates) => {
      applyThrottledCoordinates(newCoordinates)
    })
    mainVehicle.value.onVelocity.add((newVelocity: Velocity) => {
      Object.assign(velocity, newVelocity)
    })
    mainVehicle.value.onPowerSupply.add((newPowerSupply: PowerSupply) => {
      Object.assign(powerSupply, newPowerSupply)

      instantaneousWatts.value =
        powerSupply.voltage !== undefined && powerSupply.current !== undefined
          ? powerSupply.voltage * powerSupply.current
          : undefined
    })
    mainVehicle.value.onStatusText.add((newStatusText: StatusText) => {
      Object.assign(statusText, newStatusText)
    })
    mainVehicle.value.onStatusGPS.add((newStatusGPS: StatusGPS) => {
      Object.assign(statusGPS, newStatusGPS)
    })
    mainVehicle.value.onMissionItemReached.add((sequence: number) => {
      markMissionItemAsReached(sequence)
    })
    mainVehicle.value.onParameter.add(([parameter]) => {
      if (parameter?.name === 'FRAME_CONFIG') subFrameConfig.value = parameter.value
    })
    mainVehicle.value.onIncomingMAVLinkMessage.add(MAVLinkType.HEARTBEAT, (pack: Package) => {
      if (pack.header.component_id != 1) {
        return
      }

      const heartbeat = pack.message as Message.Heartbeat
      const oldFirmwareType = firmwareType.value
      firmwareType.value = heartbeat.autopilot.type
      const oldVehicleType = vehicleType.value
      vehicleType.value = heartbeat.mavtype.type
      lastHeartbeat.value = new Date()

      if (oldFirmwareType !== firmwareType.value && firmwareType.value !== undefined) {
        const firmwareFamilyMap: Partial<Record<MavAutopilot, string>> = {
          [MavAutopilot.MAV_AUTOPILOT_ARDUPILOTMEGA]: 'ArduPilot',
          [MavAutopilot.MAV_AUTOPILOT_PX4]: 'PX4',
        }
        setDataLakeVariableData('vehicle/firmware_type', firmwareFamilyMap[firmwareType.value] ?? 'Unknown')
      }

      if (oldVehicleType !== vehicleType.value && vehicleType.value !== undefined) {
        console.log('Vehicle type changed to', vehicleType.value)
        lastConnectedVehicleType.value = vehicleType.value
        subFrameConfig.value = undefined
        if (vehicleType.value === MavType.MAV_TYPE_SUBMARINE) mainVehicle.value?.requestParameter('FRAME_CONFIG')

        const friendlyType = getVehicleTypeFromMavType(vehicleType.value)
        if (friendlyType) {
          setDataLakeVariableData('vehicle/type', friendlyType)
        }
      }
    })
    mainVehicle.value.onIncomingMAVLinkMessage.add(MAVLinkType.AUTOPILOT_VERSION, (pack: Package) => {
      const version = (pack.message as Message.AutopilotVersion).flight_sw_version
      const major = (version >> 24) & 0xff
      const minor = (version >> 16) & 0xff
      const patch = (version >> 8) & 0xff
      setDataLakeVariableData('vehicle/firmware_version', `${major}.${minor}.${patch}`)
    })
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    getAutoPilot(vehicles).onMode.add((vehicleMode: any) => {
      mode.value = [...(modes.value?.entries() ?? [])]
        .filter(([, value]) => value === vehicleMode)
        .map(([key]) => key)
        .first()
    })

    // Get the ID for the currently connected vehicle, or create one if it does not exist
    // Try this every 5 seconds until we have an ID
    const updateVehicleId = async (): Promise<void> => {
      try {
        const maybeId = await getKeyDataFromCockpitVehicleStorage(globalAddress.value, 'cockpit-vehicle-id')
        if (typeof maybeId !== 'string') {
          throw new Error('Vehicle ID is not a string.')
        }
        currentlyConnectedVehicleId.value = maybeId
        localStorage.setItem('cockpit-last-connected-vehicle-id', currentlyConnectedVehicleId.value)
      } catch (idFetchError) {
        console.error(`Could not get vehicle ID from storage. ${(idFetchError as Error).message}`)

        const newVehicleId = uuid()
        console.log(`Setting new vehicle ID: ${newVehicleId}`)
        try {
          await setKeyDataOnCockpitVehicleStorage(globalAddress.value, 'cockpit-vehicle-id', newVehicleId)
          currentlyConnectedVehicleId.value = newVehicleId
          localStorage.setItem('cockpit-last-connected-vehicle-id', currentlyConnectedVehicleId.value)
        } catch (idSetError) {
          console.error(`Could not set vehicle ID in storage. ${(idSetError as Error).message}`)
          console.log('Will try setting the vehicle ID again in 5 seconds...')
          setTimeout(updateVehicleId, 5000)
        }
      }
    }

    updateVehicleId()

    // Register BlueOS variables in the data lake
    const blueOsVariables = {
      cpuTemp: { id: 'blueos/cpu/tempC', name: 'CPU Temperature', type: 'number', unit: 'degC' },
      cpuUsageAverage: { id: 'blueos/cpu/usageAverage', name: 'BlueOS CPU Usage (average)', type: 'number' },
      cpuFrequencyAverage: {
        id: 'blueos/cpu/frequencyAverage',
        name: 'BlueOS CPU Frequency (average)',
        type: 'number',
      },
    }

    const cpuUsageVariableId = (cpuName: string): string => `blueos/${cpuName}/usage`
    const cpuFrequencyVariableId = (cpuName: string): string => `blueos/${cpuName}/frequency`

    // Network variable ID functions
    const networkTotalReceivedMBVariableId = (interfaceName: string): string =>
      `blueos/network/${interfaceName}/totalReceivedMB`
    const networkTotalTransmittedMBVariableId = (interfaceName: string): string =>
      `blueos/network/${interfaceName}/totalTransmittedMB`
    const networkUploadSpeedMbpsVariableId = (interfaceName: string): string =>
      `blueos/network/${interfaceName}/uploadSpeedMbps`
    const networkDownloadSpeedMbpsVariableId = (interfaceName: string): string =>
      `blueos/network/${interfaceName}/downloadSpeedMbps`

    // Store the recent network readings of each interface, which the published speeds are measured across

    // eslint-disable-next-line jsdoc/require-jsdoc, prettier/prettier
    const networkReadingsHistory: Map<string, { bytesReceived: number; bytesTransmitted: number; timestamp: number }[]> = new Map()

    // Long enough to span several counter refreshes, which is what makes the published speed the real rate.
    const speedAveragingWindowMs = 10000

    const wirelessTrafficWatcher = createWirelessTrafficWatcher()
    const cabledLinkCheckIntervalMs = 30000
    let checkingCabledLinkSuggestion = false
    let lastCabledLinkCheckTimestamp = 0

    // Asking the vehicle which links it can be reached on is a request of its own, so it is only made once the
    // traffic condition holds, and throttled from there. The answer cannot be kept for the session, as a cable
    // plugged in or pulled changes it. A failure just waits for the next check, since a saturated wireless link
    // is exactly what makes this request fail, and that is when the warning is most needed.
    const suggestCabledLinkIfItMakesSense = async (timestamp: number): Promise<void> => {
      if (checkingCabledLinkSuggestion) return
      if (timestamp - lastCabledLinkCheckTimestamp < cabledLinkCheckIntervalMs) return
      checkingCabledLinkSuggestion = true
      lastCabledLinkCheckTimestamp = timestamp

      try {
        const ipsInfo = await getIpsInformationFromVehicle(globalAddress.value)
        if (!canSuggestCabledLink(ipsInfo, globalAddress.value)) return
      } catch (error) {
        console.error(`Failed to get the links the vehicle can be reached on: ${error}`)
        return
      } finally {
        checkingCabledLinkSuggestion = false
      }

      wirelessTrafficWatcher.registerWarningShown()
      openSnackbar({
        message: t`A lot of data is going through the vehicle's WiFi connection. Connecting through the cabled network should give you better video quality and less delay.`,
        variant: 'warning',
        persistent: true,
      })
    }

    const cpusInfos = await getCpusInfo(globalAddress.value)
    cpusInfos.forEach((cpu) => {
      Object.assign(blueOsVariables, {
        [`${cpu.name}_usage`]: {
          id: cpuUsageVariableId(cpu.name),
          name: `BlueOS CPU '${cpu.name}' usage`,
          type: 'number',
        },
      })
      Object.assign(blueOsVariables, {
        [`${cpu.name}_frequency`]: {
          id: cpuFrequencyVariableId(cpu.name),
          name: `BlueOS CPU '${cpu.name}' frequency`,
          type: 'number',
        },
      })
    })

    // Register network variables for each interface
    const networkInfos = await getNetworkInfo(globalAddress.value)
    networkInfos.forEach((networkInterface) => {
      Object.assign(blueOsVariables, {
        [`${networkInterface.name}_totalReceivedMB`]: {
          id: networkTotalReceivedMBVariableId(networkInterface.name),
          name: `BlueOS network '${networkInterface.name}' total received (MB)`,
          type: 'number',
        },
        [`${networkInterface.name}_totalTransmittedMB`]: {
          id: networkTotalTransmittedMBVariableId(networkInterface.name),
          name: `BlueOS network '${networkInterface.name}' total transmitted (MB)`,
          type: 'number',
        },
        [`${networkInterface.name}_uploadSpeedMbps`]: {
          id: networkUploadSpeedMbpsVariableId(networkInterface.name),
          name: `BlueOS network '${networkInterface.name}' upload speed (Mbps)`,
          type: 'number',
        },
        [`${networkInterface.name}_downloadSpeedMbps`]: {
          id: networkDownloadSpeedMbpsVariableId(networkInterface.name),
          name: `BlueOS network '${networkInterface.name}' download speed (Mbps)`,
          type: 'number',
        },
      })
    })

    Object.values(blueOsVariables).forEach((variable) => {
      if (!Object.values(getAllDataLakeVariablesInfo()).find((v) => v.id === variable.id)) {
        // @ts-ignore: The type is right, only being incorrectly inferred by TS
        createDataLakeVariable({ ...variable, persistent: false, persistValue: false, source: 'BlueOS' })
      }
    })

    setInterval(async () => {
      try {
        const blueosStatus = await getStatus(globalAddress.value)
        if (!blueosStatus) {
          throw new Error('BlueOS is not available.')
        }
      } catch (error) {
        console.error(error)
        return
      }

      // Update CPU temperature in the data lake
      try {
        const temp = await getCpuTempCelsius(globalAddress.value)
        setDataLakeVariableData(blueOsVariables.cpuTemp.id, temp)
      } catch (error) {
        console.error(`Failed to update CPU temperature in data lake: ${error}`)
      }

      // Update information about the CPU cores in the data lake
      try {
        const updatedCpusInfos = await getCpusInfo(globalAddress.value)
        updatedCpusInfos.forEach((cpu) => {
          setDataLakeVariableData(cpuUsageVariableId(cpu.name), cpu.usage)
          setDataLakeVariableData(cpuFrequencyVariableId(cpu.name), cpu.frequency)
        })
        const averageUsage = updatedCpusInfos.reduce((acc, cpu) => acc + cpu.usage, 0) / updatedCpusInfos.length
        const averageFrequency = updatedCpusInfos.reduce((acc, cpu) => acc + cpu.frequency, 0) / updatedCpusInfos.length
        setDataLakeVariableData(blueOsVariables.cpuUsageAverage.id, averageUsage)
        setDataLakeVariableData(blueOsVariables.cpuFrequencyAverage.id, averageFrequency)
      } catch (error) {
        console.error(`Failed to update CPU load in data lake: ${error}`)
      }

      // Update network information in the data lake
      try {
        const updatedNetworkInfos = await getNetworkInfo(globalAddress.value)
        const currentTimestamp = Date.now()
        const totalUploadedBytesPerInterface: Record<string, number> = {}

        updatedNetworkInfos.forEach((networkInterface) => {
          totalUploadedBytesPerInterface[networkInterface.name] = networkInterface.total_transmitted_B

          // Convert total bytes to megabytes (MB)
          const totalReceivedMB = networkInterface.total_received_B / (1024 * 1024)
          const totalTransmittedMB = networkInterface.total_transmitted_B / (1024 * 1024)

          // Update total values in MB
          setDataLakeVariableData(networkTotalReceivedMBVariableId(networkInterface.name), totalReceivedMB)
          setDataLakeVariableData(networkTotalTransmittedMBVariableId(networkInterface.name), totalTransmittedMB)

          // Calculate and update speeds
          const windowStart = currentTimestamp - speedAveragingWindowMs
          const storedReadings = networkReadingsHistory.get(networkInterface.name) ?? []
          const readings = storedReadings.filter((reading) => reading.timestamp > windowStart)
          // A gap longer than the window leaves nothing inside it, and publishing nothing would leave the
          // previous rate standing as if it were current, so the newest reading is measured against instead.
          const oldestReading = readings[0] ?? storedReadings[storedReadings.length - 1]
          if (oldestReading) {
            const spanMs = currentTimestamp - oldestReading.timestamp
            setDataLakeVariableData(
              networkDownloadSpeedMbpsVariableId(networkInterface.name),
              counterDeltaToMbps(networkInterface.total_received_B - oldestReading.bytesReceived, spanMs)
            )
            setDataLakeVariableData(
              networkUploadSpeedMbpsVariableId(networkInterface.name),
              counterDeltaToMbps(networkInterface.total_transmitted_B - oldestReading.bytesTransmitted, spanMs)
            )
          }

          // Store current reading for next calculation
          readings.push({
            bytesReceived: networkInterface.total_received_B,
            bytesTransmitted: networkInterface.total_transmitted_B,
            timestamp: currentTimestamp,
          })
          networkReadingsHistory.set(networkInterface.name, readings)
        })

        // Not awaited, so a slow beacon does not hold this round nor report its failure as a data lake one.
        if (wirelessTrafficWatcher.shouldWarn(totalUploadedBytesPerInterface, currentTimestamp)) {
          suggestCabledLinkIfItMakesSense(currentTimestamp)
        }
      } catch (error) {
        console.error(`Failed to update network information in data lake: ${error}`)
      }
    }, 1000)
  })

  // Both return a function that stops the listener, bound to the vehicle it was added to.
  const listenToIncomingMessages = (messageType: string, callback: (pack: Package) => void): (() => void) => {
    const vehicle = mainVehicle.value
    if (!vehicle) {
      throw new Error('No vehicle available to listen for incoming messages.')
    }
    vehicle.onIncomingMAVLinkMessage.add(messageType, callback)
    return () => vehicle.onIncomingMAVLinkMessage.remove(messageType, callback)
  }

  const listenToOutgoingMessages = (messageType: string, callback: (pack: Package) => void): (() => void) => {
    const vehicle = mainVehicle.value
    if (!vehicle) {
      throw new Error('No vehicle available to listen for outgoing messages.')
    }
    vehicle.onOutgoingMAVLinkMessage.add(messageType, callback)
    return () => vehicle.onOutgoingMAVLinkMessage.remove(messageType, callback)
  }

  // Allow us to set custom commands to be used in the browser
  // Expert mode
  watch(mainVehicle, async (newVehicle) => {
    if (newVehicle === undefined) {
      return
    }

    const win = window as any // eslint-disable-line @typescript-eslint/no-explicit-any
    win.vehicle = {
      arm: arm,
      disarm: disarm,
      modesAvailable: () => {
        console.log(modesAvailable())
      },
      setFlightMode: setFlightMode,
    }
    registerActionCallback(availableCockpitActions.mavlink_arm, arm)
    registerActionCallback(availableCockpitActions.mavlink_disarm, disarm)
  })

  // Updates throttling function when the vehicle's position max sample rate changes
  watch(vehiclePositionMaxSampleRate, (ms) => {
    applyThrottledCoordinates = useThrottleFn((nc: Coordinates) => Object.assign(coordinates, nc), ms, true, true)
  })

  const mavlinkManualControlManager = new MavlinkManualControlManager()
  controllerStore.registerControllerUpdateCallback(mavlinkManualControlManager.updateControllerData)
  // Hold automatic button writes until the vehicle's copy of the setting is read, or a machine that never stored it
  // would act on the default and rewrite the buttons of a user who turned it off. A failed sync still opens the gate.
  const vehicleSettingsSynced = ref(false)
  window.addEventListener('vehicle-online', () => (vehicleSettingsSynced.value = false))
  // A sub coming back online may be another one behind the same address, so its frame is read again; the one known so far
  // stays until the answer arrives, so a brief link drop does not swap the model back and forth.
  window.addEventListener('vehicle-online', () => {
    if (vehicleType.value === MavType.MAV_TYPE_SUBMARINE) mainVehicle.value?.requestParameter('FRAME_CONFIG')
  })
  window.addEventListener('vehicle-sync-complete', () => (vehicleSettingsSynced.value = true))
  watch(
    () => controllerStore.autoAssignVehicleButtonFunctions && vehicleSettingsSynced.value,
    (enabled) => (mavlinkManualControlManager.autoAssignButtonFunctions = enabled),
    { immediate: true }
  )
  const unassignedButtonFunctions = ref<UnassignedButtonFunction[]>([])
  mavlinkManualControlManager.onUnassignedButtonFunctions = (functions) => {
    // Reported every second, so only replace the list when it changes to avoid re-rendering its consumers.
    if (JSON.stringify(functions) === JSON.stringify(unassignedButtonFunctions.value)) return
    unassignedButtonFunctions.value = functions
  }
  const assignButtonFunction = mavlinkManualControlManager.assignButtonFunction

  // Loop to send MAVLink Manual Control messages
  setInterval(() => {
    // Set the manager vehicle instance if yet undefined
    if (mainVehicle.value && mavlinkManualControlManager.vehicle === undefined) {
      mavlinkManualControlManager.setVehicle(mainVehicle.value as ArduPilot)
    }

    // Send MAVLink Manual Control message
    if (controllerStore.enableForwarding) {
      mavlinkManualControlManager.sendManualControl()
    }
  }, 40)
  setInterval(() => sendGcsHeartbeat(), 1000)
  setInterval(() => mainVehicle.value?.sendSystemTime(), 10000)
  setInterval(() => mainVehicle.value?.measureLatency(), 5000)

  const getCurrentVehicleName = async (): Promise<string | undefined> => {
    if (currentVehicleName.value) return currentVehicleName.value
    if (currentVehicleName.value === undefined) {
      currentVehicleName.value = await getVehicleName(globalAddress.value)
    }
    return currentVehicleName.value
  }

  /**
   * Updates the message interval for a specific message type
   * @param {string} messageType - The type of message to update
   * @param {MessageIntervalOptions} options - Options for the message interval
   */
  async function updateMessageInterval(messageType: string, options: MessageIntervalOptions): Promise<void> {
    if (mainVehicle.value === undefined || !isVehicleOnline.value) {
      throw new Error('No vehicle available to update message interval.')
    }

    // Store the interval options in storage
    mavlinkMessageIntervalOptions.value[messageType as MAVLinkType] = options

    // Update the message interval in the vehicle
    mainVehicle.value.setMessageFrequency(messageType as MAVLinkType, options)
  }

  /**
   * Resets all message intervals to their default values
   */
  async function resetMessageIntervalsToCockpitDefault(): Promise<void> {
    if (mainVehicle.value === undefined || !isVehicleOnline.value) {
      throw new Error('No vehicle available to reset message intervals.')
    }

    // Reset storage to defaults
    mavlinkMessageIntervalOptions.value = defaultMessageIntervalsOptions

    // Reset the message intervals in the vehicle
    mainVehicle.value.requestDefaultMessages()
  }

  /**
   * Sets the current mission item as active on the vehicle
   * @param {number} seq - Sequential number of the mission item to set as current
   */
  async function setMissionCurrent(seq: number): Promise<void> {
    if (!mainVehicle.value) throw new Error('No vehicle available to set mission current.')
    await mainVehicle.value.setMissionCurrent(seq)
  }

  /**
   * Set the cruise (ground) speed live on the vehicle
   * @param {number} speedMps - Target ground speed in meters per second
   */
  async function setCruiseSpeed(speedMps: number): Promise<void> {
    if (!mainVehicle.value) throw new Error('No vehicle available to set cruise speed.')
    await mainVehicle.value.setCruiseSpeed(speedMps)
  }

  /**
   * Broadcast a video-capture (recording) start to all cameras over MAVLink
   * @returns {void}
   */
  function sendStartVideoCaptureCommand(): void {
    mainVehicle.value?.sendStartVideoCaptureCommand()
  }

  /**
   * Broadcast a video-capture (recording) stop to all cameras over MAVLink
   * @returns {void}
   */
  function sendStopVideoCaptureCommand(): void {
    mainVehicle.value?.sendStopVideoCaptureCommand()
  }

  /**
   * Broadcast a single image capture to all cameras over MAVLink
   * @returns {void}
   */
  function sendStartImageCaptureCommand(): void {
    mainVehicle.value?.sendStartImageCaptureCommand()
  }

  return {
    unassignedButtonFunctions,
    assignButtonFunction,
    arm,
    takeoff,
    changeAlt,
    land,
    disarm,
    goTo,
    sendExternalPositionEstimate,
    modesAvailable,
    setFlightMode,
    sendGcsHeartbeat,
    configure,
    fetchMission,
    lastDownloadedMissionItems,
    uploadMission,
    clearMissions,
    uploadFence,
    fenceCapacityBytes,
    fenceStorageExpansion,
    expandFenceStorage,
    fetchFence,
    clearFence,
    requestParameter,
    capabilities,
    startMission,
    pauseMission,
    returnHome,
    setMissionCurrent,
    setCruiseSpeed,
    sendStartVideoCaptureCommand,
    sendStopVideoCaptureCommand,
    sendStartImageCaptureCommand,
    getCurrentVehicleName,
    mainVehicle,
    globalAddress,
    MAVLink2RestWebsocketURI,
    customMAVLink2RestWebsocketURI,
    defaultMAVLink2RestWebsocketURI,
    webRTCSignallingURI,
    customWebRTCSignallingURI,
    defaultWebRTCSignallingURI,
    currentlyConnectedVehicleId,
    cpuLoad,
    lastHeartbeat,
    firmwareType,
    vehicleType,
    subFrameConfig,
    lastConnectedVehicleType,
    altitude,
    attitude,
    coordinates,
    velocity,
    powerSupply,
    instantaneousWatts,
    statusText,
    statusGPS,
    mode,
    modes,
    ardupilotVehicleType,
    customFlightModeNames,
    flightModeDisplayName,
    isArmed,
    flying,
    isVehicleOnline,
    isVehicleConnectionLost,
    icon,
    configurationPages,
    rtcConfiguration,
    customWebRTCConfiguration,
    listenToIncomingMessages,
    listenToOutgoingMessages,
    mavlinkMessageIntervalOptions,
    updateMessageInterval,
    resetMessageIntervalsToCockpitDefault,
    reachedMissionItemSequences,
    clearReachedMissionItems,
    fetchHomeWaypoint,
    setHomeWaypoint,
    setHomeFromVehicleMission,
    vehiclePayloadParameters,
    vehiclePositionMaxSampleRate,
    vehicleConnectionTimeoutMs,
    vehicleConnectionWatchdogTimeoutMs,
    enableDatalakeVariablesFromOtherSystems,
    enableLegacyDataLakeVariableNames,
    getVehicleAddress,
    currentMissionSeq,
  }
})
