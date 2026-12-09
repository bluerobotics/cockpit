<template>
  <div class="rovSideView">
    <canvas
      ref="canvasRef"
      :height="smallestDimension"
      :width="smallestDimension"
      class="rounded-[15%] bg-slate-950/70"
    ></canvas>
  </div>
  <v-dialog
    v-model="widgetStore.widgetManagerVars(widget.hash).configMenuOpen"
    min-width="min(400px, calc(100% - 48px))"
    max-width="45%"
  >
    <v-card class="pa-4" :style="interfaceStore.globalGlassMenuStyles">
      <v-card-title class="text-center">{{ t`ROV side view config` }}</v-card-title>
      <v-btn
        class="absolute top-3 right-0 text-lg rounded-full"
        variant="text"
        size="small"
        icon
        :aria-label="t`Close`"
        @click="widgetStore.widgetManagerVars(widget.hash).configMenuOpen = false"
      >
        <v-icon>mdi-close</v-icon>
      </v-btn>
      <v-card-text>
        <div class="grid gap-x-4 gap-y-4" :class="interfaceStore.isOnPhoneScreen ? 'grid-cols-1' : 'grid-cols-2'">
          <DataSourceSelect
            :config="pitchSourceConfig"
            :presets="pitchSourceOptions"
            :label="t`Pitch source`"
            :custom-hint="t`Any numeric data lake variable, read in degrees when it has no unit`"
          />
          <v-select
            v-model="widget.options.cameraTiltSource"
            :items="cameraTiltSourceOptions"
            :label="t`Camera tilt source`"
            :hint="t`Auto uses the first source that is reporting`"
            persistent-hint
            theme="dark"
            variant="outlined"
            density="compact"
            @update:model-value="logOptionChange('camera tilt source', $event)"
          />
          <v-select
            v-model="widget.options.cameraTiltFrame"
            :items="cameraTiltFrameOptions"
            :label="t`Camera tilt is reported relative to`"
            :hint="t`Use Horizon for gimbals that stabilise themselves`"
            persistent-hint
            theme="dark"
            variant="outlined"
            density="compact"
            @update:model-value="logOptionChange('camera tilt frame', $event)"
          />
          <v-autocomplete
            v-model="widget.options.cameraTiltVariableId"
            :items="availableDataLakeNumberVariables"
            item-title="name"
            item-value="id"
            :value-comparator="isSameDataLakeVariableId"
            :label="t`Camera tilt data lake variable`"
            :hint="t`Read in degrees when it has no unit`"
            persistent-hint
            theme="dark"
            variant="outlined"
            density="compact"
            clearable
            prepend-inner-icon="mdi-magnify"
            @update:model-value="logOptionChange('camera tilt data lake variable', $event)"
          />
        </div>
        <v-slider
          v-model="widget.options.cameraFOV"
          class="mt-4"
          color="white"
          :label="t`Camera vertical FOV`"
          :min="20"
          :max="180"
          thumb-label
          @end="logOptionChange('camera vertical FOV', $event)"
        />
        <div class="flex justify-center gap-x-8">
          <v-switch
            v-model="widget.options.showValues"
            class="ma-1"
            :label="t`Show values`"
            :color="widget.options.showValues ? 'white' : undefined"
            hide-details
            @update:model-value="logOptionChange('show values', $event)"
          />
          <v-switch
            v-model="widget.options.showMountLimits"
            class="ma-1"
            :label="t`Show mount limits`"
            :color="widget.options.showMountLimits ? 'white' : undefined"
            hide-details
            @update:model-value="logOptionChange('show mount limits', $event)"
          />
        </div>
        <div
          v-if="widget.options.showMountLimits"
          class="grid gap-x-4 mt-2"
          :class="interfaceStore.isOnPhoneScreen ? 'grid-cols-1' : 'grid-cols-2'"
        >
          <v-text-field
            :model-value="widget.options.mountMinTiltDeg"
            type="number"
            :label="t`Mount min tilt`"
            suffix="°"
            variant="outlined"
            density="compact"
            hide-details
            @update:model-value="widget.options.mountMinTiltDeg = tiltLimitFromInput($event)"
            @change="logOptionChange('mount min tilt', widget.options.mountMinTiltDeg)"
          />
          <v-text-field
            :model-value="widget.options.mountMaxTiltDeg"
            type="number"
            :label="t`Mount max tilt`"
            suffix="°"
            variant="outlined"
            density="compact"
            hide-details
            @update:model-value="widget.options.mountMaxTiltDeg = tiltLimitFromInput($event)"
            @change="logOptionChange('mount max tilt', widget.options.mountMaxTiltDeg)"
          />
        </div>
      </v-card-text>
      <v-divider class="opacity-20 border-[#fafafa]" />
      <v-card-actions>
        <div class="flex w-full justify-end">
          <v-btn variant="text" @click="widgetStore.widgetManagerVars(widget.hash).configMenuOpen = false">
            {{ t`Close` }}
          </v-btn>
        </div>
      </v-card-actions>
    </v-card>
  </v-dialog>
