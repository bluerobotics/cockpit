<template>
  <teleport to="body">
    <GlassModal
      :is-visible="isVisible"
      position="center"
      no-close-on-outside-click
      frosted-backdrop
      @outside-click="close"
    >
      <div class="relative w-[1176px] max-w-[95vw] p-4">
        <div class="mb-2 flex flex-col items-center justify-center gap-1">
          <h2 class="text-xl font-semibold">Stick mode</h2>
        </div>
        <v-btn
          icon="mdi-close"
          size="small"
          variant="text"
          aria-label="Close"
          class="absolute right-1 top-1 mr-[5px] mt-[5px] text-lg"
          @click="close"
        />

        <div class="flex gap-4 px-[5px]" :class="{ 'flex-col': interfaceStore.isOnPhoneScreen }">
          <div class="min-w-0 flex-1">
            <div class="mt-4 flex items-center px-4 text-caption">
              <span class="w-[110px]">Mode</span>
              <span class="flex-1 text-center">Left stick</span>
              <span class="flex-1 text-center">Right stick</span>
            </div>

            <div v-if="currentMode === null" class="my-1 flex items-center rounded-lg bg-[#FFFFFF11] px-4">
              <div class="flex w-[110px] flex-col">
                <span class="text-body-2 font-weight-bold">Custom</span>
                <CurrentStickModeBadge />
              </div>
              <StickDiagram
                v-for="stick in stickAxes"
                :key="stick.name"
                class="flex-1"
                :horizontal="currentAxes[stick.horizontal]"
                :vertical="currentAxes[stick.vertical]"
                :horizontal-value="0"
                :vertical-value="0"
                :vehicle-type="labelledVehicleType"
                :preview-vehicle-type="previewVehicleType"
                @preview="previewMotion"
              />
            </div>

            <v-list class="bg-transparent py-0" theme="dark">
              <v-list-item
                v-for="option in modeOptions"
                :key="option.mode"
                link
                :active="option.mode === selectedMode"
                class="my-1 rounded-lg bg-[#FFFFFF11] px-4"
                :class="{ 'shadow-[0_2px_5px_rgba(0,0,0,0.25)]': option.mode === selectedMode }"
                @click="select(option.mode)"
              >
                <div class="flex items-center">
                  <div class="flex w-[110px] flex-col">
                    <span class="text-body-2 font-weight-bold">Mode {{ option.mode }}</span>
                    <CurrentStickModeBadge v-if="option.mode === currentMode" />
                  </div>
                  <StickDiagram
                    v-for="stick in stickAxes"
                    :key="stick.name"
                    class="flex-1"
                    :horizontal="option.axes[stick.horizontal]"
                    :vertical="option.axes[stick.vertical]"
                    :horizontal-value="liveDeflection(option.mode, stick.horizontal)"
                    :vertical-value="liveDeflection(option.mode, stick.vertical)"
                    :vehicle-type="labelledVehicleType"
                    :preview-vehicle-type="previewVehicleType"
                    @preview="previewMotion"
                  />
                </div>
              </v-list-item>
            </v-list>

            <p class="my-4 text-center text-caption">
              The sticks are laid out as <span class="font-weight-bold">{{ currentModeLabel }}</span
              >. Choosing a mode moves the four stick functions and their ranges onto the sticks, clearing them from any
              other axis that held one and replacing whatever else was assigned to the four stick axes. Buttons and
              calibration are left as they are.
            </p>
          </div>

          <VehicleMotionPreview
            ref="motionPreview"
            class="my-4 flex-1"
            :vehicle-type="previewVehicleType"
            :surface-boat="isSurfaceBoat"
            :standard-blue-rov="isStandardBlueRov(vehicleStore.subFrameConfig)"
            :throttle="throttleLevel"
          />
        </div>

        <v-divider class="mx-10" />

        <div class="mt-4 flex items-center justify-between pr-2.5">
          <v-switch
            v-model="showVehicleMotions"
            color="white"
            density="compact"
            hide-details
            class="ml-[15px] origin-left scale-90"
            :label="vehicleMotionsLabel"
            :disabled="!canShowVehicleMotions"
            @update:model-value="onToggleVehicleMotions"
          />
          <v-btn
            variant="flat"
            size="small"
            class="bg-[#FFFFFF22] disabled:!bg-[#FFFFFF22] disabled:!text-white/55 disabled:!opacity-50"
            :disabled="selectedMode === null || selectedMode === currentMode"
            @click="apply"
          >
            {{ selectedMode === null ? 'Apply' : `Apply mode ${selectedMode}` }}
          </v-btn>
        </div>
      </div>
    </GlassModal>
  </teleport>
