import { type RemovableRef } from '@vueuse/core'
import { diff } from 'jest-diff'
import { format as prettyFormat } from 'pretty-format'
import { type MaybeRef, getCurrentScope, onScopeDispose, ref, unref, watch } from 'vue'

import { type SettingValue, settingsManager } from '@/libs/settings-management'
import { deserialize, isEqual } from '@/libs/utils'
import type { CockpitSetting } from '@/types/settings-management'

// Idle time a value must stay stable before it is persisted to the settings manager / BlueOS.
const defaultSettingsSyncDebounceMs = 3000

// Upper bound on how long a continuously-changing value can keep deferring its write, so
// high-frequency writers still get checkpointed instead of the debounce resetting forever.
const defaultSettingsSyncMaxWaitMs = 30000

/**
 * Per-key overrides for the settings-sync write timing.
 */
type BlueOsStorageOptions = {
  /**
   * Idle time in milliseconds the value must stay stable before it is written. Defaults to
   * `defaultSettingsSyncDebounceMs`.
   */
  debounceMs?: number
  /**
   * Maximum time in milliseconds a continuously-changing value can defer its write before being
   * forced out, so high-frequency writers still get checkpointed. Defaults to
   * `defaultSettingsSyncMaxWaitMs`.
   */
  maxWaitMs?: number
}

/**
 * This composable will keep a setting in sync between the browser's local storage and BlueOS.
 *
 * When initialized, it will try to get the value from BlueOS. While BlueOS does not connect, it will use the local
 * stored value and keep trying to communicate with BlueOS to get it's value.
 *
 * Once the connection is stablished, if BlueOS doesn't have a value, it will use the local stored one and update
 * BlueOS with it. On the other hand, if BlueOS has a value, it will ask the user if they want to use the value from
 *  BlueOS or the local one. Depending on the user's choice, it will update the local value or BlueOS.
 *
 * Once everything is in sync, if the local value changes, it will update the value on BlueOS.
 * In resume, the initial source of truth is decided by the user, and once everything is in sync, the source of truth
 *  is the local value.
 * @param { string } key
 * @param { T } defaultValue
 * @param { BlueOsStorageOptions } [options] - Per-key overrides for the write debounce and max-wait
 * @returns { RemovableRef<T> }
 */
