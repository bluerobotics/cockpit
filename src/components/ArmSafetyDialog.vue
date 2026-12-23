<template>
  <InteractionDialog
    v-model="show"
    :title="t`Be careful`"
    variant="text-only"
    max-width="780px"
    :persistent="false"
    @after-leave="emit('dismissed')"
  >
    <template #content>
      <div class="flex gap-x-2 absolute top-0 right-0 py-2 pr-3">
        <slot name="help-icon"></slot>
        <v-btn icon :width="34" :height="34" variant="text" class="bg-transparent" @click="cancelOpeningMainMenu">
          <v-icon :size="22">mdi-close</v-icon>
        </v-btn>
      </div>

      <div class="flex items-center justify-center mb-6 xs:flex-col xs:gap-3 xs:text-center">
        <v-icon class="text-yellow text-[60px] mx-8 xs:mx-0">mdi-alert-rhombus</v-icon>
        <p class="w-[560px] min-w-0 max-w-full text-balance">
          {{
            t`The vehicle is currently armed, and the main-menu contains configurations and tools that can cause unsafe situations.`
          }}
        </p>
        <p class="w-[560px] min-w-0 max-w-full text-balance">
          {{ t`Come back later, or proceed carefully with one of the following options:` }}
        </p>
      </div>
    </template>
    <template #actions>
      <div class="flex items-center justify-between gap-8 w-full text-md xs:flex-col xs:items-stretch xs:gap-2">
        <button class="option-button" @click="neverAskAgain">{{ t`Continue and never warn again` }}</button>
        <button class="option-button" @click="doNotAskAgainInThisSession">
          {{ t`Continue and don't warn again during this session` }}
        </button>
        <button class="option-button" @click="continueAnyway">{{ t`Continue anyway` }}</button>
        <button class="option-button" @click="disarmVehicle">{{ t`Disarm vehicle and continue` }}</button>
      </div>
    </template>
  </InteractionDialog>
</template>

<script setup lang="ts">
import { t } from 'ttag'
import { ref, watch } from 'vue'

import InteractionDialog from '@/components/InteractionDialog.vue'
import { goToBaseView, goToMenuPage } from '@/composables/menuRouting'
import { useSnackbar } from '@/composables/snackbar'
import { useAlertStore } from '@/stores/alert'
import { useAppInterfaceStore } from '@/stores/appInterface'
import { useMainVehicleStore } from '@/stores/mainVehicle'
import { SubMenuComponentName } from '@/types/general'

const vehicleStore = useMainVehicleStore()
const alertStore = useAlertStore()
const interfaceStore = useAppInterfaceStore()
const { openSnackbar } = useSnackbar()

// `InteractionDialog` declares `dismissed` itself and would swallow the fallthrough listener, so the closing this
// component owns has to be announced by the component itself for the caller to tear it down. Announcing it once the
// dialog has left, rather than as soon as it is asked to close, lets the leave transition play before the unmount.
const emit = defineEmits<{
  (event: 'dismissed'): void
}>()

const show = ref(true)

// A menu that was refused must not leave the address claiming one of its pages is open, whichever way the warning
// was closed, so the destination a deep link asked for is abandoned along with it.
watch(show, (isShown) => {
  if (isShown) return
  if (!interfaceStore.isMainMenuVisible) goToBaseView(true)
})

const cancelOpeningMainMenu = (): void => {
  logUserAction('Dismissed armed-vehicle menu warning')
  show.value = false
}

const continueAnyway = (): void => {
  logUserAction('Opened main menu while vehicle armed (continued past warning)')
  interfaceStore.isMainMenuVisible = true
  show.value = false
}

const doNotAskAgainInThisSession = (): void => {
  logUserAction('Disabled armed-menu warning for this session')
  alertStore.skipArmedMenuWarningThisSession = true
  continueAnyway()
}

const neverAskAgain = (): void => {
  logUserAction('Disabled armed-menu warning permanently')
  alertStore.neverShowArmedMenuWarning = true
  continueAnyway()

  openSnackbar({
    message: t`Armed menu warning disabled. You can re-enable it in the alerts settings.`,
    variant: 'info',
    duration: 10000,
    closeButton: true,
    action: { label: t`Alerts settings`, handler: () => goToMenuPage(SubMenuComponentName.SettingsAlerts) },
  })
}

const disarmVehicle = (): void => {
  logUserAction('Chose to disarm vehicle from armed-menu warning')
  vehicleStore.disarm()
  interfaceStore.isMainMenuVisible = true
  show.value = false
}
</script>

<style scoped>
.option-button {
  font-weight: 500;
  margin: 0.25rem;
  padding: 0.5rem;
  max-width: 13rem;
  border-radius: 0.35rem;
  text-wrap: balance;
}

.option-button:hover {
  background-color: rgba(88, 94, 103, 0.2);
}

@screen xs {
  .option-button {
    max-width: none;
  }
}
</style>
