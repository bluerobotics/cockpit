import { useStorage } from '@vueuse/core'
import { defineStore } from 'pinia'
import { t } from 'ttag'
import { v4 as uuid } from 'uuid'
import { computed, reactive, ref, shallowRef, watch } from 'vue'

import { defaultMapFallbackBaseColor, defaultMapFallbackNoiseIntensity } from '@/assets/defaults'
import { useInteractionDialog } from '@/composables/interactionDialog'
import { useBlueOsStorage } from '@/composables/settingsSyncer'
import { closeSnackbar, openSnackbar } from '@/composables/snackbar'
import { useMissionThumbnails } from '@/composables/useMissionThumbnails'
import { askForUsername } from '@/composables/usernamePrompDialog'
import { MavType } from '@/libs/connection/m2r/messages/mavlink2rest-enum'
import { generateSessionSeed } from '@/libs/map/map-tile-fallback'
import { simplifyPath } from '@/libs/map/path-simplify'
import { distanceInMeters } from '@/libs/map/utils-map'
import { loadVehiclePositionHistory, saveVehiclePositionHistory } from '@/libs/map/vehicle-position-history-storage'
import {
  AUTOMATIC_MISSION_NAME_MIN_IDLE_MS,
  generateAutomaticMissionName,
  shouldRenewAutomaticMissionName,
} from '@/libs/mission/automatic-name'
import {
  commandedCruiseSpeed,
  cruiseSpeedFromLegacy,
  cruiseSpeedSettings,
  shippedCruiseSpeed,
  validCruiseSpeed,
} from '@/libs/mission/cruise-speed'
import { generateMissionThumbnailSvg } from '@/libs/mission/library'
import { hasLivePlanningMission } from '@/libs/mission/planning-state'
import { eventCategoriesDefaultMapping } from '@/libs/slide-to-confirm'
import { toPlain } from '@/libs/utils'
import { loadVehicleOdometers, saveVehicleOdometers } from '@/libs/vehicle/odometer-storage'
import type { GeoBbox } from '@/types/general'
import {
  AltitudeReferenceType,
  CockpitMission,
  countNavWaypointCommands,
  CruiseSpeedChoice,
  CustomTileProviderMeta,
  HomeMarkerSource,
  isNavWaypointCommand,
  MapOverlayMeta,
  MapTileProvider,
  MapTileProviderPreference,
  MissionCommand,
  MissionEstimatesSnapshot,
  SavedMission,
  Survey,
  VehicleIconAppearance,
  Waypoint,
  WaypointCoordinates,
} from '@/types/mission'
import {
  cockpitLastConnectedUserKey,
  cockpitLastConnectedVehicleKey,
  fallbackUsername,
} from '@/types/settings-management'
import {
  clearLegacyVehiclePositionHistory,
  readLegacyVehiclePositionHistory,
} from '@/utils/vehicle-position-history-migration'

import { useMainVehicleStore } from './mainVehicle'

// Default map position (centered on Florianópolis, Brazil)
const DEFAULT_MAP_CENTER: WaypointCoordinates = [-27.5935, -48.55854]
const DEFAULT_MAP_ZOOM = 15

// Default cap on the vehicle position history. At 5Hz (default sampling rate), 500k samples is about 30 hours.
export const DEFAULT_MAX_POSITION_HISTORY_SIZE = 500000
export const MIN_MAX_POSITION_HISTORY_SIZE = 100

// Minimum movement, in meters, between two odometer samples for the distance to be counted; keeps GPS
// jitter from racking up kilometers while the vehicle sits still. The reference point holds until the
// threshold is crossed, so genuinely slow travel still adds up.
const minOdometerSegmentMeters = 1