</template>

<script setup lang="ts">
import { useWindowSize } from '@vueuse/core'
import { t } from 'ttag'
import { computed, nextTick, onBeforeMount, onBeforeUnmount, onMounted, reactive, ref, toRefs, watch } from 'vue'

import blueRovModelUrl from '@/assets/vehicles/models/bluerov2.glb?url'
import DataSourceSelect from '@/components/DataSourceSelect.vue'
import { useDataLakeVariable } from '@/composables/useDataLakeVariable'
import { useDataSourceConfig } from '@/composables/useDataSourceConfig'
import { useResolvedDataLakeTemplate } from '@/composables/useResolvedDataLakeTemplate'
import {
  type DataLakeVariable,
  getAllDataLakeVariablesInfo,
  getDataLakeVariableLastUpdateTimestamp,
  isSameDataLakeVariableId,
  listenToDataLakeVariablesInfoChanges,
  unlistenToDataLakeVariablesInfoChanges,
} from '@/libs/actions/data-lake'
import {
  type CameraTiltSample,
  type CameraTiltSourceMode,
  CameraTiltFrame,
  cameraTiltRelativeToVehicle,
  CameraTiltSource,
  mountTiltLimits,
  reachedTiltLimit,
  selectCameraTiltSample,
} from '@/libs/camera-tilt'
import { defaultPitchVariableId, pitchDataSource, pitchSourceOptions } from '@/libs/data-sources/attitude'
import { mergeDataSourceOptions } from '@/libs/data-sources/source-options'
import { datalogger, DatalogVariable } from '@/libs/sensors-logging'
import { tweenTo } from '@/libs/tween'
import { convertValueTo } from '@/libs/units'
import { radians, resetCanvas } from '@/libs/utils'
import type { SideViewRenderer } from '@/libs/vehicle/side-view-renderer'
import { useAppInterfaceStore } from '@/stores/appInterface'
import { useWidgetManagerStore } from '@/stores/widgetManager'
import type { Point2D } from '@/types/general'
import type { Widget } from '@/types/widgets'

const widgetStore = useWidgetManagerStore()
const interfaceStore = useAppInterfaceStore()

const props = defineProps<{
  /**
   * Widget reference
   */
  widget: Widget
}>()
const widget = toRefs(props).widget

// ArduPilot sets GIMBAL_DEVICE_FLAGS_PITCH_LOCK on every mount, but its servo mounts report the tilt relative to
// the hull, so the frame is the user's choice rather than read from that flag.
const defaultOptions = {
  pitchVariableId: defaultPitchVariableId,
  useCustomPitchVariable: false,
  cameraTiltSource: 'auto' as CameraTiltSourceMode,
  cameraTiltFrame: CameraTiltFrame.Vehicle,
  gimbalTiltVariableId: '/mavlink/{{autopilotSystemId}}/1/cameraTiltDeg',
  mountPitchVariableId: '/mavlink/{{autopilotSystemId}}/1/MOUNT_STATUS/pointing_a',
  cameraTiltVariableId: null as string | null,
  cameraFOV: 64,
  showValues: true,
  showMountLimits: true,
  mountMinTiltDeg: -45 as number | null,
  mountMaxTiltDeg: 45 as number | null,
}

onBeforeMount(() => {
  widget.value.options = mergeDataSourceOptions(defaultOptions, widget.value.options, [pitchDataSource])
})

datalogger.registerUsage(DatalogVariable.pitch)

