<template>
  <button
    ref="armerButton"
    class="relative flex items-center justify-center w-32 p-1 rounded-md shadow-inner h-9 bg-slate-800/60"
    :class="{ 'cursor-not-allowed': !vehicleStore.isVehicleOnline }"
    :title="buttonTooltip"
    @pointerdown="wasLongPressed = false"
    @keydown="wasLongPressed = false"
    @click="handleClick"
  >
    <div
      class="absolute top-auto flex items-center px-1 rounded-[4px] shadow transition-all w-[70%] h-[80%]"
      :class="stateClasses"
    >
      <span class="inline-block font-extrabold align-middle unselectable">
        {{ stateLabel }}
      </span>
    </div>
  </button>
</template>

<script setup lang="ts">
import { onLongPress } from '@vueuse/core'
import { t } from 'ttag'
import { computed, onBeforeUnmount, ref } from 'vue'

import { useSnackbar } from '@/composables/snackbar'
import { canByPassCategory, EventCategory, slideToConfirm } from '@/libs/slide-to-confirm'
import { useMainVehicleStore } from '@/stores/mainVehicle'
import { useWidgetManagerStore } from '@/stores/widgetManager'

const vehicleStore = useMainVehicleStore()
const widgetStore = useWidgetManagerStore()
const { openSnackbar } = useSnackbar()

const armerButton = ref<HTMLButtonElement>()
// A long press still ends in a click on release, which must not also trigger the regular arm.
const wasLongPressed = ref(false)
// onLongPress does not clear its pending timer on unmount, so a hold cut short by unmounting would still fire.
let isUnmounted = false
onBeforeUnmount(() => (isUnmounted = true))

const buttonTooltip = computed(() => {
  if (!vehicleStore.isVehicleOnline) return t`Vehicle disconnected`
  if (vehicleStore.isArmed === false) return t`Hold to force arm`
  return undefined
})

const stateLabel = computed(() => {
  if (!vehicleStore.isVehicleOnline) return t`Offline`
  if (vehicleStore.isArmed === undefined) return '...'
  return vehicleStore.isArmed ? t`Armed` : t`Disarmed`
})

const stateClasses = computed(() => {
  if (!vehicleStore.isVehicleOnline) return 'justify-center bg-slate-600/60 text-slate-300 left-[15%]'
  if (vehicleStore.isArmed === undefined) return 'justify-start bg-slate-800/60 text-slate-400 left-[4%]'
  if (vehicleStore.isArmed) return 'bg-red-700 hover:bg-red-800 text-slate-50 justify-end left-[26%]'
  return 'bg-green-700 hover:bg-green-800 text-slate-400 justify-start left-[4%]'
})

const handleClick = (): void => {
  if (wasLongPressed.value) {
    wasLongPressed.value = false
    return
  }
  if (widgetStore.editingMode) return
  if (!vehicleStore.isVehicleOnline) {
    openSnackbar({ message: t`Vehicle is disconnected.`, variant: 'error', duration: 3000 })
    return
  }
  if (vehicleStore.isArmed) {
    logUserAction('Requested vehicle disarm via Armer button')
    disarm()
  } else {
    logUserAction('Requested vehicle arm via Armer button')
    arm()
  }
}

onLongPress(
  armerButton,
  (event: PointerEvent) => {
    if (
      isUnmounted ||
      event.button !== 0 ||
      widgetStore.editingMode ||
      !vehicleStore.isVehicleOnline ||
      vehicleStore.isArmed !== false
    )
      return
    wasLongPressed.value = true
    logUserAction('Requested vehicle force arm by holding the Armer button')
    arm(true)
  },
  { delay: 3000 }
)

const arm = async (force = false): Promise<void> => {
  // The failed-arm snackbar offers force arm for a while, during which the vehicle may have armed or gone offline.
  if (force && !vehicleStore.isVehicleOnline) {
    openSnackbar({ message: t`Vehicle is disconnected.`, variant: 'error', duration: 3000 })
    return
  }
  if (force && vehicleStore.isArmed) {
    openSnackbar({ message: t`Vehicle is already armed.`, variant: 'info', duration: 3000 })
    return
  }
  try {
    // Forcing skips the autopilot's pre-arm checks, so it is always confirmed, whatever the arm bypass setting says.
    const byPass = !force && canByPassCategory(EventCategory.ARM)
    const content = force ? { command: t`Force arm`, text: t`Force arm, skipping pre-arm checks` } : { command: t`Arm` }
    await slideToConfirm(content, byPass)
  } catch (error) {
    const errorMessage = (error as Error).message
    openSnackbar({ message: t`Arm request failed: ${errorMessage}`, variant: 'error', duration: 3000 })
    return
  }
  try {
    await vehicleStore.arm(force)
  } catch (error) {
    const errorMessage = (error as Error).message
    if (force) {
      openSnackbar({ message: t`Force arm request failed: ${errorMessage}`, variant: 'error', duration: 3000 })
      return
    }
    openSnackbar({
      message: t`Arm request failed: ${errorMessage}`,
      variant: 'error',
      duration: 10000,
      action: { label: t`Force arm`, handler: () => void arm(true) },
    })
  }
}

const disarm = async (): Promise<void> => {
  try {
    await slideToConfirm({ command: t`Disarm` }, canByPassCategory(EventCategory.DISARM))
    await vehicleStore.disarm()
  } catch (error) {
    const errorMessage = (error as Error).message
    openSnackbar({ message: t`Disarm request failed: ${errorMessage}`, variant: 'error', duration: 3000 })
  }
}
</script>
