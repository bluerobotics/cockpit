import { defineStore } from 'pinia'
import { t } from 'ttag'
import { watch } from 'vue'

import { useAlertStore } from '@/stores/alert'
import { useGeoFenceStore } from '@/stores/geoFence'
import { useMainVehicleStore } from '@/stores/mainVehicle'
import { Alert, AlertLevel } from '@/types/alert'

export const useVehicleAlerterStore = defineStore('vehicle-alerter', () => {
  const vehicleStore = useMainVehicleStore()
  const alertStore = useAlertStore()
  const fenceStore = useGeoFenceStore()

  watch(
    () => vehicleStore.statusText,
    ({ text, severity }, previous) => {
      if (!text) return
      const repeated = text === previous.text && severity === previous.severity
      if (repeated && (severity !== AlertLevel.Critical || alertStore.unacknowledgedCriticalAlerts.has(text))) return
      alertStore.pushAlert(new Alert(severity, text))
    },
    { flush: 'sync' }
  )

  watch(
    () => vehicleStore.mode,
    (newMode) => {
      if (newMode === undefined) return
      const modeName = vehicleStore.flightModeDisplayName(newMode)
      alertStore.pushAlert(new Alert(AlertLevel.Info, t`Vehicle mode changed to ${modeName}.`))
    }
  )

  // The store resets isArmed to undefined while the link is down, so remember the last known state across outages
  let lastKnownArmed: boolean | undefined = undefined
  watch(
    () => vehicleStore.isArmed,
    (isArmedNow) => {
      if (isArmedNow === undefined) return
      const changed = lastKnownArmed !== undefined && lastKnownArmed !== isArmedNow
      lastKnownArmed = isArmedNow
      if (!changed) return
      alertStore.pushAlert(new Alert(AlertLevel.Info, isArmedNow ? t`Vehicle armed` : t`Vehicle disarmed`))
    }
  )

  // A lost connection leaves the fence state unknown until the next report.
  let lastKnownBreach = false
  watch(
    () => fenceStore.fenceBreached,
    (breached) => {
      if (breached === undefined) return
      const wasBreached = lastKnownBreach
      lastKnownBreach = breached
      if (breached) {
        alertStore.pushAlert(new Alert(AlertLevel.Critical, t`Vehicle is outside the geofence.`), 'geofence')
      } else if (wasBreached) {
        alertStore.pushAlert(new Alert(AlertLevel.Success, t`Vehicle is back inside the geofence.`), 'geofence')
      }
    }
  )

  watch(
    () => vehicleStore.isVehicleOnline,
    (isOnlineNow) => {
      const alertLevel = isOnlineNow ? AlertLevel.Success : AlertLevel.Error
      alertStore.pushAlert(
        new Alert(alertLevel, isOnlineNow ? t`Vehicle connected` : t`Vehicle disconnected`),
        'vehicle-connection'
      )
    }
  )
})