const cameraTiltSourceOptions = [
  { title: t`Auto`, value: 'auto' },
  { title: t`Gimbal attitude`, value: CameraTiltSource.GimbalAttitude },
  { title: t`Mount status`, value: CameraTiltSource.MountStatus },
  { title: t`Data lake variable`, value: CameraTiltSource.DataLake },
]
const cameraTiltFrameOptions = [
  { title: t`Vehicle`, value: CameraTiltFrame.Vehicle },
  { title: t`Horizon`, value: CameraTiltFrame.Horizon },
]

const logOptionChange = (option: string, value: unknown): void => {
  logUserAction(`Set the ROV side view ${option} to '${value}'`)
}

// A cleared field turns its limit off
const tiltLimitFromInput = (value: string): number | null => {
  if (value.trim() === '') return null
  const limit = Number(value)
  return Number.isFinite(limit) ? limit : null
}

const pitchSourceConfig = useDataSourceConfig({
  widget,
  isConfigMenuOpen: () => widgetStore.widgetManagerVars(widget.value.hash).configMenuOpen,
  source: pitchDataSource,
  defaultVariableId: defaultPitchVariableId,
  sourceName: 'pitch',
})
const { value: rawPitch, unit: pitchUnit } = useDataLakeVariable(pitchSourceConfig.resolvedVariableId)

const availableDataLakeVariables = ref<DataLakeVariable[]>(Object.values(getAllDataLakeVariablesInfo()))
const availableDataLakeNumberVariables = computed(() =>
  availableDataLakeVariables.value.filter((variable) => variable.type === 'number')
)
const dataLakeVariableInfoListenerId = listenToDataLakeVariablesInfoChanges((variables) => {
  availableDataLakeVariables.value = Object.values(variables)
})

// Published from GIMBAL_DEVICE_ATTITUDE_STATUS
const resolvedGimbalTiltId = useResolvedDataLakeTemplate(() => widget.value.options.gimbalTiltVariableId)
const resolvedMountPitchId = useResolvedDataLakeTemplate(() => widget.value.options.mountPitchVariableId)
const customTiltId = (): string | undefined => widget.value.options.cameraTiltVariableId ?? undefined

const { value: rawGimbalTilt, unit: gimbalTiltUnit } = useDataLakeVariable(resolvedGimbalTiltId)
const { value: rawMountPitch, unit: mountPitchUnit } = useDataLakeVariable(resolvedMountPitchId)
const { value: rawCustomTilt, unit: customTiltUnit } = useDataLakeVariable(customTiltId)

const gimbalTiltDeg = computed(() => {
  if (typeof rawGimbalTilt.value !== 'number') return undefined
  return convertValueTo(rawGimbalTilt.value, gimbalTiltUnit.value ?? 'deg', 'deg')
})
// MOUNT_STATUS states pointing_a in centidegrees, which the variable only carries once its unit was looked up
const mountTiltDeg = computed(() => {
  if (typeof rawMountPitch.value !== 'number') return undefined
  return convertValueTo(rawMountPitch.value, mountPitchUnit.value ?? 'cdeg', 'deg')
})
const customTiltDeg = computed(() => {
  if (typeof rawCustomTilt.value !== 'number') return undefined
  return convertValueTo(rawCustomTilt.value, customTiltUnit.value, 'deg')
})

const tiltSample = (tiltDeg: number | undefined, variableId: string | undefined): CameraTiltSample | undefined => {
  const timestampMs = variableId ? getDataLakeVariableLastUpdateTimestamp(variableId) : undefined
  if (tiltDeg === undefined || timestampMs === undefined) return undefined
  return { tiltDeg, timestampMs }
}

const reportedTiltDeg = ref<number | undefined>()

// Data lake timestamps are on the performance clock
const refreshReportedTilt = (): void => {
  const samples = {
    [CameraTiltSource.GimbalAttitude]: tiltSample(gimbalTiltDeg.value, resolvedGimbalTiltId.value),
    [CameraTiltSource.MountStatus]: tiltSample(mountTiltDeg.value, resolvedMountPitchId.value),
    [CameraTiltSource.DataLake]: tiltSample(customTiltDeg.value, customTiltId()),
  }
  const tilt = selectCameraTiltSample(samples, widget.value.options.cameraTiltSource, performance.now())?.tiltDeg
  if (tilt === undefined || reportedTiltDeg.value === undefined || Math.abs(tilt - reportedTiltDeg.value) > 0.1) {
    reportedTiltDeg.value = tilt
  }
}