</template>

<script setup lang="ts">
import { computed, onUnmounted, ref, watch } from 'vue'

import GlassModal from '@/components/GlassModal.vue'
import CurrentStickModeBadge from '@/components/joysticks/CurrentStickModeBadge.vue'
import StickDiagram from '@/components/joysticks/StickDiagram.vue'
import VehicleMotionPreview from '@/components/joysticks/VehicleMotionPreview.vue'
import { openSnackbar } from '@/composables/snackbar'
import { MavType } from '@/libs/connection/m2r/messages/mavlink2rest-enum'
import {
  type StickMode,
  detectStickMode,
  hasVehicleMotionNames,
  motionDirection,
  remapToStickMode,
  stickAxes,
  stickModes,
  vehicleMotion,
  vehicleMotionName,
} from '@/libs/joystick/stick-modes'
import { Type as VehicleType } from '@/libs/vehicle/vehicle'
import { isStandardBlueRov } from '@/libs/vehicle/vehicle-marker'
import { cloneMapping } from '@/migration/default-profile-importer'
import { useAppInterfaceStore } from '@/stores/appInterface'
import { useControllerStore } from '@/stores/controller'
import { useMainVehicleStore } from '@/stores/mainVehicle'
import { type JoystickAxisActionCorrespondency, JoystickAxis } from '@/types/joystick'

const interfaceStore = useAppInterfaceStore()
const controllerStore = useControllerStore()
const vehicleStore = useMainVehicleStore()

const selectedMode = ref<StickMode | null>(null)
const showVehicleMotions = ref(false)

const vehicleType = computed(() => vehicleStore.ardupilotVehicleType)
const canShowVehicleMotions = computed(() => hasVehicleMotionNames(vehicleType.value))
const vehicleMotionsLabel = computed(() => {
  if (canShowVehicleMotions.value) return 'View as vehicle axis functions'
  const reason = vehicleType.value === undefined ? 'vehicle offline' : 'not available for this vehicle'
  return `View as vehicle axis functions (${reason})`
})
const labelledVehicleType = computed(() => (showVehicleMotions.value ? vehicleType.value : undefined))

// Offline there is no vehicle to read the motions from, so the preview stands in a sub, the vehicle most operators fly.
const previewVehicleType = computed(() => {
  const type = vehicleType.value ?? VehicleType.Sub
  return [VehicleType.Sub, VehicleType.Rover, VehicleType.Copter, VehicleType.Plane].includes(type) ? type : undefined
})
const isSurfaceBoat = computed(() => vehicleStore.vehicleType === MavType.MAV_TYPE_SURFACE_BOAT)
const motionPreview = ref<InstanceType<typeof VehicleMotionPreview>>()

const isVisible = computed({
  get: () => interfaceStore.isJoystickStickModeModalVisible,
  set: (v: boolean) => {
    interfaceStore.isJoystickStickModeModalVisible = v
  },
})

const currentAxes = computed(() => controllerStore.protocolMapping.axesCorrespondencies)
const currentMode = computed(() => detectStickMode(currentAxes.value))
const currentModeLabel = computed(() => (currentMode.value === null ? 'a custom layout' : `Mode ${currentMode.value}`))

const modeOptions = computed(() =>
  stickModes.map((mode) => ({ mode, axes: remapToStickMode(currentAxes.value, mode, vehicleType.value) }))
)

// The strongest deflection across the enabled controllers, so the knobs follow whichever one the operator moves.
const axisDeflections = computed(() => {
  const readings = [...controllerStore.joysticks.values()]
    .filter((joystick) => !controllerStore.disabledJoysticks.includes(joystick.model))
    .map((joystick) => joystick.state.axes)

  const deflection = (axis: JoystickAxis): number =>
    readings.reduce((strongest, axes) => {
      const value = axes[axis] ?? 0
      return Math.abs(value) > Math.abs(strongest) ? value : strongest
    }, 0)

  const values: Record<number, number> = {}
  for (const stick of stickAxes) {
    values[stick.horizontal] = deflection(stick.horizontal)
    values[stick.vertical] = deflection(stick.vertical)
  }
  return values
})

