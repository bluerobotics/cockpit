import { defineStore } from 'pinia'
import { t } from 'ttag'
import { computed, ref, shallowRef, watch } from 'vue'

import { useBlueOsStorage } from '@/composables/settingsSyncer'
import { useSnackbar } from '@/composables/snackbar'
import { useMeasuredTerrainRecorder } from '@/composables/terrain/useMeasuredTerrainRecorder'
import { useTerrainVehicleLink } from '@/composables/terrain/useTerrainVehicleLink'
import { createVehicleFileStorage } from '@/composables/useVehicleFileStorage'
import { MavType } from '@/libs/connection/m2r/messages/mavlink2rest-enum'
import { BATHYMETRY_SOURCES } from '@/libs/terrain/bathymetry'
import {
  configureTerrainService,
  effectiveTerrainSource,
  isTerrainSourceAvailable,
} from '@/libs/terrain/elevation-service'
import { measuredTerrainCsv } from '@/libs/terrain/measured-terrain'
import { type VehicleTerrainParameters, TERRAIN_PERFORMANCE_PARAMETERS } from '@/libs/terrain/mission-terrain'
import {
  type OfflineTerrainProgress,
  downloadOfflineTerrain,
  MAX_OFFLINE_TERRAIN_TILES,
  offlineTerrainPlan,
} from '@/libs/terrain/offline'
import { isValidTileUrlTemplate, TERRAIN_SOURCES } from '@/libs/terrain/sources'
import { NO_SURVEY_SENSOR } from '@/libs/terrain/survey-sensors'
import { type TerrainCacheSummary, clearTerrainCache, summarizeTerrainCache } from '@/libs/terrain/tile-store'
import type { TerrainTileBounds } from '@/libs/terrain/tiles'
import { type TideStation, type WaterLevelPoint, fetchTidePredictions, waterLevelAt } from '@/libs/terrain/water-level'
import { useMainVehicleStore } from '@/stores/mainVehicle'
import { useMissionStore } from '@/stores/mission'
import type { BathymetrySourceId, TerrainDatasetMeta, TerrainSettings, TerrainSourceId } from '@/types/terrain'

export const DEFAULT_TERRAIN_SETTINGS: TerrainSettings = {
  sourceId: 'copernicus',
  bathymetrySourceId: 'auto',
  customUrlTemplate: '',
  customMaxZoom: 15,
  minimumClearanceM: 10,
  minimumUnderKeelM: 0.5,
  vesselDraftM: 0.3,
  waterLevelOffsetM: 0,
  tideStationId: '',
  tideRangeM: 2,
  raisePlacedWaypoints: false,
  checkTerrainOnUpload: true,
  resolveTerrainOnUpload: false,
  terrainFollowToleranceM: 5,
  aimRoiAtGround: false,
  serveTerrainToVehicle: true,
  measuredTerrainEnabled: true,
  recordMeasuredTerrain: false,
  useMeasuredTerrain: true,
  camera: {
    id: NO_SURVEY_SENSOR,
    sensorWidthMm: 13.2,
    focalLengthMm: 8.8,
    imageWidthPx: 5472,
    targetSideOverlapPercent: 70,
    visibilityM: 10,
  },
  surveySensor: {
    id: NO_SURVEY_SENSOR,
    custom: { facing: 'down', acrossDeg: 30, verticalDeg: 20, tiltDeg: 20, offsetM: 0 },
    rangeM: 50,
    overlapPercent: 20,
    assumedDepthM: 0,
  },
  radioFrequencyMhz: 2400,
  visualObservers: [],
  visualRangeM: 500,
  cloudBaseM: 0,
}