watch([gimbalTiltDeg, mountTiltDeg, customTiltDeg, () => widget.value.options.cameraTiltSource], refreshReportedTilt, {
  immediate: true,
})

// A source that stops reporting, or keeps sending the same value, changes nothing that would refresh it
const staleTiltCheckInterval = setInterval(refreshReportedTilt, 1000)

onBeforeUnmount(() => {
  clearInterval(staleTiltCheckInterval)
  unlistenToDataLakeVariablesInfoChanges(dataLakeVariableInfoListenerId)
})

/**
 * Deal with high frequency update and decrease cpu usage when drawing low degrees changes
 */
const pitchAngleDeg = ref(0)
watch(
  rawPitch,
  (newPitch) => {
    if (typeof newPitch !== 'number') return
    const deg = convertValueTo(newPitch, pitchUnit.value, 'deg')
    if (Math.abs(deg - pitchAngleDeg.value) > 0.1) {
      pitchAngleDeg.value = deg
    }
  },
  { immediate: true }
)

const relativeTiltDeg = computed(() => {
  if (reportedTiltDeg.value === undefined) return undefined
  return cameraTiltRelativeToVehicle(reportedTiltDeg.value, pitchAngleDeg.value, widget.value.options.cameraTiltFrame)
})

const mountLimits = computed(() => {
  if (!widget.value.options.showMountLimits) return undefined
  const limits = mountTiltLimits(widget.value.options.mountMinTiltDeg, widget.value.options.mountMaxTiltDeg)
  return limits.min === undefined && limits.max === undefined ? undefined : limits
})

const reachedLimit = computed(() => {
  if (relativeTiltDeg.value === undefined || mountLimits.value === undefined) return undefined
  return reachedTiltLimit(relativeTiltDeg.value, mountLimits.value.min, mountLimits.value.max)
})

// eslint-disable-next-line jsdoc/require-jsdoc
type RenderVariables = { pitchDegrees: number; cameraTiltDegrees: number }
// Object used to store current render state
const renderVariables = reactive<RenderVariables>({ pitchDegrees: 0, cameraTiltDegrees: 0 })

watch(
  pitchAngleDeg,
  () => {
    tweenTo(renderVariables, 0.1, { pitchDegrees: pitchAngleDeg.value })
  },
  { immediate: true }
)

watch(
  relativeTiltDeg,
  (tilt) => {
    if (tilt !== undefined) tweenTo(renderVariables, 0.1, { cameraTiltDegrees: tilt })
  },
  { immediate: true }
)

const canvasRef = ref<HTMLCanvasElement | undefined>()

// Make canvas size follows window resizing
const { width: windowWidth, height: windowHeight } = useWindowSize()
const width = computed(() => widget.value.size.width * windowWidth.value)
const height = computed(() => widget.value.size.height * windowHeight.value)

// Calculates the smallest between the widget dimensions, so we can keep the inner content always inside it, without overlays
const smallestDimension = computed(() => (width.value < height.value ? width.value : height.value))

const coneRgb = '251, 191, 36'
const limitRgb = '249, 115, 22'
const coneColor = `rgb(${coneRgb})`
const limitColor = `rgb(${limitRgb})`

const signedDegrees = (angle: number): string => `${angle > 0 ? '+' : ''}${Math.round(angle)}°`

// Same proportions as the Compass widget
const drawRing = (ctx: CanvasRenderingContext2D, radius: number, halfCanvasSize: number, lineWidth: number): void => {
  const majorTickStart = 0.55 * halfCanvasSize
  const drawTicks = (stepDegrees: number, innerRadius: number): void => {
    for (let angle = 0; angle < 360; angle += stepDegrees) {
      const [cos, sin] = [Math.cos(radians(angle)), Math.sin(radians(angle))]
      ctx.beginPath()
      ctx.moveTo(innerRadius * cos, innerRadius * sin)
      ctx.lineTo(radius * cos, radius * sin)
      ctx.stroke()
    }
  }
  ctx.save()
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.35)'
  ctx.lineWidth = 0.25 * lineWidth
  ctx.beginPath()
  ctx.moveTo(-halfCanvasSize, 0)
  ctx.lineTo(halfCanvasSize, 0)
  ctx.stroke()
  ctx.strokeStyle = 'white'
  drawTicks(10, 1.1 * majorTickStart)
  ctx.lineWidth = lineWidth
  drawTicks(45, majorTickStart)
  ctx.beginPath()
  ctx.arc(0, 0, radius, 0, radians(360))
  ctx.stroke()
  ctx.restore()
}

