<template>
  <div>
    <v-tooltip :text="tooltipText" location="bottom">
      <template #activator="{ props: tooltipProps }">
        <div
          v-bind="tooltipProps"
          class="relative cursor-pointer"
          :class="indicatorClass"
          @click="widgetStore.miniWidgetManagerVars(miniWidget.hash).configMenuOpen = true"
        >
          <FontAwesomeIcon icon="fa-solid fa-gamepad" size="xl" />
          <FontAwesomeIcon
            v-if="!controllerStore.enableForwarding"
            icon="fa-solid fa-slash"
            size="xl"
            class="absolute left-0"
          />
        </div>
      </template>
    </v-tooltip>

    <InteractionDialog
      v-model="widgetStore.miniWidgetManagerVars(miniWidget.hash).configMenuOpen"
      :title="joystickConnected ? t`Joystick connected` : t`Joystick disconnected`"
      max-width="400px"
      variant="text-only"
    >
      <template #content>
        <div class="flex items-center justify-center mb-4 flex-col">
          <span class="mr-2"></span>
          <v-switch
            :model-value="controllerStore.enableForwarding"
            hide-details
            :label="switchLabel"
            color="white"
            @update:model-value="setJoystickForwarding"
          />
          <p v-if="!joystickConnected" class="text-sm text-center opacity-70">
            {{
              t`With no joystick, the sticks are held centred and only the keys set up in the Controllers menu move the vehicle.`
            }}
          </p>
        </div>
      </template>
      <template #actions>
        <v-btn @click="widgetStore.miniWidgetManagerVars(miniWidget.hash).configMenuOpen = false">{{ t`Close` }}</v-btn>
      </template>
    </InteractionDialog>
  </div>
</template>

<script setup lang="ts">
import { t } from 'ttag'
import { computed, onMounted, ref, toRefs } from 'vue'

import InteractionDialog from '@/components/InteractionDialog.vue'
import { joystickManager } from '@/libs/joystick/manager'
import { useControllerStore } from '@/stores/controller'
import { useWidgetManagerStore } from '@/stores/widgetManager'
import type { MiniWidget } from '@/types/widgets'

/**
 * Props for the JoystickCommIndicator component
 */
const props = defineProps<{
  /**
   * Configuration of the widget
   */
  miniWidget: MiniWidget
}>()
const miniWidget = toRefs(props).miniWidget

const widgetStore = useWidgetManagerStore()
const controllerStore = useControllerStore()
const joystickConnected = ref(false)

onMounted(() => {
  joystickManager.onJoystickConnectionUpdate((event) => (joystickConnected.value = event.size !== 0))
})

const indicatorClass = computed(() => {
  if (controllerStore.enableForwarding) return 'text-slate-50'
  if (!joystickConnected.value) return 'text-gray-700'
  return 'text-yellow-500'
})

const tooltipText = computed(() => {
  if (!joystickConnected.value) {
    return controllerStore.enableForwarding
      ? t`Joystick disconnected, keyboard commands enabled`
      : t`Joystick disconnected`
  }
  if (!controllerStore.enableForwarding) return t`Joystick connected but disabled`
  return t`Joystick connected and enabled`
})

const switchLabel = computed(() => {
  if (controllerStore.enableForwarding) return t`Manual control enabled`
  return t`Manual control paused`
})

const setJoystickForwarding = (value: boolean | null): void => {
  logUserAction(`${value ? 'Enabled' : 'Disabled'} manual control forwarding`)
  controllerStore.setForwardingByUser(Boolean(value))
}
</script>