export function useBlueOsStorage<T>(
  key: string,
  defaultValue: MaybeRef<T>,
  options: BlueOsStorageOptions = {}
): RemovableRef<T> {
  const debounceMs = options.debounceMs ?? defaultSettingsSyncDebounceMs
  const maxWaitMs = options.maxWaitMs ?? defaultSettingsSyncMaxWaitMs
  const unrefedDefaultValue = unref(defaultValue)
  const valueOnLocalStorage = settingsManager.getKeyValue(key)
  let watchUpdaterTimeout: ReturnType<typeof setTimeout> | undefined = undefined
  let firstPendingChangeEpoch: number | undefined = undefined
  let lastPendingChangeEpoch: number | undefined = undefined
  let valueToBeUsedOnStart: T | undefined = undefined

  if (valueOnLocalStorage === undefined) {
    console.log(`[SettingsSyncer] Key ${key} not found on settings manager. Checking for old style value.`)
    const oldStyleValue = localStorage.getItem(key)
    if (oldStyleValue) {
      console.log(`[SettingsSyncer] Key ${key} found on old style. Migrating to new style.`)
      // If the value is not yet defined here, set to the default value
      // Set the epoch to 0 so it's considered old till changed by the user
      settingsManager.setKeyValue(key, deserialize(oldStyleValue), 0)
    } else {
      console.log(`[SettingsSyncer] Key ${key} not found on old style. Setting to default value.`)
      settingsManager.setKeyValue(key, unrefedDefaultValue as SettingValue, 0)
    }
    valueToBeUsedOnStart = unrefedDefaultValue as T
  } else {
    valueToBeUsedOnStart = valueOnLocalStorage as T
  }

  let oldRefedValue: T | undefined =
    valueToBeUsedOnStart !== undefined ? JSON.parse(JSON.stringify(valueToBeUsedOnStart)) : undefined
  const refedValue = ref<T | undefined>(valueToBeUsedOnStart)

  watch(
    refedValue,
    (newValue) => {
      const isTheSameObject = Object.is(newValue, oldRefedValue)
      const hasTheSameSerialization = prettyFormat(newValue) === prettyFormat(oldRefedValue)

      // Back at the stored value, whether reverted locally or replaced from the vehicle, so a pending write is stale.
      if (isTheSameObject || hasTheSameSerialization) {
        clearTimeout(watchUpdaterTimeout)
        watchUpdaterTimeout = undefined
        firstPendingChangeEpoch = undefined
        lastPendingChangeEpoch = undefined
        return
      }

      if (watchUpdaterTimeout) {
        clearTimeout(watchUpdaterTimeout)
      }

      if (firstPendingChangeEpoch === undefined) {
        firstPendingChangeEpoch = Date.now()
      }

      // Clamp the debounce so a value that keeps changing is still forced out once it has been
      // pending for `maxWaitMs`, instead of the reset-on-every-change debounce never firing.
      const remainingMaxWait = Math.max(0, maxWaitMs - (Date.now() - firstPendingChangeEpoch))
      const writeDelay = Math.min(debounceMs, remainingMaxWait)
      const { currentUsername, currentVehicleId } = settingsManager
      const changeEpoch = Date.now()
      lastPendingChangeEpoch = changeEpoch

      watchUpdaterTimeout = setTimeout(() => {
        firstPendingChangeEpoch = undefined
        lastPendingChangeEpoch = undefined
        // Made for a user or vehicle no longer active, so the screen reloads what the active one stores.
        if (
          settingsManager.currentUsername !== currentUsername ||
          settingsManager.currentVehicleId !== currentVehicleId
        ) {
          console.warn(`[SettingsSyncer] Dropping pending change of key ${key}, made for another user or vehicle.`)
          refedValue.value = (settingsManager.getKeyValue(key) ?? oldRefedValue) as T
          oldRefedValue = deserialize(JSON.stringify(refedValue.value)) as T
          return
        }
        const diffInValue = diff(oldRefedValue, newValue, {
          expand: false,
          contextLines: 3,
          includeChangeCounts: true,
        })
        let diffToPrint = diffInValue
        if (diffInValue && diffInValue.split('\n').length > 15) {
          const diffLines = diffInValue.split('\n')
          const truncatedDiff = diffLines.slice(0, 14).join('\n') + '\n...'
          diffToPrint = truncatedDiff
        }
        console.log(`[SettingsSyncer] Key ${key} changed on watch:\n${diffToPrint}.`)
        settingsManager.setKeyValue(key, newValue, changeEpoch)
        oldRefedValue = deserialize(JSON.stringify(newValue)) as T
      }, writeDelay)
    },
    { deep: true }
  )

  const listenerId = settingsManager.registerListener(key, (newSetting: CockpitSetting) => {
    // A stored setting can carry no value at all, and applying it would hand every consumer an
    // undefined where the returned type promises T, so the last known value is kept instead.
    const newValue = newSetting.value
    if (newValue === undefined) {
      console.warn(`[SettingsSyncer] Ignoring value-less update for key '${key}'. Keeping current value.`)
      return
    }
    if (isEqual(newValue, refedValue.value)) {
      return
    }
    // The newest change wins, and a pending local edit made after the incoming value was stored is newer.
    if (lastPendingChangeEpoch !== undefined && newSetting.epochLastChangedLocally < lastPendingChangeEpoch) {
      return
    }

    refedValue.value = newValue as T
    oldRefedValue = deserialize(JSON.stringify(refedValue.value)) as T
  })
  // Called from a component, the listener would otherwise outlive it and pile up with every remount
  if (getCurrentScope()) onScopeDispose(() => settingsManager.unregisterListener(key, listenerId))

  return refedValue as RemovableRef<T>
}