// Stands in for the 3D model until it loads, or when WebGL is unavailable
const drawVehicleOutline = (ctx: CanvasRenderingContext2D, r: number, lineWidth: number): void => {
  ctx.save()
  ctx.lineWidth = 0.5 * lineWidth
  ctx.fillStyle = 'rgb(71, 85, 105)'
  ctx.beginPath()
  ctx.roundRect(-0.77 * r, -0.385 * r, 1.54 * r, 0.77 * r, 0.13 * r)
  ctx.fill()
  ctx.stroke()
  ctx.restore()
}

let sideView: SideViewRenderer | undefined
let isSideViewContextLost = false
let isUnmounted = false

// Where a ray from a point inside the rim, at a canvas angle, meets the rim
const rimPointAlong = (origin: Point2D, angle: number, radius: number): Point2D => {
  const along = origin.x * Math.cos(angle) + origin.y * Math.sin(angle)
  const distance = Math.sqrt(along ** 2 + radius ** 2 - origin.x ** 2 - origin.y ** 2) - along
  return { x: origin.x + distance * Math.cos(angle), y: origin.y + distance * Math.sin(angle) }
}

// Fades out past the rim rather than being clipped at it
const drawCameraCone = (
  ctx: CanvasRenderingContext2D,
  dome: Point2D,
  radius: number,
  length: number,
  lineWidth: number
): void => {
  const direction = -radians(renderVariables.cameraTiltDegrees)
  const halfFov = radians(Number(widget.value.options.cameraFOV) / 2)
  const centre = rimPointAlong(dome, direction, radius)
  const rimStop = Math.min(0.95, Math.hypot(centre.x - dome.x, centre.y - dome.y) / length)
  const end = { x: dome.x + length * Math.cos(direction), y: dome.y + length * Math.sin(direction) }
  const rgb = reachedLimit.value === undefined ? coneRgb : limitRgb
  const color = (alpha: number): string => `rgba(${rgb}, ${alpha})`
  const fillAlpha = reachedLimit.value === undefined ? 0.32 : 0.45
  const fill = ctx.createRadialGradient(dome.x, dome.y, 0, dome.x, dome.y, length)
  fill.addColorStop(0, color(fillAlpha))
  fill.addColorStop(rimStop, color(0.85 * fillAlpha))
  fill.addColorStop(1, color(0))
  const line = ctx.createLinearGradient(dome.x, dome.y, end.x, end.y)
  line.addColorStop(0, color(1))
  line.addColorStop(rimStop, color(0.9))
  line.addColorStop(1, color(0))
  ctx.save()
  ctx.fillStyle = fill
  ctx.beginPath()
  ctx.moveTo(dome.x, dome.y)
  ctx.arc(dome.x, dome.y, length, direction - halfFov, direction + halfFov)
  ctx.closePath()
  ctx.fill()
  ctx.strokeStyle = line
  ctx.lineWidth = 0.8 * lineWidth
  ctx.beginPath()
  ctx.moveTo(dome.x, dome.y)
  ctx.lineTo(end.x, end.y)
  ctx.stroke()
  ctx.restore()
}

const drawMountLimits = (ctx: CanvasRenderingContext2D, dome: Point2D, radius: number, lineWidth: number): void => {
  if (mountLimits.value === undefined) return
  for (const limit of ['min', 'max'] as const) {
    const limitDeg = mountLimits.value[limit]
    if (limitDeg === undefined) continue
    const isReached = reachedLimit.value === limit
    const angle = -radians(limitDeg)
    const onRim = rimPointAlong(dome, angle, radius)
    ctx.save()
    ctx.strokeStyle = isReached ? limitColor : 'rgba(255, 255, 255, 0.6)'
    ctx.lineWidth = (isReached ? 1.3 : 0.7) * lineWidth
    ctx.beginPath()
    ctx.moveTo(onRim.x - 0.12 * radius * Math.cos(angle), onRim.y - 0.12 * radius * Math.sin(angle))
    ctx.lineTo(onRim.x + 0.08 * radius * Math.cos(angle), onRim.y + 0.08 * radius * Math.sin(angle))
    ctx.stroke()
    ctx.restore()
  }
}