export const useTerrainStore = defineStore('terrain', () => {
  const { openSnackbar } = useSnackbar()
  const vehicleStore = useMainVehicleStore()

  // Shared with every computer flying the vehicle: the model, thresholds and observers describe the
  // operating area and the vehicle, nothing that belongs to one machine.
  const settings = useBlueOsStorage<TerrainSettings>('cockpit-terrain-settings-v1', DEFAULT_TERRAIN_SETTINGS)
  const missionStore = useMissionStore()

  /** Vehicle type the terrain is planned for: the effective one, else the last flown, else unknown (planned as a boat). */
  const planningVehicleType = computed<MavType | undefined>(
    () => missionStore.effectiveVehicleType ?? vehicleStore.lastConnectedVehicleType ?? undefined
  )

  // Settings saved, or synced from a Cockpit, before a field existed lack it, and the panels read every field.
  watch(
    settings,
    (value) => {
      if (Object.keys(DEFAULT_TERRAIN_SETTINGS).every((key) => key in value)) return
      settings.value = { ...DEFAULT_TERRAIN_SETTINGS, ...value }
    },
    { immediate: true }
  )

  /** Terrain source chosen, the default for an id this version does not know, as synced from another Cockpit. */
  const sourceId = computed<TerrainSourceId>(() =>
    settings.value.sourceId in TERRAIN_SOURCES ? settings.value.sourceId : DEFAULT_TERRAIN_SETTINGS.sourceId
  )

  /** Bathymetry read under water, automatic by area on settings saved before it could be chosen. */
  const bathymetrySourceId = computed<BathymetrySourceId>(() =>
    settings.value.bathymetrySourceId in BATHYMETRY_SOURCES ? settings.value.bathymetrySourceId : 'auto'
  )

  watch(
    () =>
      [
        sourceId.value,
        bathymetrySourceId.value,
        settings.value.customUrlTemplate,
        settings.value.customMaxZoom,
      ] as const,
    ([source, bathymetry, customUrlTemplate, customMaxZoom]) =>
      configureTerrainService({ sourceId: source, bathymetrySourceId: bathymetry, customUrlTemplate, customMaxZoom }),
    { immediate: true }
  )

  /** Source actually read on this computer, Tilezen when the chosen one needs Cockpit Standalone. */
  const effectiveSourceId = computed<TerrainSourceId>(() =>
    effectiveTerrainSource(sourceId.value, settings.value.customUrlTemplate)
  )

  /** Information on the source actually read. */
  const effectiveSource = computed(() => TERRAIN_SOURCES[effectiveSourceId.value])

  /** Why the chosen source is not the one read, when it is not. */
  const sourceFallbackReason = computed<string | null>(() => {
    const { customUrlTemplate } = settings.value
    if (sourceId.value === 'custom' && !isValidTileUrlTemplate(customUrlTemplate)) {
      return t`The custom tile address needs http(s) and the {z}, {x} and {y} placeholders.`
    }
    if (!isTerrainSourceAvailable(sourceId.value, customUrlTemplate)) {
      const sourceLabel = TERRAIN_SOURCES[sourceId.value].label
      return t`${sourceLabel} is available in Cockpit Standalone, so Cockpit Lite reads Tilezen instead.`
    }
    return null
  })

  /** Terrain kept on this computer, null while it is read and undefined when it could not be. */
  const cacheSummary = ref<TerrainCacheSummary | null | undefined>(null)
  const downloadProgress = ref<OfflineTerrainProgress | null>(null)
  let downloadController: AbortController | null = null

  const refreshCacheSummary = async (): Promise<void> => {
    try {
      cacheSummary.value = await summarizeTerrainCache()
    } catch (error) {
      cacheSummary.value = undefined
      console.warn('Could not read the terrain cache size:', error)
    }
  }

  const clearCache = async (): Promise<void> => {
    try {
      await clearTerrainCache()
      openSnackbar({ variant: 'success', message: t`Stored terrain cleared.`, duration: 3000 })
    } catch (error) {
      openSnackbar({ variant: 'error', message: t`Could not clear the stored terrain: ${error}`, duration: 5000 })
    }
    await refreshCacheSummary()
  }

  /**
   * Keeps the terrain over an area on this computer, so every terrain check works there offline.
   * @param {TerrainTileBounds} bounds Area to keep.
   * @returns {Promise<void>}
   */
  const downloadArea = async (bounds: TerrainTileBounds): Promise<void> => {
    if (downloadController) return
    const plan = offlineTerrainPlan(bounds, effectiveSourceId.value, bathymetrySourceId.value)
    if (plan.length > MAX_OFFLINE_TERRAIN_TILES) {
      const message = t`That area needs ${plan.length} terrain tiles; zoom in to under ${MAX_OFFLINE_TERRAIN_TILES}.`
      openSnackbar({ variant: 'warning', message, duration: 6000 })
      return
    }
    downloadController = new AbortController()
    downloadProgress.value = { done: 0, failed: 0, total: plan.length }
    try {
      const result = await downloadOfflineTerrain(plan, downloadController.signal, (progress) => {
        downloadProgress.value = progress
      })
      const cancelled = downloadController.signal.aborted
      const stored =
        result.failed > 0
          ? t`${result.done} of ${result.total} terrain tiles stored for offline use, ${result.failed} could not be downloaded.`
          : t`${result.done} of ${result.total} terrain tiles stored for offline use.`
      const variant = result.failed > 0 || cancelled ? 'warning' : 'success'
      openSnackbar({ variant, message: cancelled ? t`Cancelled: ${stored}` : stored, duration: 5000 })
    } catch (error) {
      openSnackbar({
        variant: 'error',
        message: t`Could not store the terrain for offline use: ${error}`,
        duration: 5000,
      })
    } finally {
      downloadController = null
      downloadProgress.value = null
      void refreshCacheSummary()
    }
  }

  const cancelDownload = (): void => downloadController?.abort()

  /** Climb and return parameters of the connected vehicle, read once per connection. */
  const vehicleParameters = ref<VehicleTerrainParameters>({})
  watch(
    () => (vehicleStore.isVehicleOnline ? vehicleStore.mainVehicle : undefined),
    async (vehicle) => {
      vehicleParameters.value = {}
      if (!vehicle) return
      const values = await Promise.all(
        TERRAIN_PERFORMANCE_PARAMETERS.map((name) => vehicle.requestParameterValue(name))
      )
      if (vehicleStore.mainVehicle !== vehicle) return
      const read: VehicleTerrainParameters = {}
      TERRAIN_PERFORMANCE_PARAMETERS.forEach((name, index) => {
        if (values[index] !== undefined) read[name] = values[index]
      })
      vehicleParameters.value = read
    },
    { immediate: true }
  )

  const tidePredictions = ref<WaterLevelPoint[]>([])
  const tideStation = shallowRef<TideStation | null>(null)
  const loadingTide = ref(false)
  const tideError = ref<string | null>(null)
  let tideRun = 0

  /**
   * Reads a station's tide over one or more time windows, replacing what was loaded; a later call supersedes one
   * still running.
   * @param {string} stationId Tide service id, as `source/id`, or empty to drop the loaded tide.
   * @param {[number, number][]} windows First and last moments of each window, in milliseconds since the epoch.
   * @returns {Promise<void>}
   */
  const loadTide = async (stationId: string, windows: [number, number][]): Promise<void> => {
    const run = ++tideRun
    tidePredictions.value = []
    tideStation.value = null
    tideError.value = null
    loadingTide.value = stationId !== ''
    if (!stationId) return
    const results = await Promise.allSettled(
      windows.map(([fromMs, toMs]) => fetchTidePredictions(stationId, fromMs, toMs))
    )
    if (run !== tideRun) return
    // A failed window, usually the far mission day, keeps the others, so the water level now does not depend on it.
    const loaded = results.flatMap((result) => (result.status === 'fulfilled' ? [result.value] : []))
    const failed = results.find((result): result is PromiseRejectedResult => result.status === 'rejected')
    tidePredictions.value = loaded.flatMap(({ predictions }) => predictions).sort((a, b) => a.timeMs - b.timeMs)
    tideStation.value = loaded[0]?.station ?? null
    if (failed) tideError.value = String(failed.reason)
    loadingTide.value = false
  }

  /**
   * Water surface height now: the configured offset plus the predicted tide, when loaded.
   * @returns {number} Meters above the terrain model's sea level.
   */
  const waterLevelNowM = (): number =>
    settings.value.waterLevelOffsetM + (waterLevelAt(tidePredictions.value, Date.now()) ?? 0)
  // Set by the terrain dock while a mission start time or a later day is planned, and never persisted.
  const plannedWaterLevelM = ref<number | null>(null)
  /**
   * Water surface height the mission is planned for: the most cautious one over the planned mission while a start time
   * or a later day is set, otherwise the one now.
   * @returns {number} Meters above the terrain model's sea level.
   */
  const planningWaterLevelM = (): number => plannedWaterLevelM.value ?? waterLevelNowM()
  const vehicleLink = useTerrainVehicleLink(settings)
  // Serving is passive: the vehicle holds Cockpit's terrain only once it has asked for some and received it.
  const servesVehicleTerrain = computed(
    () => settings.value.serveTerrainToVehicle && vehicleLink.servedBlocks.value > 0
  )
  const recorder = useMeasuredTerrainRecorder(settings, waterLevelNowM)

  /**
   * Measured terrain as CSV, for bathymetry and ground survey archives.
   * @returns {string} CSV text.
   */
  const measuredCsv = (): string => measuredTerrainCsv(recorder.measured, settings.value.waterLevelOffsetM)

  // A survey of a site is worth keeping with the mission that flew it, so the datasets live on the vehicle the
  // way hazard loads and mission thumbnails do: metadata in settings, the GeoJSON itself as a file.
  const terrainLibrary = createVehicleFileStorage<TerrainDatasetMeta>({
    settingsKey: 'cockpit-terrain-library-v1',
    indexedDbStoreName: 'cockpit-terrain-library',
    vehicleSubfolder: 'terrain-library',
    mimeType: 'application/geo+json',
    fileExtension: 'geojson',
  })

  return {
    settings,
    sourceId,
    bathymetrySourceId,
    effectiveSourceId,
    effectiveSource,
    sourceFallbackReason,
    planningVehicleType,
    cacheSummary,
    refreshCacheSummary,
    clearCache,
    downloadProgress,
    downloadArea,
    cancelDownload,
    servesVehicleTerrain,
    servedBlocks: vehicleLink.servedBlocks,
    lastRequestAtMs: vehicleLink.lastRequestAtMs,
    lastReport: vehicleLink.lastReport,
    checkVehicleTerrain: vehicleLink.checkVehicleTerrain,
    measured: recorder.measured,
    measuredVersion: recorder.measuredVersion,
    receivingRange: recorder.receivingRange,
    clearMeasured: recorder.clearMeasured,
    importMeasured: recorder.importMeasured,
    measuredCsv,
    terrainDatasets: terrainLibrary.entries,
    terrainDatasetUrl: terrainLibrary.urlFor,
    addTerrainDataset: terrainLibrary.add,
    removeTerrainDataset: terrainLibrary.remove,
    vehicleParameters,
    tidePredictions,
    tideStation,
    loadingTide,
    tideError,
    loadTide,
    waterLevelNowM,
    plannedWaterLevelM,
    planningWaterLevelM,
  }
})
