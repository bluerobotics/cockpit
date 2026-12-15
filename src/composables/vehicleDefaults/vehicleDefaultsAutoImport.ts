import { t } from 'ttag'
import { type Ref, onUnmounted, watch } from 'vue'

import { useBlueOsStorage } from '@/composables/settingsSyncer'
import { closeSnackbar, openSnackbar } from '@/composables/snackbar'
import {
  buildFreshViewsGroupFromDefault,
  buildReplacementMapping,
  evaluateDefaults,
  vehicleTypeName,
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

  // The mapping follows the vehicle type only once this vehicle's settings are read, or it would put away a mapping
  // that is about to be replaced by the vehicle's own, and only while disarmed, so controls never change under a pilot.
  const followVehicleType = (): void => {
    const vehicleType = mainVehicleStore.vehicleType
    if (!mainVehicleStore.vehicleSettingsSynced || vehicleType === undefined) return
    if (mainVehicleStore.isArmed !== false) return
    if (!controllerStore.followVehicleType(vehicleType)) return
    const name = vehicleTypeName(vehicleType)
    const vehicleName = name === vehicleType ? t`this vehicle` : name
    openSnackbar({
      message: t`Switched to the joystick mapping for ${vehicleName}.`,
      variant: 'info',
      duration: 5000,
    })
  }

  const handleSyncComplete = (): void => {
    try {
      followVehicleType()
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
    }
  }

  // A SITL changing frame, or a vehicle swapped behind the same BlueOS, reports a new type without a new sync, and a
  // switch held while armed waits for the disarm.
  watch(() => [mainVehicleStore.vehicleType, mainVehicleStore.isArmed], followVehicleType)

  window.addEventListener('vehicle-sync-complete', handleSyncComplete)
  onUnmounted(() => {
    window.removeEventListener('vehicle-sync-complete', handleSyncComplete)
  })
}