const drawValues = (ctx: CanvasRenderingContext2D, halfCanvasSize: number, fontSize: number): void => {
  const textY = 0.86 * halfCanvasSize
  const textX = 0.8 * halfCanvasSize
  ctx.save()
  ctx.font = `bold ${0.7 * fontSize}px Arial`
  ctx.textAlign = 'left'
  ctx.fillText(`${t`P`} ${signedDegrees(pitchAngleDeg.value)}`, -textX, textY)
  ctx.fillStyle = reachedLimit.value === undefined ? coneColor : limitColor
  ctx.textAlign = 'right'
  const cameraTilt = relativeTiltDeg.value === undefined ? '--' : signedDegrees(relativeTiltDeg.value)
  ctx.fillText(`${t`Cam`} ${cameraTilt}`, textX, textY)
  ctx.restore()
}

// Renders the updated canvas state
const renderCanvas = (): void => {
  const ctx = canvasRef.value?.getContext('2d')
  if (!ctx) return
  resetCanvas(ctx)

  const halfCanvasSize = 0.5 * smallestDimension.value
  const baseLineWidth = 0.03 * halfCanvasSize
  const fontSize = 0.13 * smallestDimension.value
  const radius = 0.7 * halfCanvasSize
  // Keeps the farthest hull corner inside the major ticks at any pitch
  const vehicleRadius = 0.5 * halfCanvasSize
  const model = isSideViewContextLost ? undefined : sideView
  const dome = model?.domeOffset(vehicleRadius) ?? { x: 0.64 * vehicleRadius, y: 0.04 * vehicleRadius }

  ctx.strokeStyle = 'white'
  ctx.fillStyle = 'white'
  ctx.lineWidth = baseLineWidth
  ctx.textBaseline = 'middle'

  // Start drawing from the center
  ctx.translate(halfCanvasSize, halfCanvasSize)

  drawRing(ctx, radius, halfCanvasSize, baseLineWidth)

  // Nose up is positive pitch, which turns the vehicle counter-clockwise on screen
  ctx.save()
  ctx.rotate(-radians(renderVariables.pitchDegrees))
  if (model) {
    const pixelRatio = Math.min(window.devicePixelRatio, 2)
    const imageSize = Math.round(smallestDimension.value * pixelRatio)
    const image = model.render(vehicleRadius * pixelRatio, imageSize)
    ctx.drawImage(image, -halfCanvasSize, -halfCanvasSize, smallestDimension.value, smallestDimension.value)
  } else {
    drawVehicleOutline(ctx, vehicleRadius, baseLineWidth)
  }
  drawMountLimits(ctx, dome, radius, baseLineWidth)
  if (relativeTiltDeg.value !== undefined) drawCameraCone(ctx, dome, radius, 0.9 * halfCanvasSize, baseLineWidth)
  ctx.restore()

  if (widget.value.options.showValues) drawValues(ctx, halfCanvasSize, fontSize)
}

// Update canvas whenever reference variables changes
watch(
  [renderVariables, width, height, relativeTiltDeg, () => widget.value.options],
  () => {
    if (!widgetStore.isWidgetVisible(widget.value)) return
    nextTick(() => renderCanvas())
  },
  { deep: true }
)

const onSideViewContextChange = (isLost: boolean): void => {
  isSideViewContextLost = isLost
  renderCanvas()
}

onMounted(async () => {
  renderCanvas()
  try {
    const { acquireSideViewRenderer } = await import('@/libs/vehicle/side-view-renderer')
    const created = await acquireSideViewRenderer(blueRovModelUrl, {
      onContextLost: () => onSideViewContextChange(true),
      onContextRestored: () => onSideViewContextChange(false),
    })
    if (isUnmounted) return created.dispose()
    sideView = created
    renderCanvas()
  } catch (error) {
    console.warn('Could not draw the 3D vehicle in the ROV side view, drawing an outline instead.', error)
  }
})

onBeforeUnmount(() => {
  isUnmounted = true
  sideView?.dispose()
  sideView = undefined
})
</script>

<style scoped>
.rovSideView {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 100%;
  height: 100%;
}
</style>