// Only the picked layout reads live, so the operator watches one diagram answer the sticks instead of five at once.
const liveDeflection = (mode: StickMode, axis: JoystickAxis): number =>
  mode === selectedMode.value ? axisDeflections.value[axis] : 0

const liveAxes = computed(
  () => modeOptions.value.find((option) => option.mode === selectedMode.value)?.axes ?? currentAxes.value
)

// The throttle is followed all the way along its travel, not played as a motion: bottom of the range is closed.
const throttleLevel = computed(() => {
  const slot = stickAxes
    .flatMap((stick) => [stick.horizontal, stick.vertical])
    .find((axis) => vehicleMotion(liveAxes.value[axis]?.action, previewVehicleType.value) === 'throttle')
  const axis = slot === undefined ? undefined : liveAxes.value[slot]
  if (slot === undefined || axis === undefined) return undefined
  return (1 + axisDeflections.value[slot] * Math.sign(axis.max - axis.min)) / 2
})

const playMotion = (axis: JoystickAxisActionCorrespondency[number], deflection: number): void => {
  const motion = vehicleMotion(axis.action, previewVehicleType.value)
  if (motion !== undefined) motionPreview.value?.play(motion, motionDirection(axis, deflection))
}

const previewMotion = (axis: JoystickAxisActionCorrespondency[number], deflection: number): void => {
  const motionName = vehicleMotionName(axis.action, previewVehicleType.value)
  logUserAction(`Previewed the "${motionName}" motion in the joystick stick mode selector`)
  playMotion(axis, deflection)
}

// A push past the first threshold plays the motion once, and that axis plays again only after easing back near rest.
const stickPushThreshold = 0.5
const stickRestThreshold = 0.2
const pushedAxes = new Set<JoystickAxis>()

watch(
  () => (isVisible.value ? axisDeflections.value : undefined),
  (deflections) => {
    if (deflections === undefined) return pushedAxes.clear()
    stickAxes
      .flatMap((stick) => [stick.horizontal, stick.vertical])
      .forEach((slot) => {
        const deflection = deflections[slot]
        if (Math.abs(deflection) < stickRestThreshold) pushedAxes.delete(slot)
        if (Math.abs(deflection) < stickPushThreshold || pushedAxes.has(slot)) return
        pushedAxes.add(slot)
        const axis = liveAxes.value[slot]
        if (axis === undefined || vehicleMotion(axis.action, previewVehicleType.value) === 'throttle') return
        playMotion(axis, deflection)
      })
  }
)

const onToggleVehicleMotions = (enabled: boolean | null): void => {
  logUserAction(`Turned the vehicle axis functions view ${enabled ? 'on' : 'off'} in the joystick stick mode selector`)
}

const select = (mode: StickMode): void => {
  logUserAction(`Selected joystick stick layout Mode ${mode}`)
  selectedMode.value = mode
}

const close = (): void => {
  if (!isVisible.value) return
  logUserAction('Closed the joystick stick mode selector')
  isVisible.value = false
}

const apply = (): void => {
  const mode = selectedMode.value
  if (mode === null) return
  logUserAction(`Applied joystick stick layout Mode ${mode}`)

  const mapping = cloneMapping(controllerStore.protocolMapping)
  mapping.axesCorrespondencies = remapToStickMode(mapping.axesCorrespondencies, mode, vehicleType.value)
  controllerStore.protocolMapping = mapping

  openSnackbar({ message: `Sticks laid out as Mode ${mode}.`, variant: 'success', duration: 3000 })
  close()
}

watch(isVisible, (visible) => {
  interfaceStore.isGlassModalAlwaysOnTop = visible
  if (visible) selectedMode.value = currentMode.value
})

// Joystick connection, the window becoming visible and enableJoystickForwardingIfSafe can all turn forwarding back on,
// so without this the sticks would reach the vehicle while the operator compares layouts.
watch([isVisible, () => controllerStore.enableForwarding], () => {
  if (isVisible.value && controllerStore.enableForwarding) controllerStore.enableForwarding = false
})

onUnmounted(() => {
  interfaceStore.isGlassModalAlwaysOnTop = false
})
</script>
