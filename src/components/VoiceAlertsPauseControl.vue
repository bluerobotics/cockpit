<template>
  <div v-if="pausedRemainingMs > 0" class="flex items-center gap-3">
    <span class="text-sm">{{ t`Voice alerts paused for ${remainingLabel}` }}</span>
    <v-btn size="small" variant="flat" class="bg-[#FFFFFF22] text-white" @click="resume">{{ t`Resume` }}</v-btn>
  </div>
  <div v-else class="flex flex-wrap items-center gap-2">
    <span class="text-sm">{{ t`Pause voice alerts for` }}</span>
    <v-btn
      v-for="minutes in pauseDurationsMinutes"
      :key="minutes"
      size="small"
      variant="flat"
      class="bg-[#FFFFFF22] text-white"
      :disabled="!alertStore.enableVoiceAlerts"
      @click="pause(minutes)"
    >
      {{ t`${minutes} min` }}
    </v-btn>
  </div>
</template>

<script setup lang="ts">
import { useTimestamp } from '@vueuse/core'
import { t } from 'ttag'
import { computed } from 'vue'

import { formatDuration } from '@/libs/utils'
import { useAlertStore } from '@/stores/alert'

const alertStore = useAlertStore()
const now = useTimestamp({ interval: 1000 })

const pauseDurationsMinutes = [1, 5, 10, 30, 60]

const pausedRemainingMs = computed(() => (alertStore.voiceAlertsPausedUntil?.getTime() ?? 0) - now.value)
const remainingLabel = computed(() => formatDuration(pausedRemainingMs.value))

const pause = (minutes: number): void => {
  logUserAction(`Paused voice alerts for ${minutes} minutes`)
  alertStore.voiceAlertsPausedUntil = new Date(Date.now() + minutes * 60000)
}

const resume = (): void => {
  logUserAction('Resumed the paused voice alerts')
  alertStore.voiceAlertsPausedUntil = null
}
</script>
