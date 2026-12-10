import { t } from 'ttag'
import { type Ref, onUnmounted } from 'vue'

import { useInteractionDialog } from '@/composables/interactionDialog'
import { useBlueOsStorage } from '@/composables/settingsSyncer'
import { closeSnackbar, openSnackbar } from '@/composables/snackbar'
import {
  buildFreshViewsGroupFromDefault,
  buildReplacementMapping,
  evaluateDefaults,
} from '@/migration/default-profile-importer'
import { useAppInterfaceStore } from '@/stores/appInterface'
import { useControllerStore } from '@/stores/controller'
import { useMainVehicleStore } from '@/stores/mainVehicle'
import { useWidgetManagerStore } from '@/stores/widgetManager'

/**
 * Single source for the per-vehicle "the user already handled the defaults walkthrough" flag.
 * Backed by {@link useBlueOsStorage}, so settings-v2 scopes it per (user, vehicle) automatically.
 * @returns {Ref<boolean>} Reactive flag; set to true to suppress the auto walkthrough for this vehicle
 */
export const useVehicleDefaultsHandledFlag = (): Ref<boolean> =>
  useBlueOsStorage<boolean>('cockpit-vehicle-defaults-handled', false)

/**
 * Wires the per-vehicle defaults flow to the `vehicle-sync-complete` event.
 *
 * Behaviour, evaluated on every sync-complete event:
 * - Stop showing the example layout, and once the rest is done, offer the edits made to it, if any, through a snackbar.
 * - If the per-vehicle `cockpit-vehicle-defaults-handled` flag is set, do nothing.
 * - Otherwise run the evaluator, silently auto-import any side that comes back as `auto-import`
 *   (with a per-side success snackbar), then re-evaluate. Offer the auto import modal through a snackbar when
 *   any side still says `offer`; if nothing is left to offer, just persist the handled flag.
 *
 * The flag lives in `useBlueOsStorage`, so settings-v2 scopes it automatically to the current
 * (user, vehicle) pair — no per-vehicle-type bookkeeping is needed.
 */
export const useVehicleDefaultsAutoImport = (): void => {
  const widgetStore = useWidgetManagerStore()
  const controllerStore = useControllerStore()
  const interfaceStore = useAppInterfaceStore()
  const mainVehicleStore = useMainVehicleStore()
  const defaultsHandled = useVehicleDefaultsHandledFlag()
  let offerId: number | undefined
  let previewEditsOfferId: number | undefined
  const { showDialog, closeDialog } = useInteractionDialog()

  const reviewPreviewEdits = (): void => {
    logUserAction('Opened the review of the views edited before connecting')
    showDialog({
      title: t`Use the views you edited before connecting?`,
      message: t`You changed the example views before this computer first connected to a vehicle. Use them for this vehicle, replacing its current views, or discard them.`,
      variant: 'info',
      // Closing it postpones the choice like the snackbar's close button, since the edits stay saved.
      persistent: false,
      actions: [
        {
          text: t`Discard edits`,
          action: () => {
            widgetStore.discardPreviewViewsGroupEdits()
            logUserAction('Discarded the views edited before connecting')
            closeDialog()
          },
        },
        {
          text: t`Use my edits`,
          class: 'bg-[#FFFFFF33]',
          action: () => {
            widgetStore.applyPreviewViewsGroupEdits()
            logUserAction('Replaced the vehicle views with the views edited before connecting')
            closeDialog()
          },
        },
      ],
    }).catch(() => logUserAction('Closed the review of the views edited before connecting without choosing'))
  }

  // Edits made to the example layout are only offered, never applied, so the vehicle's own layout stays unless asked.
  // They stay saved until the user answers, so closing the snackbar or Cockpit only postpones the choice.
  const offerPreviewEdits = (): void => {
    if (previewEditsOfferId !== undefined) closeSnackbar(previewEditsOfferId)
    previewEditsOfferId = undefined
    if (!widgetStore.hasPendingPreviewViewsGroupEdits()) return
    previewEditsOfferId = openSnackbar({
      message: t`You edited the example views before connecting. Use them for this vehicle?`,
      variant: 'info',
      persistent: true,
      action: { label: t`Review`, handler: reviewPreviewEdits },
    })
  }

  const handleSyncComplete = (): void => {
    widgetStore.stopShowingPreviewViewsGroup()
    try {
      if (defaultsHandled.value) return

      const vehicleType = mainVehicleStore.vehicleType
      if (vehicleType === undefined) return

      let evaluation = evaluateDefaults(vehicleType, widgetStore.viewsGroup, controllerStore.protocolMapping)

      if (evaluation.views.action === 'auto-import' && evaluation.views.defaultProfile) {
        widgetStore.viewsGroup = buildFreshViewsGroupFromDefault(evaluation.views.defaultProfile)
        openSnackbar({
          message: t`Imported default views for ${evaluation.vehicleTypeName}.`,
          variant: 'success',
          duration: 5000,
        })
      }

      if (evaluation.joystick.action === 'auto-import' && evaluation.joystick.defaultMapping) {
        controllerStore.protocolMapping = buildReplacementMapping(evaluation.joystick.defaultMapping)
        openSnackbar({
          message: t`Imported default joystick mapping for ${evaluation.vehicleTypeName}.`,
          variant: 'success',
          duration: 5000,
        })
      }

      // Re-evaluate after auto-imports so we don't open the modal for a side we just resolved.
      evaluation = evaluateDefaults(vehicleType, widgetStore.viewsGroup, controllerStore.protocolMapping)

      const stillNeedsDecision = evaluation.views.action === 'offer' || evaluation.joystick.action === 'offer'
      if (stillNeedsDecision) {
        if (
          interfaceStore.isVehicleDefaultsAutoImportModalVisible ||
          interfaceStore.isVehicleDefaultsViewsImportModalVisible ||
          interfaceStore.isVehicleDefaultsJoystickImportModalVisible
        ) {
          return
        }
        // Every sync re-evaluates, so replace the previous offer instead of stacking another one.
        if (offerId !== undefined) closeSnackbar(offerId)
        offerId = openSnackbar({
          message: t`Cockpit has a default configuration for ${evaluation.vehicleTypeName} that you are not using.`,
          variant: 'info',
          persistent: true,
          action: { label: t`Review`, handler: () => interfaceStore.openVehicleDefaultsAutoImport() },
        })
      } else {
        defaultsHandled.value = true
      }
    } catch (error) {
      // A failure in the defaults flow must never wipe the user's current profile or block startup.
      console.error('Failed to evaluate vehicle defaults after sync.', error)
    } finally {
      // Offered last, so the layout it would replace is the one the user ends up with, defaults included.
      offerPreviewEdits()
    }
  }

  window.addEventListener('vehicle-sync-complete', handleSyncComplete)
  onUnmounted(() => {
    window.removeEventListener('vehicle-sync-complete', handleSyncComplete)
  })
}
