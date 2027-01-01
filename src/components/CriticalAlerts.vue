<template>
  <div
    v-if="alertStore.unacknowledgedCriticalAlerts.size"
    class="fixed inset-x-2 z-notification mx-auto flex w-fit max-w-[95vw] max-h-[35vh] flex-col gap-1 overflow-y-auto"
    :style="{ top: `${widgetStore.currentTopBarHeightPixelsScaled + 8}px` }"
  >
    <div
      v-for="message in alertStore.unacknowledgedCriticalAlerts"
      :key="message"
      class="critical-alert flex items-center gap-3 rounded-lg border-2 border-red-300 bg-red-950 px-3 py-2 text-white"
    >
      <v-icon icon="mdi-alert" />
      <span role="alert" class="min-w-0 max-w-lg break-words text-lg font-semibold">{{ message }}</span>
      <v-btn variant="flat" class="shrink-0 bg-[#FFFFFF22] text-white" @click="acknowledge(message)">{{
        t`I am aware`
      }}</v-btn>
    </div>
  </div>
</template>

<script setup lang="ts">
import { useAlertStore } from '@/stores/alert'
import { useWidgetManagerStore } from '@/stores/widgetManager'

const alertStore = useAlertStore()
const widgetStore = useWidgetManagerStore()

const acknowledge = (message: string): void => {
  alertStore.acknowledgeCriticalAlert(message)
  logUserAction('Acknowledged a critical alert')
}
</script>

<style scoped>
@media (prefers-reduced-motion: no-preference) {
  .critical-alert {
    animation: pulse-critical-alert 1s ease-in-out infinite alternate;
  }
}

@keyframes pulse-critical-alert {
  to {
    background-color: #b91c1c;
    border-color: white;
  }
}
</style>