export const useMissionStore = defineStore('mission', () => {
  const username = useStorage<string>('cockpit-username', fallbackUsername)
  const lastConnectedUser = localStorage.getItem(cockpitLastConnectedUserKey) || undefined
  const missionName = useStorage('cockpit-mission-name', '')
  const missionNameIsAutomatic = useStorage('cockpit-mission-name-is-automatic', true)
  const lastOpenTime = useStorage('cockpit-last-open', Date.now())
  const slideEventsEnabled = useBlueOsStorage('cockpit-slide-events-enabled', true)
  const slideEventsCategoriesRequired = useBlueOsStorage(
    'cockpit-slide-events-categories-required',
    eventCategoriesDefaultMapping
  )
  const lastMissionName = useStorage('cockpit-last-mission-name', '')
  const missionStartTime = useStorage('cockpit-mission-start-time', new Date())
  const defaultMapCenter = useBlueOsStorage<WaypointCoordinates>('cockpit-default-map-center', DEFAULT_MAP_CENTER)
  const defaultMapZoom = useBlueOsStorage<number>('cockpit-default-map-zoom', DEFAULT_MAP_ZOOM)
  const userLastMapCenter = useBlueOsStorage<WaypointCoordinates>('cockpit-user-last-map-center', DEFAULT_MAP_CENTER)
  const userLastMapZoom = useBlueOsStorage<number>('cockpit-user-last-map-zoom', DEFAULT_MAP_ZOOM)
  const followVehicleOnMap = useBlueOsStorage<boolean>('cockpit-map-follow-vehicle', false)
  const draftMission = useBlueOsStorage('cockpit-draft-mission', {})
  // Snapshot of the last mission uploaded to the vehicle, kept so users can restore it for quick edits
  // even across sessions, without re-downloading it from the (possibly deployed) vehicle.
  const lastUploadedMission = useBlueOsStorage<CockpitMission | Record<string, never>>(
    'cockpit-last-uploaded-mission',
    {}
  )
  const vehicleMission = useBlueOsStorage<Waypoint[]>('cockpit-vehicle-mission', [])
  const vehicleMissionRevision = useBlueOsStorage<number>('cockpit-vehicle-mission-rev', 0)
  const alwaysSwitchToFlightMode = useBlueOsStorage('cockpit-mission-always-switch-to-flight-mode', false)
  const showMissionCreationTips = useBlueOsStorage('cockpit-show-mission-creation-tips', true)
  const showChecklistBeforeArm = useBlueOsStorage('cockpit-show-checklist-before-arm', true)
  const showGridOnMissionPlanning = useBlueOsStorage('cockpit-show-grid-on-mission-planning', false)
  const vehicleIconAppearance = useBlueOsStorage<VehicleIconAppearance>('cockpit-vehicle-icon-appearance', {
    style: 'picture-with-arrow',
    arrowColor: '#ffffff',
    arrowOutlineColor: '#000000',
  })
  const alwaysShowWaypointNumbers = useBlueOsStorage('cockpit-always-show-waypoint-numbers', false, { debounceMs: 0 })
  const showMissionEstimates = useBlueOsStorage('cockpit-show-mission-estimates', true)
  const showMissionPathSignalStrength = useBlueOsStorage('cockpit-show-mission-path-signal-strength', false)
  // A null speed leaves the vehicle on its own. Kept apart from the key older Cockpits read, which would turn a null
  // into a 0 m/s speed command. A pick is mirrored into that key with the shipped speed for the vehicle's own, which is
  // how older Cockpits read it, and once the key holds anything else an older Cockpit has changed it, so it wins.
  const cruiseSpeedChoice = useBlueOsStorage<CruiseSpeedChoice | null>('cockpit-default-cruise-speed-v2', null)
  const legacyCruiseSpeed = useBlueOsStorage<number>('cockpit-default-cruise-speed', shippedCruiseSpeed)
  const defaultCruiseSpeed = computed({
    get: () => {
      const choice = cruiseSpeedChoice.value
      const mirroredSpeed = choice && (choice.speed ?? shippedCruiseSpeed)
      if (mirroredSpeed !== legacyCruiseSpeed.value) return cruiseSpeedFromLegacy(legacyCruiseSpeed.value)
      return validCruiseSpeed(choice?.speed)
    },
    set: (speed: number | null) => {
      cruiseSpeedChoice.value = { speed }
      legacyCruiseSpeed.value = speed ?? shippedCruiseSpeed
    },
  })
  // Seeded from the mission on the vehicle, so starting or resuming it after a reload or from another topside still
  // re-commands its speed, and null when that mission leaves the vehicle on its own speed.
  // ponytail: a live slider change is in memory only, so a reload goes back to the mission's own speed.
  const vehicleMissionCruiseSpeed = computed(() => {
    const commands = vehicleMission.value?.[1]?.commands
    return Array.isArray(commands) ? commandedCruiseSpeed(commands) : null
  })
  const cruiseSpeed = ref<number | null>(vehicleMissionCruiseSpeed.value)
  watch(vehicleMissionCruiseSpeed, (speed) => {
    cruiseSpeed.value = speed
  })
  // The stored mission can predate one another app uploaded since, so a switch to AUTO only re-commands its speed once
  // this session has commanded a speed or rewritten that mission itself.
  let cruiseSpeedIsCurrent = false
  // Cruise speed of the mission being planned. Like plannedHomePosition, it only reaches the vehicle (and the stored
  // default) on upload, but the estimates have to follow it while it is edited.
  const plannedCruiseSpeed = ref<number | null>(validCruiseSpeed(defaultCruiseSpeed.value))
  // Follows the stored default whether or not the planner is open, since the synced value can arrive at any time, but
  // leaves the speed of a mission already being planned alone.
  watch(defaultCruiseSpeed, (newDefault) => {
    if (hasLivePlanningMission(currentPlanningWaypoints, currentPlanningSurveys)) return
    plannedCruiseSpeed.value = validCruiseSpeed(newDefault)
  })
  const userLastMapTileProvider = useBlueOsStorage<MapTileProvider>(
    'cockpit-user-last-map-tile-provider',
    'Esri World Imagery'
  )
  const defaultMapTileProvider = useBlueOsStorage<MapTileProviderPreference>(
    'cockpit-default-map-tile-provider',
    'Use last selected'
  )
  const userLastMapShowSeamarks = useBlueOsStorage<boolean>('cockpit-user-last-map-show-seamarks', true)
  const userLastMapShowMarineProfile = useBlueOsStorage<boolean>('cockpit-user-last-map-show-marine-profile', false)
  const mapFallbackBaseColor = useBlueOsStorage<string>('cockpit-map-fallback-base-color', defaultMapFallbackBaseColor)
  const mapFallbackNoiseIntensity = useBlueOsStorage<number>(
    'cockpit-map-fallback-noise-intensity',
    defaultMapFallbackNoiseIntensity
  )

  // Seed used for the map tiles fallback noise pattern.
  const mapFallbackSeed = ref<number>(generateSessionSeed())

  /**
   * Generates a new random seed for the fallback noise pattern.
   * @returns {void}
   */
  const reseedMapFallback = (): void => {
    mapFallbackSeed.value = generateSessionSeed()
  }

  const mapClearRequestRevision = ref(0)
  const mapDownloadRequestRevision = ref(0)
  const homeMarkerPosition = ref<WaypointCoordinates | undefined>(undefined)
  // Where homeMarkerPosition came from, which decides whether the operator may drag it and whether a mission redraw
  // may replace it. Paired with homeMarkerVehicleId so a leftover claim cannot speak for a different vehicle.
  const homeMarkerSource = ref<HomeMarkerSource | undefined>(undefined)
  const homeMarkerVehicleId = ref<string | undefined>(undefined)
  // Home of the mission being planned, apart from the displayed homeMarkerPosition because planning only
  // reaches the vehicle on upload, so the vehicle's home and the plan's are free to differ until then.
  const plannedHomePosition = ref<WaypointCoordinates | undefined>(undefined)
  // Whether the operator set plannedHomePosition in the planner, as opposed to it coming from a downloaded mission.
  // Only a home the operator chose is sent to the vehicle on upload, so a stale one cannot undo the vehicle's own.
  const plannedHomeSetByOperator = ref(false)
  // Request for any active map to center on given coordinates. Replaced (new object) on each request.
  const mapCenterOnRequest = ref<{
    /** Coordinates the map should center on */
    coordinates: WaypointCoordinates
    /** Area to frame around those coordinates, when the request is for a whole extent rather than a point */
    bounds?: GeoBbox
    /** Incremented on each request so repeated centerings on the same coordinates still trigger */
    revision: number
  } | null>(null)

  // Fallback vehicle type used by vehicle-specific planning features when no vehicle is connected.
  const plannedVehicleType = useBlueOsStorage<MavType | null>('cockpit-planned-vehicle-type', null)
  const savedMissions = useBlueOsStorage<SavedMission[]>('cockpit-mission-library', [])
  // Thumbnail bytes live local-first in IndexedDB and sync to the vehicle as real files, so adding many
  // entries never bloats the settings payload the way inlined base64 SVGs would.
  const { urlFor: thumbnailUrlFor, setThumbnail, removeThumbnail } = useMissionThumbnails()

  const { showDialog } = useInteractionDialog()

  const mainVehicleStore = useMainVehicleStore()

  // Metadata for user-loaded GeoTIFF overlays. The raster bytes live in the overlay storage
  // (IndexedDB), keyed by each entry's `id`.
  const mapOverlays = useBlueOsStorage<MapOverlayMeta[]>('cockpit-map-overlays-v1', [])

  const addMapOverlay = (overlay: MapOverlayMeta): void => {
    mapOverlays.value.push(overlay)
  }

  const removeMapOverlay = (id: string): void => {
    const index = mapOverlays.value.findIndex((overlay) => overlay.id === id)
    if (index !== -1) {
      mapOverlays.value.splice(index, 1)
    }
  }

  // Cross-component request to frame the active map on a given overlay. The bumped revision lets the map views
  // react even when the same overlay is requested twice in a row.
  const mapOverlayFocusRequest = ref<{
    /**
     * Id of the overlay to frame.
     */
    id: string
    /**
     * Bumped on each request so repeated focus requests still trigger the map views.
     */
    revision: number
  }>({ id: '', revision: 0 })

  const requestMapOverlayFocus = (id: string): void => {
    mapOverlayFocusRequest.value = { id, revision: mapOverlayFocusRequest.value.revision + 1 }
  }

  // Metadata for user-defined custom map tile providers. For `file` providers the tile archive lives on the
  // vehicle (File Browser) and is cached locally in IndexedDB, both keyed by each entry's `id`.
  const customTileProviders = useBlueOsStorage<CustomTileProviderMeta[]>('cockpit-custom-tile-providers-v1', [])

  const addCustomTileProvider = (provider: CustomTileProviderMeta): void => {
    customTileProviders.value.push(provider)
  }

  const removeCustomTileProvider = (id: string): void => {
    const index = customTileProviders.value.findIndex((provider) => provider.id === id)
    if (index !== -1) {
      customTileProviders.value.splice(index, 1)
    }
  }

  const updateCustomTileProvider = (id: string, changes: Partial<CustomTileProviderMeta>): void => {
    const provider = customTileProviders.value.find((entry) => entry.id === id)
    if (provider) Object.assign(provider, changes)
  }

  // Id of the custom provider the user last selected as the map's base layer, so the choice is restored on reload
  // (built-in base maps are tracked separately by `userLastMapTileProvider`). Null when a built-in map is active.
  const userLastCustomMapProviderId = useBlueOsStorage<string | null>('cockpit-user-last-custom-map-provider-id', null)

  // Only remember user-typed names so the mission-name restore button never brings back an automatic name.
  watch(missionName, () => {
    if (!missionNameIsAutomatic.value) lastMissionName.value = missionName.value
  })

  const applyMissionName = (
    name: string,
    options: {
      /**
       * Whether the applied name was automatically generated instead of typed by the user.
       */
      isAutomatic: boolean
      /**
       * Whether to reset the mission start time, marking the beginning of a new mission.
       */
      startNewMission: boolean
    }
  ): void => {
    missionName.value = name
    missionNameIsAutomatic.value = options.isAutomatic
    if (options.startNewMission) missionStartTime.value = new Date()
  }

  const cycleAutomaticMissionName = (options: {
    /**
     * Whether to reset the mission start time, marking the beginning of a new mission.
     */
    startNewMission: boolean
  }): void => {
    applyMissionName(generateAutomaticMissionName(), { isAutomatic: true, startNewMission: options.startNewMission })
  }

  // Renew the automatic name only on launch, and only when a new calendar day has started after Cockpit was closed
  // long enough to count as a separate mission. Staying open past midnight or restarting briefly keeps the mission,
  // and custom names are left untouched. The boot value of lastOpenTime is the previous session's last-alive moment.
  if (
    !missionName.value ||
    (missionNameIsAutomatic.value &&
      shouldRenewAutomaticMissionName(new Date(lastOpenTime.value), new Date(), AUTOMATIC_MISSION_NAME_MIN_IDLE_MS))
  ) {
    cycleAutomaticMissionName({ startNewMission: true })
  }

  // Persist the last moment Cockpit was alive so the next launch can tell how long it was closed.
  const updateLastOpenTime = (): void => {
    lastOpenTime.value = Date.now()
  }
  const lastOpenTimeUpdateInterval = 60000
  updateLastOpenTime()
  setInterval(updateLastOpenTime, lastOpenTimeUpdateInterval)
  window.addEventListener('beforeunload', updateLastOpenTime)

  const currentPlanningWaypoints = reactive<Waypoint[]>([])
  const currentPlanningSurveys = reactive<Survey[]>([])

  type MissionSnapshot = {
    /**
     *
     */
    waypoints: Waypoint[]
    /**
     *
     */
    surveys: Survey[]
    /**
     * Whether a terrain tool made the change this step undoes.
     */
    fromTerrain?: boolean
  }
  const MAX_UNDO_STACK_SIZE = 50
  // Terrain tools rewrite whole missions, so their steps are capped by count and by the waypoints they hold.
  const MAX_TERRAIN_UNDO_STEPS = 10
  const TERRAIN_UNDO_WAYPOINT_BUDGET = 20000
  const undoStack: MissionSnapshot[] = []
  const redoStack: MissionSnapshot[] = []
  const undoCount = ref(0)
  const redoCount = ref(0)

  const syncCounts = (): void => {
    undoCount.value = undoStack.length
    redoCount.value = redoStack.length
  }

  const takeSnapshot = (): MissionSnapshot => ({
    waypoints: toPlain(currentPlanningWaypoints),
    surveys: toPlain(currentPlanningSurveys),
  })

  const snapshotSize = ({ waypoints, surveys }: MissionSnapshot): number =>
    surveys.reduce((total, survey) => total + survey.waypoints.length, waypoints.length)

  const trimTerrainSteps = (): void => {
    const steps = undoStack.filter(({ fromTerrain }) => fromTerrain)
    let size = steps.reduce((total, step) => total + snapshotSize(step), 0)
    for (const [index, oldest] of steps.entries()) {
      const left = steps.length - index
      if (left <= 1 || (left <= MAX_TERRAIN_UNDO_STEPS && size <= TERRAIN_UNDO_WAYPOINT_BUDGET)) break
      size -= snapshotSize(oldest)
      undoStack.splice(undoStack.indexOf(oldest), 1)
    }
  }

  /**
   * Captures a deep snapshot of the current waypoints and surveys for undo.
   * Clears the redo stack since a new action invalidates the redo history.
   * @param {'terrain'} origin Set when a terrain tool makes the change, whose steps are kept fewer.
   */
  const pushUndoSnapshot = (origin?: 'terrain'): void => {
    undoStack.push({ ...takeSnapshot(), fromTerrain: origin === 'terrain' })
    if (undoStack.length > MAX_UNDO_STACK_SIZE) {
      undoStack.shift()
    }
    if (origin === 'terrain') trimTerrainSteps()
    redoStack.length = 0
    syncCounts()
  }

  /**
   * Pops and returns the most recent undo snapshot, or undefined if empty.
   * Pushes the current state onto the redo stack before returning.
   * @returns {MissionSnapshot | undefined} The snapshot
   */
  const popUndoSnapshot = (): MissionSnapshot | undefined => {
    const snapshot = undoStack.pop()
    if (!snapshot) return undefined
    redoStack.push({ ...takeSnapshot(), fromTerrain: snapshot.fromTerrain })
    syncCounts()
    return snapshot
  }

  /**
   * Pops and returns the most recent redo snapshot, or undefined if empty.
   * Pushes the current state onto the undo stack before returning.
   * @returns {MissionSnapshot | undefined} The snapshot
   */
  const popRedoSnapshot = (): MissionSnapshot | undefined => {
    const snapshot = redoStack.pop()
    if (!snapshot) return undefined
    undoStack.push({ ...takeSnapshot(), fromTerrain: snapshot.fromTerrain })
    if (snapshot.fromTerrain) trimTerrainSteps()
    syncCounts()
    return snapshot
  }

  /**
   * Whether the undo stack has any snapshots to restore.
   * @returns {boolean} True if undo is available
   */
  const canUndo = computed(() => undoCount.value > 0)

  /**
   * Whether the redo stack has any snapshots to restore.
   * @returns {boolean} True if redo is available
   */
  const canRedo = computed(() => redoCount.value > 0)

  /**
   * Clears all undo and redo history.
   */
  const clearUndoStack = (): void => {
    undoStack.length = 0
    redoStack.length = 0
    syncCounts()
  }
  const isVehiclePositionHistoryPersistent = useBlueOsStorage('cockpit-vehicle-position-history-persistent', true)
  // Shallow, since a deep ref makes every push, shift and flush walk the whole history.
  const vehiclePositionHistory = shallowRef<WaypointCoordinates[]>([])
  // Revision counter for `vehiclePositionHistory` mutations.
  const vehiclePositionHistoryRevision = ref(0)

  let positionHistoryDirty = false
  let simplifiedBoundary = 0
  // Nothing is written before the stored history is read, so a slow read cannot be overwritten by a shorter trail.
  let positionHistoryLoaded = false
  let positionHistoryCleared = false

  // Reported once per session, as the flush keeps failing on its timer while storage is unavailable.
  let positionHistoryStorageWarningShown = false
  const warnPositionHistoryStorage = (message: string): void => {
    if (positionHistoryStorageWarningShown) return
    positionHistoryStorageWarningShown = true
    openSnackbar({ message, variant: 'warning', duration: 8000 })
  }

  loadVehiclePositionHistory()
    .then((stored) => {
      const restored = positionHistoryCleared ? [] : stored ?? readLegacyVehiclePositionHistory() ?? []
      positionHistoryLoaded = true
      if (restored.length === 0) return
      vehiclePositionHistory.value = [...restored, ...vehiclePositionHistory.value]
      vehiclePositionHistoryRevision.value += 1
      if (stored === null) positionHistoryDirty = true
    })
    .catch((error) => {
      console.error('Could not restore the vehicle position history.', error)
      warnPositionHistoryStorage(
        t`Could not open the saved vehicle path history. The previous path is not shown, and this one will not be saved.`
      )
    })

  const flushPositionHistory = async (): Promise<void> => {
    if (!isVehiclePositionHistoryPersistent.value) return
    if (!positionHistoryLoaded || !positionHistoryDirty) return
    positionHistoryDirty = false
    try {
      await saveVehiclePositionHistory(vehiclePositionHistory.value)
    } catch (error) {
      console.error('Could not save the vehicle position history.', error)
      positionHistoryDirty = true
      warnPositionHistoryStorage(
        t`Could not save the vehicle path history. It is still shown, but may be lost when Cockpit closes.`
      )
    }
  }

  const positionHistoryFlushInterval = 10000
  setInterval(flushPositionHistory, positionHistoryFlushInterval)
  window.addEventListener('beforeunload', flushPositionHistory)

  const clearVehicleHistory = (): void => {
    vehiclePositionHistory.value = []
    vehiclePositionHistoryRevision.value += 1
    positionHistoryDirty = true
    positionHistoryCleared = true
    simplifiedBoundary = 0
    if (isVehiclePositionHistoryPersistent.value) {
      flushPositionHistory()
      clearLegacyVehiclePositionHistory()
    }
  }

  const totalTraveledDistanceMeters = ref(0)
  const missionTraveledDistanceMeters = ref(0)

  // Vehicle whose stored odometers are shown. Until the connected vehicle reports its id, that is the last connected
  // one, shown but not counted into, so a different vehicle never adds distance to it.
  const odometerVehicleId = ref<string>()
  let odometerDirty = false
  let lastOdometerPoint: WaypointCoordinates | null = null

  // Whether the shown figures belong to the vehicle in front of the user: the connected one once its id is known, or
  // the last connected one while offline. A vehicle without BlueOS never reports an id, so it never gets figures.
  const areOdometersAvailable = computed(
    () =>
      odometerVehicleId.value !== undefined &&
      (!mainVehicleStore.isVehicleOnline || odometerVehicleId.value === mainVehicleStore.currentlyConnectedVehicleId)
  )

  const flushOdometers = async (): Promise<void> => {
    if (odometerVehicleId.value === undefined || !odometerDirty) return
    const vehicleId = odometerVehicleId.value
    const odometers = {
      totalMeters: totalTraveledDistanceMeters.value,
      missionMeters: missionTraveledDistanceMeters.value,
    }
    odometerDirty = false
    try {
      await saveVehicleOdometers(vehicleId, odometers)
    } catch (error) {
      console.error('Could not save the traveled distances.', error)
      if (odometerVehicleId.value === vehicleId) odometerDirty = true
      warnPositionHistoryStorage(t`Could not save the traveled distances. They may be lost when Cockpit closes.`)
    }
  }

  setInterval(flushOdometers, positionHistoryFlushInterval)
  window.addEventListener('beforeunload', flushOdometers)

  const lastConnectedVehicleId = localStorage.getItem(cockpitLastConnectedVehicleKey) || undefined
  const odometerTargetVehicleId = (): string | undefined =>
    mainVehicleStore.currentlyConnectedVehicleId ?? lastConnectedVehicleId

  watch(
    odometerTargetVehicleId,
    async (vehicleId) => {
      flushOdometers()
      odometerVehicleId.value = undefined
      lastOdometerPoint = null
      totalTraveledDistanceMeters.value = 0
      missionTraveledDistanceMeters.value = 0
      if (vehicleId === undefined) return
      try {
        const stored = await loadVehicleOdometers(vehicleId)
        if (odometerTargetVehicleId() !== vehicleId) return
        totalTraveledDistanceMeters.value = stored?.totalMeters ?? 0
        missionTraveledDistanceMeters.value = stored?.missionMeters ?? 0
        odometerVehicleId.value = vehicleId
      } catch (error) {
        console.error('Could not restore the traveled distances.', error)
        warnPositionHistoryStorage(t`Could not open the saved traveled distances. They will not be counted or saved.`)
      }
    },
    { immediate: true }
  )

  const accumulateOdometers = (newPoint: WaypointCoordinates): void => {
    const vehicleId = odometerVehicleId.value
    if (vehicleId === undefined || vehicleId !== mainVehicleStore.currentlyConnectedVehicleId) return
    const segmentMeters = lastOdometerPoint === null ? 0 : distanceInMeters(lastOdometerPoint, newPoint)
    if (lastOdometerPoint !== null && segmentMeters < minOdometerSegmentMeters) return
    lastOdometerPoint = newPoint
    totalTraveledDistanceMeters.value += segmentMeters
    odometerDirty = true

    // Mission distance must only accumulate while running an actual waypoint mission (AUTO).
    // GUIDED is also a "running" mode for the play/pause control but is used for ad-hoc GoTo
    // commands that should not contribute to the mission odometer.
    if (mainVehicleStore.mode === 'AUTO' && (mainVehicleStore.currentMissionSeq ?? 0) >= 1) {
      missionTraveledDistanceMeters.value += segmentMeters
    }
  }

  type ResetMissionDistanceOptions = {
    /**
     * When `true`, skip the `logUserAction` entry. Used by telemetry-driven callers (e.g. the
     * auto-reset watcher on `currentMissionSeq`) so those resets don't appear as user actions
     * in the system log. Defaults to `false`.
     */
    silent?: boolean
  }

  /**
   * Resets the mission odometer back to zero, so it starts counting again from the vehicle's
   * current position.
   * @param {ResetMissionDistanceOptions} [options] - Reset options; see the type for details.
   * @returns {void}
   */
  const resetMissionDistance = (options: ResetMissionDistanceOptions = {}): void => {
    if (!areOdometersAvailable.value) return
    if (!options.silent) logUserAction('Reset the mission traveled-distance odometer')
    missionTraveledDistanceMeters.value = 0
    odometerDirty = true
  }

  /**
   * Resets the total odometer back to zero, so it starts counting again from the vehicle's current
   * position. Unlike the mission odometer this is never reset automatically, so it only ever happens
   * on an explicit user request.
   * @returns {void}
   */
  const resetTotalDistance = (): void => {
    if (!areOdometersAvailable.value) return
    logUserAction('Reset the total traveled-distance odometer')
    totalTraveledDistanceMeters.value = 0
    odometerDirty = true
  }

  const moveWaypoint = (id: string, newCoordinates: WaypointCoordinates): void => {
    const waypoint = currentPlanningWaypoints.find((w) => w.id === id)
    if (waypoint === undefined) {
      throw Error(`Could not move waypoint. No waypoint with id ${id} was found.`)
    }
    Object.assign(
      currentPlanningWaypoints,
      currentPlanningWaypoints.map((w) => (w.id === id ? { ...w, ...{ coordinates: newCoordinates } } : w))
    )
  }

  const updateWaypoint = (id: string, newWaypoint: Waypoint): void => {
    const waypoint = currentPlanningWaypoints.find((w) => w.id === id)
    if (waypoint === undefined) {
      throw Error(`Could not update waypoint type. No waypoint with id ${id} was found.`)
    }
    Object.assign(
      currentPlanningWaypoints,
      currentPlanningWaypoints.map((w) => (w.id === id ? { ...w, ...newWaypoint } : w))
    )
  }

  const clearMission = (options?: {
    /**
     * Whether to assign a new automatic name and reset the mission start time. Defaults to true.
     */
    startNewMission?: boolean
  }): void => {
    currentPlanningWaypoints.splice(0)
    currentPlanningSurveys.splice(0)
    if (options?.startNewMission !== false) {
      cycleAutomaticMissionName({ startNewMission: true })
    }
  }

  const changeUsername = async (): Promise<void> => {
    let newUsername: string | undefined
    try {
      newUsername = await askForUsername()
    } catch (error) {
      console.error('Username not set. User dismissed dialog.')
      return
    }
    console.debug('Username set:', newUsername)

    // If the user cancels the prompt or sets a name with less than 3 chars, do nothing
    if (!newUsername || newUsername.trim().length < 3) {
      showDialog({
        title: t`Invalid username`,
        message: t`Username must be at least 3 characters long. No username was set. Auto-sync disabled.`,
        variant: 'error',
        maxWidth: 560,
      })
      return
    }

    username.value = newUsername
  }

  const setDefaultMapPosition = (center: WaypointCoordinates, zoom: number): void => {
    defaultMapCenter.value = [Number(center[0].toFixed(8)), Number(center[1].toFixed(8))]
    defaultMapZoom.value = zoom < 1 ? 1 : zoom > 19 ? 19 : zoom
  }

  let idLastConnectedVehicle: string | undefined = undefined
  let usernameOfferId: number | undefined
  watch(username, (newUsername) => {
    if (newUsername && usernameOfferId !== undefined) closeSnackbar(usernameOfferId)
  })
  watch(
    () => mainVehicleStore.currentlyConnectedVehicleId,
    async (newVehicleId) => {
      if (newVehicleId) {
        // Home can be written before the bag service answers with this id, so stamp it onto a claim that still has none.
        if (
          !homeMarkerVehicleId.value &&
          (homeMarkerSource.value === 'vehicle' || homeMarkerSource.value === 'operator')
        ) {
          homeMarkerVehicleId.value = newVehicleId
        }
        // If there's a username saved, assign it as the last connected user
        localStorage.setItem('cockpit-last-connected-user', username.value)
        if (username.value) {
          console.log(`Last connected user set to '${username.value}'.`)
        } else {
          console.log('No username set. Will not set last connected user.')
        }

        const vehicleChanged = idLastConnectedVehicle !== newVehicleId
        idLastConnectedVehicle = newVehicleId
        if (!username.value && (idLastConnectedVehicle === undefined || vehicleChanged)) {
          // If no username is set and vehicle is connected, ask the user to enter one
          if (usernameOfferId !== undefined) closeSnackbar(usernameOfferId)
          usernameOfferId = openSnackbar({
            message: t`No user is set, so your settings are not saved under your name.`,
            variant: 'warning',
            persistent: true,
            action: { label: t`Choose user`, handler: changeUsername },
          })
        }
      }
    },
    { immediate: true }
  )

  const getWaypointNumber = (id: string): number | string => {
    const waypointIndex = currentPlanningWaypoints.findIndex((wp) => wp.id === id)
    return waypointIndex !== -1 ? waypointIndex + 1 : ''
  }

  const clearDraft = (): void => {
    draftMission.value = {}
  }

  const persistDraft = (waypoints: Waypoint[]): void => {
    if (!hasLivePlanningMission(waypoints, currentPlanningSurveys)) {
      clearDraft()
      return
    }
    draftMission.value = {
      version: 0,
      settings: {
        mapCenter: defaultMapCenter.value,
        zoom: defaultMapZoom.value,
        currentWaypointAltitude: waypoints[0]?.altitude || 0,
        currentWaypointAltitudeRefType: waypoints[0]?.altitudeReferenceType || AltitudeReferenceType.RELATIVE_TO_HOME,
        ...cruiseSpeedSettings(plannedCruiseSpeed.value),
      },
      waypoints,
      surveys: [...currentPlanningSurveys],
    }
  }

  const setLastUploadedMission = (mission: CockpitMission): void => {
    lastUploadedMission.value = mission
  }

  const bumpVehicleMissionRevision = (wps: Waypoint[]): void => {
    vehicleMission.value = wps
    vehicleMissionRevision.value += 1
    cruiseSpeedIsCurrent = true
  }

  /**
   * Record the displayed home and which vehicle that claim is about.
   * @param { WaypointCoordinates } position Coordinates to show on the home marker
   * @param { HomeMarkerSource } source Where this position came from
   * @returns { void }
   */
  const setHomeMarker = (position: WaypointCoordinates, source: HomeMarkerSource): void => {
    homeMarkerPosition.value = position
    homeMarkerSource.value = source
    homeMarkerVehicleId.value = mainVehicleStore.currentlyConnectedVehicleId
  }

  /**
   * Draw the home marker from the first item of a mission restored from storage. Left alone if the displayed home came
   * from the connected vehicle or from the operator on that same vehicle. A claim about a different vehicle does not
   * block, so switching vehicles cannot leave the previous home stuck on the map.
   * @param { WaypointCoordinates } firstItemCoordinates Coordinates of the mission's first item
   * @returns { void }
   */
  const setHomeFromStoredMission = (firstItemCoordinates: WaypointCoordinates): void => {
    if (homeMarkerSource.value === 'vehicle' || homeMarkerSource.value === 'operator') {
      const connectedId = mainVehicleStore.currentlyConnectedVehicleId
      if (!connectedId || !homeMarkerVehicleId.value || homeMarkerVehicleId.value === connectedId) return
    }
    setHomeMarker(firstItemCoordinates, 'mission')
  }

  const addCommandToWaypoint = (waypointId: string, command: MissionCommand): void => {
    const waypoint = currentPlanningWaypoints.find((w) => w.id === waypointId)
    if (waypoint === undefined) {
      throw Error(`Could not add command to waypoint. No waypoint with id ${waypointId} was found.`)
    }
    waypoint.commands.push(command)
  }

  const removeCommandFromWaypoint = (waypointId: string, commandIndex: number): void => {
    const waypoint = currentPlanningWaypoints.find((w) => w.id === waypointId)
    if (waypoint === undefined) {
      throw Error(`Could not remove command from waypoint. No waypoint with id ${waypointId} was found.`)
    }
    if (commandIndex < 0 || commandIndex >= waypoint.commands.length) {
      throw Error(`Invalid command index ${commandIndex} for waypoint ${waypointId}.`)
    }
    // A waypoint must always keep at least one MAV_CMD_NAV_WAYPOINT, otherwise it is dropped on upload.
    if (isNavWaypointCommand(waypoint.commands[commandIndex]) && countNavWaypointCommands(waypoint.commands) <= 1) {
      throw Error(`Cannot remove the last MAV_CMD_NAV_WAYPOINT command from waypoint ${waypointId}.`)
    }
    waypoint.commands.splice(commandIndex, 1)
  }

  const updateWaypointCommand = (waypointId: string, commandIndex: number, updatedCommand: MissionCommand): void => {
    const waypoint = currentPlanningWaypoints.find((w) => w.id === waypointId)
    if (waypoint === undefined) {
      throw Error(`Could not update command in waypoint. No waypoint with id ${waypointId} was found.`)
    }
    if (commandIndex < 0 || commandIndex >= waypoint.commands.length) {
      throw Error(`Invalid command index ${commandIndex} for waypoint ${waypointId}.`)
    }
    const removesLastNavWaypoint =
      isNavWaypointCommand(waypoint.commands[commandIndex]) &&
      !isNavWaypointCommand(updatedCommand) &&
      countNavWaypointCommands(waypoint.commands) <= 1
    if (removesLastNavWaypoint) {
      throw Error(`Cannot remove the last MAV_CMD_NAV_WAYPOINT command from waypoint ${waypointId}.`)
    }
    waypoint.commands[commandIndex] = updatedCommand
  }

  const saveLastMapPosition = (zoom: number, mapCenter: WaypointCoordinates): void => {
    userLastMapZoom.value = zoom
    userLastMapCenter.value = mapCenter
  }

  // Home is seq 0, and a download folds every item before the first real waypoint into its commands
  const firstWaypointMissionSeq = computed<number>(() => vehicleMission.value[0]?.commands.length ?? 1)

  // Maps waypoints on MAVLink mission to their corresponding mission item seq (ignoring NON_NAV commands)
  const navMissionSeqByWaypointIndex = computed<number[]>(() => {
    const navigationSequence: number[] = []
    navigationSequence[0] = 0
    let seq = firstWaypointMissionSeq.value

    if (vehicleMission.value.length <= 1) {
      return navigationSequence
    }

    for (let idx = 1; idx < vehicleMission.value.length; idx += 1) {
      const waypoint = vehicleMission.value[idx]
      const commands = waypoint?.commands ?? []

      if (commands.length === 0) {
        navigationSequence[idx] = seq
        seq += 1
        continue
      }

      const startSeq = seq
      let navSeqForThisWp: number | undefined = undefined

      commands.forEach((cmd) => {
        if (cmd.type === 'MAVLINK_NAV_COMMAND' && navSeqForThisWp === undefined) {
          navSeqForThisWp = seq
        }
        seq += 1
      })

      navigationSequence[idx] = navSeqForThisWp ?? startSeq
    }

    return navigationSequence
  })

  const isMissionRunning = computed<boolean>(
    () => mainVehicleStore.mode === 'AUTO' || mainVehicleStore.mode === 'GUIDED'
  )

  // Keeps track of the current active waypoint on the mission
  const currentWpIndex = computed<number>(() => {
    const currentSeq = mainVehicleStore.currentMissionSeq ?? 0
    const navigationSequence = navMissionSeqByWaypointIndex.value
    let waypointIndex = 0
    1
    if (navigationSequence.length === 0) return 0

    for (let i = 0; i < navigationSequence.length; i += 1) {
      if (navigationSequence[i] <= currentSeq) {
        waypointIndex = i
      } else {
        break
      }
    }

    return waypointIndex
  })

  const currentWaypointOnMission = computed<number>(() => {
    return currentWpIndex.value
  })

  // Enables skipping back waypoints button
  const canSkipToPrevWp = computed<boolean>(() => {
    if (!mainVehicleStore.isVehicleOnline) return false
    return currentWaypointOnMission.value > 1
  })

  // Enables skipping forward waypoints button
  const canSkipToNextWp = computed<boolean>(() => {
    const navigationSequence = navMissionSeqByWaypointIndex.value

    if (!mainVehicleStore.isVehicleOnline || navigationSequence.length <= 1) return false

    return currentWaypointOnMission.value < navigationSequence.length - 1
  })

  /**
   * Makes the vehicle's mission continue from the given waypoint.
   * @param {number} wpIndex - Waypoint index on the vehicle mission, where 0 is home
   * @returns {Promise<void>} Resolves once the vehicle accepted the new current item
   */
  const skipToWaypointIndex = async (wpIndex: number): Promise<void> => {
    const targetSeq = navMissionSeqByWaypointIndex.value[wpIndex]
    if (!mainVehicleStore.isVehicleOnline) throw new Error(t`Vehicle is not online.`)
    if (targetSeq === undefined) throw new Error(t`Waypoint ${wpIndex} is not on the vehicle mission.`)
    await mainVehicleStore.setMissionCurrent(targetSeq)
  }

  const skipToWaypoint = async (delta: number): Promise<boolean> => {
    const navigationSequence = navMissionSeqByWaypointIndex.value
    const currentWp = currentWpIndex.value
    const maxWp = navigationSequence.length - 1
    const targetWp = Math.max(0, Math.min(maxWp, currentWp + delta))

    if (navigationSequence.length <= 1) return false
    if (targetWp === currentWp) return false

    try {
      await skipToWaypointIndex(targetWp)
    } catch (err) {
      return false
    }

    return true
  }

  const stopMission = async (): Promise<boolean> => {
    if (!mainVehicleStore.isVehicleOnline) return false
    try {
      await mainVehicleStore.pauseMission()
      await mainVehicleStore.setMissionCurrent(1)
      return true
    } catch (err) {
      return false
    }
  }

  // Only runs started from Cockpit are auto-ended, so a mission started from the RC or another GCS keeps its own ending
  // ponytail: the mark identifies the mission rather than the run, so after a relaunch the same mission restarted from
  // the RC or another GCS while Cockpit was closed is still auto-ended; a per-run id from the vehicle would lift this
  const autoEndMissionMark = useStorage<string | null>('cockpit-mission-auto-end-pending', null)
  let autoEndMissionSeq: number | undefined = undefined
  let autoEndRunGeneration = 0

  /**
   * Applies the active cruise speed to the vehicle as a live command.
   * @param {number | null} [speedMps] - Speed to apply; defaults to the current active cruise speed
   * @returns {Promise<void>}
   */
  const applyCruiseSpeed = async (speedMps: number | null = cruiseSpeed.value): Promise<void> => {
    if (speedMps === null) return
    const speed = Number(speedMps)
    if (!Number.isFinite(speed) || speed <= 0) return
    cruiseSpeed.value = speed
    cruiseSpeedIsCurrent = true
    if (!mainVehicleStore.isVehicleOnline) return
    await mainVehicleStore.setCruiseSpeed(speed)
  }

  // Entering a mode resets the autopilot's desired speed to its cruise-speed parameter, and a mission resumed mid-way
  // never replays the DO_CHANGE_SPEED uploaded with the first waypoint. Only AUTO is re-commanded, so a deliberately
  // slower Guided leg keeps the speed the pilot chose there.
  watch(
    () => mainVehicleStore.mode,
    (newMode) => {
      if (newMode !== 'AUTO' || cruiseSpeed.value === null || !cruiseSpeedIsCurrent) return
      applyCruiseSpeed().catch((err) => console.error('Failed to re-apply cruise speed on AUTO mode:', err))
    }
  )

  // Allow executing missions. A start that fails rejects with the vehicle's reason, which callers show the operator.
  const executeMissionOnVehicle = async (): Promise<void> => {
    mainVehicleStore.clearReachedMissionItems()
    await mainVehicleStore.startMission()
    targetAutoEndAtVehicleMissionEnd()
    // Re-apply the cruise speed on every start/resume so it is not lost after a pause cycle.
    await applyCruiseSpeed().catch((err) => console.error('Failed to apply cruise speed on mission start:', err))
  }

  const endRunIfLastNavReached = (): void => {
    if (autoEndMissionSeq === undefined || !isMissionRunning.value) return
    if (!mainVehicleStore.reachedMissionItemSequences.includes(autoEndMissionSeq)) return

    autoEndMissionMark.value = null
    autoEndMissionSeq = undefined
    mainVehicleStore.pauseMission().catch((err) => {
      console.error('Failed to end mission after reaching last waypoint:', err)
    })
  }

  // Read from the vehicle rather than the local copy, which another GCS may have replaced since Cockpit last fetched it
  const targetAutoEndAtVehicleMissionEnd = (relaunchMark?: string): void => {
    const generation = ++autoEndRunGeneration
    mainVehicleStore
      .fetchMission(async () => undefined)
      .then(() => {
        if (generation !== autoEndRunGeneration) return
        const items = mainVehicleStore.lastDownloadedMissionItems()
        const lastNavSeq = [...items].reverse().find((item) => item.command.type.startsWith('MAV_CMD_NAV_'))?.seq
        // ponytail: a jump after the last navigation item re-reaches it every lap, but reached items are only reported
        // once per arming, so those loops keep their plan's own ending until MISSION_CURRENT.mission_state is forwarded
        const loopsAfterLastNav = items.some(
          (item) => item.command.type.startsWith('MAV_CMD_DO_JUMP') && item.seq > (lastNavSeq ?? Infinity)
        )
        autoEndMissionSeq = loopsAfterLastNav ? undefined : lastNavSeq
        const target = items.find((item) => item.seq === autoEndMissionSeq)
        const mark = target ? `${items.length}:${target.seq}:${target.x}:${target.y}` : null
        // A relaunch only resumes the run when the vehicle still holds the mission this Cockpit started
        if (relaunchMark !== undefined && mark !== relaunchMark) autoEndMissionSeq = undefined
        autoEndMissionMark.value = autoEndMissionSeq === undefined ? null : mark
        endRunIfLastNavReached()
      })
      .catch((err) => console.error('Failed to read the mission on the vehicle, so this run will not auto-end:', err))
  }

  // Auto-end the run when the last navigation waypoint is reached
  watch(() => mainVehicleStore.reachedMissionItemSequences, endRunIfLastNavReached)

  // An unknown armed state (dropped link) or mode (before the first heartbeat after a restart) must not cancel the run
  watch(
    () =>
      mainVehicleStore.mode === undefined ? undefined : mainVehicleStore.isArmed !== false && isMissionRunning.value,
    (isRunActive) => {
      if (isRunActive === undefined) return
      if (isRunActive) {
        if (autoEndMissionMark.value !== null && autoEndMissionSeq === undefined) {
          targetAutoEndAtVehicleMissionEnd(autoEndMissionMark.value)
        }
        return
      }
      autoEndMissionMark.value = null
      autoEndMissionSeq = undefined
      autoEndRunGeneration += 1
    }
  )

  const requestMapClear = (): void => {
    mapClearRequestRevision.value += 1
  }

  const requestMapCenterOn = (coordinates: WaypointCoordinates, bounds?: GeoBbox): void => {
    mapCenterOnRequest.value = { coordinates, bounds, revision: (mapCenterOnRequest.value?.revision ?? 0) + 1 }
  }

  const requestMapMissionDownload = (): void => {
    mapDownloadRequestRevision.value += 1
  }

  watch(
    () => [...currentPlanningWaypoints],
    (wps) => persistDraft(wps),
    { deep: true }
  )
  // Clearing the draft is left to the waypoint watcher, since a speed synced in before the planner restores the draft
  // finds it empty.
  watch(plannedCruiseSpeed, () => {
    if (!hasLivePlanningMission(currentPlanningWaypoints, currentPlanningSurveys)) return
    persistDraft([...currentPlanningWaypoints])
  })

  // Maximum number of positions to store in the vehicle position history before simplifying
  const maxPositionHistorySize = useBlueOsStorage(
    'cockpit-vehicle-position-history-max-size',
    DEFAULT_MAX_POSITION_HISTORY_SIZE
  )

  /**
   * Simplifies the next unsimplified chunk of the vehicle position history using the
   * Ramer-Douglas-Peucker algorithm. The chunk starts at `simplifiedBoundary` and spans
   * one third of `maxPositionHistorySize`, ensuring each portion of the history is only
   * ever simplified once.
   * @returns {boolean} True if a chunk was simplified, false if no unsimplified data is available.
   */
  const simplifyNextChunk = (): boolean => {
    const history = vehiclePositionHistory.value
    const chunkSize = Math.floor(maxPositionHistorySize.value / 3)
    const chunkEnd = simplifiedBoundary + chunkSize

    if (simplifiedBoundary >= history.length - chunkSize || chunkEnd > history.length) return false

    const alreadySimplified = history.slice(0, simplifiedBoundary)
    const chunkSegment = history.slice(simplifiedBoundary, chunkEnd)
    const recentSegment = history.slice(chunkEnd)

    if (chunkSegment.length < 2) return false

    const simplifiedPoints = simplifyPath(chunkSegment)

    vehiclePositionHistory.value = [...alreadySimplified, ...simplifiedPoints, ...recentSegment]
    vehiclePositionHistoryRevision.value += 1
    simplifiedBoundary += simplifiedPoints.length
    return true
  }

  watch(
    () => [mainVehicleStore.coordinates?.latitude, mainVehicleStore.coordinates?.longitude] as const,
    ([lat, lng]) => {
      if (!lat || !lng) return
      const newPoint: WaypointCoordinates = [lat, lng]
      vehiclePositionHistory.value.push(newPoint)
      if (vehiclePositionHistory.value.length > maxPositionHistorySize.value) {
        const didSimplify = simplifyNextChunk()
        // Fallback: if no unsimplified chunk was available or RDP freed nothing, drop oldest point
        if (!didSimplify || vehiclePositionHistory.value.length > maxPositionHistorySize.value) {
          vehiclePositionHistory.value.shift()
          if (simplifiedBoundary > 0) simplifiedBoundary -= 1
        }
      }
      vehiclePositionHistoryRevision.value += 1
      positionHistoryDirty = true
      accumulateOdometers(newPoint)
    }
  )

  // Reset the mission odometer whenever the vehicle (re)starts the mission from the first waypoint.
  watch(
    () => mainVehicleStore.currentMissionSeq,
    (newSeq, oldSeq) => {
      // Telemetry-driven, not a user gesture, so the [UserAction] log is suppressed. An unknown
      // previous sequence means the first message after a page load or a reconnect, which is not the
      // vehicle moving onto the first waypoint.
      if (newSeq === 1 && oldSeq !== undefined && oldSeq !== 1) resetMissionDistance({ silent: true })
    }
  )

  watch(username, () => window.dispatchEvent(new CustomEvent('user-changed', { detail: { username: username.value } })))

  // Prefers the connected vehicle's type and falls back to the planned type for offline planning.
  // The fallback is gated on `isVehicleOnline` because `mainVehicleStore.vehicleType` is set on
  // heartbeat but never cleared on disconnect, so a plain `??` would keep returning the stale
  // last-connected type after the user goes offline.
  const effectiveVehicleType = computed<MavType | undefined>(() => {
    return mainVehicleStore.isVehicleOnline
      ? (mainVehicleStore.vehicleType as MavType | undefined)
      : plannedVehicleType.value ?? undefined
  })

  // When `payload.id` matches an existing entry that entry is updated in-place; otherwise a new
  // entry is prepended.
  const saveMissionToLibrary = (payload: {
    /**
     * Display name for the mission.
     */
    name: string
    /**
     * Optional description for the mission.
     */
    description: string
    /**
     * The mission data to persist.
     */
    mission: CockpitMission
    /**
     * Vehicle type the mission was planned for.
     */
    vehicleType?: MavType
    /**
     * Mission estimates captured at save time.
     */
    estimates?: MissionEstimatesSnapshot
    /**
     * Existing entry id to update, or undefined to create a new one.
     */
    id?: string
  }): SavedMission => {
    const now = Date.now()
    const thumbnailSvg = generateMissionThumbnailSvg(payload.mission)
    const existingIndex = payload.id ? savedMissions.value.findIndex((m) => m.id === payload.id) : -1

    if (existingIndex !== -1) {
      const existing = savedMissions.value[existingIndex]
      const updated: SavedMission = {
        ...payload.mission,
        id: existing.id,
        name: payload.name,
        description: payload.description,
        vehicleType: payload.vehicleType,
        createdAt: existing.createdAt,
        updatedAt: now,
        estimates: payload.estimates,
      }
      savedMissions.value.splice(existingIndex, 1, updated)
      setThumbnail(updated.id, thumbnailSvg)
      return updated
    }

    const created: SavedMission = {
      ...payload.mission,
      id: uuid(),
      name: payload.name,
      description: payload.description,
      vehicleType: payload.vehicleType,
      createdAt: now,
      updatedAt: now,
      estimates: payload.estimates,
    }
    savedMissions.value.unshift(created)
    setThumbnail(created.id, thumbnailSvg)
    return created
  }

  const deleteSavedMission = (id: string): void => {
    const index = savedMissions.value.findIndex((m) => m.id === id)
    if (index !== -1) savedMissions.value.splice(index, 1)
    removeThumbnail(id)
  }

  const toggleAlwaysShowWaypointNumbers = (): void => {
    alwaysShowWaypointNumbers.value = !alwaysShowWaypointNumbers.value
    logUserAction(`${alwaysShowWaypointNumbers.value ? 'Enabled' : 'Disabled'} always-visible waypoint numbers`)
  }

  const setShowMissionPathSignalStrength = (value: boolean): void => {
    showMissionPathSignalStrength.value = value
    logUserAction(`${value ? 'Enabled' : 'Disabled'} mission-path comms coverage coloring`)
  }

  return {
    username,
    lastConnectedUser,
    changeUsername,
    missionName,
    missionNameIsAutomatic,
    applyMissionName,
    lastMissionName,
    missionStartTime,
    currentPlanningWaypoints,
    currentPlanningSurveys,
    slideEventsEnabled,
    slideEventsCategoriesRequired,
    moveWaypoint,
    updateWaypoint,
    clearMission,
    defaultMapCenter,
    defaultMapZoom,
    userLastMapCenter,
    userLastMapZoom,
    saveLastMapPosition,
    setDefaultMapPosition,
    getWaypointNumber,
    mapOverlays,
    addMapOverlay,
    removeMapOverlay,
    mapOverlayFocusRequest,
    requestMapOverlayFocus,
    customTileProviders,
    addCustomTileProvider,
    removeCustomTileProvider,
    updateCustomTileProvider,
    userLastCustomMapProviderId,
    persistDraft,
    clearDraft,
    setLastUploadedMission,
    bumpVehicleMissionRevision,
    draftMission,
    lastUploadedMission,
    vehicleMission,
    vehicleMissionRevision,
    alwaysSwitchToFlightMode,
    showMissionCreationTips,
    showChecklistBeforeArm,
    showGridOnMissionPlanning,
    vehicleIconAppearance,
    alwaysShowWaypointNumbers,
    toggleAlwaysShowWaypointNumbers,
    showMissionEstimates,
    showMissionPathSignalStrength,
    setShowMissionPathSignalStrength,
    addCommandToWaypoint,
    removeCommandFromWaypoint,
    updateWaypointCommand,
    defaultCruiseSpeed,
    plannedCruiseSpeed,
    cruiseSpeed,
    applyCruiseSpeed,
    userLastMapTileProvider,
    defaultMapTileProvider,
    userLastMapShowSeamarks,
    userLastMapShowMarineProfile,
    mapFallbackBaseColor,
    mapFallbackNoiseIntensity,
    mapFallbackSeed,
    reseedMapFallback,
    followVehicleOnMap,
    stopMission,
    executeMissionOnVehicle,
    skipToWaypoint,
    skipToWaypointIndex,
    isMissionRunning,
    currentWpIndex,
    canSkipToPrevWp,
    canSkipToNextWp,
    currentWaypointOnMission,
    mapClearRequestRevision,
    mapCenterOnRequest,
    requestMapCenterOn,
    mapDownloadRequestRevision,
    requestMapClear,
    requestMapMissionDownload,
    vehiclePositionHistory,
    vehiclePositionHistoryRevision,
    isVehiclePositionHistoryPersistent,
    maxPositionHistorySize,
    clearVehicleHistory,
    totalTraveledDistanceMeters,
    missionTraveledDistanceMeters,
    areOdometersAvailable,
    resetMissionDistance,
    resetTotalDistance,
    pushUndoSnapshot,
    popUndoSnapshot,
    popRedoSnapshot,
    canUndo,
    canRedo,
    clearUndoStack,
    homeMarkerPosition,
    homeMarkerSource,
    homeMarkerVehicleId,
    setHomeMarker,
    setHomeFromStoredMission,
    plannedHomePosition,
    plannedHomeSetByOperator,
    plannedVehicleType,
    effectiveVehicleType,
    savedMissions,
    thumbnailUrlFor,
    saveMissionToLibrary,
    deleteSavedMission,
  }
})
