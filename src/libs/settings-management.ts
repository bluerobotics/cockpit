/* eslint-disable vue/max-len, prettier/prettier, max-len */
import { v4 as uuidv4 } from 'uuid'

import { NoPathInBlueOsErrorName } from '@/types/blueos'
import {
  cockpitLastConnectedUserKey,
  cockpitLastConnectedVehicleKey,
  CockpitSetting,
  fallbackUsername,
  fallbackVehicleId,
  KeyValueVehicleUpdateQueue,
  localOldStyleSettingsKey,
  localSharedListAgreementsKey,
  localSharedSettingsBackupKey,
  LocalSyncedSettings,
  localSyncedSettingsKey,
  NoVehicleIdErrorName,
  OldCockpitSettingsPackage,
  SettingsListener,
  SettingsListeners,
  SettingsPackage,
  UserChangedEvent,
  UserSettings,
  vehicleIdKey,
  vehicleNewStyleSettingsKey,
  vehicleOldStyleSettingsBackupKey,
  vehicleOldStyleSettingsKey,
  VehicleOnlineEvent,
  VehicleSettings,
} from '@/types/settings-management'

import { getKeyDataFromCockpitVehicleStorage, getStatus, setKeyDataOnCockpitVehicleStorage } from './blueos'
import {
  type SharedListAgreements,
  backupSettingCopies,
  copySettingToOtherVehicles,
  hasDivergedUserScopedSettings,
  mergeUserScopedListsWithVehicle,
  seedAgreementFromBackup,
  sharedListEntryIds,
  spreadUserScopedSettings,
  unionDivergedUserScopedSettings,
  userScopedSettings,
} from './settings-scope'
import { deserialize, isEqual, sleep, tryACoupleOfTimes } from './utils'

const nullValue = 'null'
const possibleNullValues = [fallbackUsername, fallbackVehicleId, nullValue, null, undefined, '']
const keyValueUpdateDebounceTime = 100
// About 30 s per pass, so a vehicle without BlueOS fails its first pass and `vehicle-sync-complete` still fires.
// ponytail: an address that drops requests waits out the 10 s timeout on each try (~5 min per pass); bound the pass by time if that matters.
const vehicleStorageAttempts = 30
const firstPipelineRetryDelay = 10000
const maxPipelineRetryDelay = 300000

export const blueOsSettingsSyncEnablingKey = 'cockpit-enable-blueos-settings-sync'

/**
 * Whether this computer may sync its settings with BlueOS, as chosen in the Dev settings menu (on by default)
 * @returns {boolean} False only when the user turned the sync off
 */
export const isBlueOsSettingsSyncEnabled = (): boolean => localStorage.getItem(blueOsSettingsSyncEnablingKey) !== 'false'

// No `undefined`: a cleared setting is spelled `null`, so writing one with no value at all is a type error.
export type SettingValue = string | number | boolean | object | null

/**
 * Error thrown when the vehicle ID does not match the expected ID
 */
export class VehicleIdMismatchError extends Error {
  /**
   * Constructor for the VehicleIdMismatchError
   * @param {string} message - The message of the error
   */
  constructor(message: string) {
    super(message)
    this.name = 'VehicleIdMismatchError'
  }
}

/**
 * Error thrown when the vehicle connection fails
 */
export class VehicleConnectionError extends Error {
  /**
   * Constructor for the VehicleConnectionError
   * @param {string} message - The message of the error
   */
  constructor(message: string) {
    super(message)
    this.name = 'VehicleConnectionError'
  }
}

/**
 * Interface for the storage adapter
 */
export interface StorageAdapter {
  /**
   * Gets an item from the storage
   * @param {string} key - The key of the item to get
   * @returns {string | null} The value of the item
   */
  getItem(key: string): string | null
  /**
   * Sets an item in the storage
   * @param {string} key - The key of the item to set
   * @param {string} value - The value of the item to set
   */
  setItem(key: string, value: string): void
  /**
   * Removes an item from the storage
   * @param {string} key - The key of the item to remove
   */
  removeItem(key: string): void
  /**
   * Gets all the keys from the storage
   * @returns {string[]} All the keys from the storage
   */
  getAllKeys(): string[]
}

/**
 * Local storage adapter
 */
export class LocalStorageAdapter implements StorageAdapter {
  /**
   *
   * @param {string} key - The key of the item to get
   * @returns {string | null} The value of the item
   */
  getItem(key: string): string | null {
    return localStorage.getItem(key)
  }
  /**
   *
   * @param {string} key - The key of the item to set
   * @param {string} value - The value of the item to set
   */
  setItem(key: string, value: string): void {
    localStorage.setItem(key, value)
  }
  /**
   *
   * @param {string} key - The key of the item to remove
   */
  removeItem(key: string): void {
    localStorage.removeItem(key)
  }
  /**
   * Gets all the keys from the local storage
   * @returns {string[]} All the keys from the local storage
   */
  getAllKeys(): string[] {
    return Object.keys(localStorage)
  }
}

/**
 * Vehicle adapter interface
 */
export interface VehicleAdapter {
  /**
   * Gets a key-value pair from the vehicle storage
   * @param {string} address - The address of the vehicle
   * @param {string} key - The key of the item to get
   * @returns {any} The value of the item
   */
  getKeyData(address: string, key: string): Promise<any>
  /**
   * Sets a key-value pair in the vehicle storage
   * @param {string} address - The address of the vehicle
   * @param {string} key - The key of the item to set
   * @param {any} data - The data to set
   */
  setKeyData(address: string, key: string, data: any): Promise<void>
}

/**
 * BlueOS vehicle adapter
 */
export class BlueOSVehicleAdapter implements VehicleAdapter {
  /**
   *
   * @param {string} address - The address of the vehicle
   * @param {string} key - The key of the item to get
   * @returns {any} The value of the item
   */
  async getKeyData(address: string, key: string): Promise<any> {
    return getKeyDataFromCockpitVehicleStorage(address, key)
  }
  /**
   * Sets a key-value pair in the vehicle storage
   * @param {string} address - The address of the vehicle
   * @param {string} key - The key of the item to set
   * @param {any} data - The data to set
   * @returns {Promise<void>} A promise that resolves when the data is set
   */
  async setKeyData(address: string, key: string, data: any): Promise<void> {
    return setKeyDataOnCockpitVehicleStorage(address, key, data)
  }
}

/**
 * Manager for synced settings
 *
 * This class is responsible for managing the synced settings on Cockpit.
 * It is responsible for syncing settings between the local storage and the vehicle storage.
 *
 * The settings are stored in the local storage under the key `cockpit-synced-settings`.
 * The key is a JSON object that maps user IDs to vehicle IDs, which in turn map to key-value pairs.
 *
 * The settings are synced to the vehicle storage under the path `settings/{userId}/{key}`.
 *
 * The key-value pair contain an epoch time of when the setting was last changed locally.
 *
 * When a setting is changed, the change is pushed to the vehicle update queue.
 * When the vehicle comes online, the settings are synced with the vehicle.
 *
 * When the topside (local storage) and the vehicle have different values for the same setting, the value with the
 * newest epoch is preferred. If the epochs are the same, the value from the vehicle are preferred.
 */
export class SettingsManager {
  public currentUsername: string = fallbackUsername
  public currentVehicleId: string = fallbackVehicleId
  private listeners: SettingsListeners = {}
  private keyValueUpdateTimeouts: Record<string, ReturnType<typeof setTimeout>> = {}
  private pendingKeyValues: Record<
    string,
    {
      /**
       * User the write belongs to
       */
      userId: string
      /**
       * Vehicle the write belongs to
       */
      vehicleId: string
      /**
       * Value being written
       */
      value: SettingValue
    }
  > = {}
  private lastLocalUserVehicleSettings: SettingsPackage = {}
  private currentVehicleAddress: string = nullValue
  private onlineSession = 0
  private pipelinePassSession = 0
  private pipelinePass: Promise<void> = Promise.resolve()
  private keyValueVehicleUpdateQueue: KeyValueVehicleUpdateQueue = {}
  private initialLoadingComplete = false
  private cachedSettings: LocalSyncedSettings | null = null
  private shareUserScopedSettings = true
  /**
   * Whether shared settings held different values on different vehicles at startup and were combined
   */
  public sharedDivergedSettingsOnStart = false
  private pendingSharedListAgreements: SharedListAgreements = {}
  private storage: StorageAdapter
  private vehicle: VehicleAdapter

  /**
   * Constructor for the SettingsManager
   * @param {StorageAdapter} storage - The storage adapter to use
   * @param {VehicleAdapter} vehicle - The vehicle adapter to use
   */
  constructor(storage?: StorageAdapter, vehicle?: VehicleAdapter) {
    this.storage = storage || new LocalStorageAdapter()
    this.vehicle = vehicle || new BlueOSVehicleAdapter()
    console.log('[SettingsManager]', 'Initializing settings manager.')
    this.reconcileUserScopedSettings()
    this.initLocalSettings()
    this.lastLocalUserVehicleSettings = { ...this.getSettingsForUserAndVehicle(this.currentUsername, this.currentVehicleId) }
    this.initialLoadingComplete = true
    console.log('[SettingsManager]', 'Settings manager initialized.')
  }

  /**
   * Sets a key-value pair in the local settings
   * @param {string} key - The key of the setting to update
   * @param {any} value - The new value of the setting
   * @param {number} epochChange - The epoch time of the setting to update
   * @param {string} userId - The ID of the user to which the setting belongs
   * @param {string} vehicleId - The ID of the vehicle to which the setting belongs
   */
  public setKeyValue = async <T extends SettingValue>(
    key: string,
    value: T,
    epochChange?: number,
    userId?: string,
    vehicleId?: string
  ): Promise<void> => {
    if (this.isNullValue(userId)) {
      userId = this.currentUsername || fallbackUsername
    }
    if (this.isNullValue(vehicleId)) {
      vehicleId = this.currentVehicleId || fallbackVehicleId
    }

    if (this.keyValueUpdateTimeouts[key]) {
      clearTimeout(this.keyValueUpdateTimeouts[key])
    }

    this.pendingKeyValues[key] = { userId: userId!, vehicleId: vehicleId!, value: value ?? null }
    this.keyValueUpdateTimeouts[key] = setTimeout(async () => {
      delete this.pendingKeyValues[key]
      const newEpoch = epochChange !== undefined ? epochChange : Date.now()
      console.log(`[SettingsManager] Updating value of key '${key}' for user '${userId}' and vehicle '${vehicleId}'.`)
      // `undefined` is dropped by JSON.stringify, so it would reach storage and the vehicle as a setting with no value
      // at all. `null` is how a deliberately cleared setting is spelled, and it survives the round-trip.
      if (value === undefined) {
        console.warn(`[SettingsManager] Key '${key}' was written with no value. Storing 'null' instead.`)
      }
      const storedValue = value ?? null
      const newSetting = {
        epochLastChangedLocally: newEpoch,
        value: storedValue,
      }
      const localSettings = this.getLocalSettings()
      if (!localSettings[userId!]) {
        localSettings[userId!] = {}
      }
      if (!localSettings[userId!][vehicleId!]) {
        localSettings[userId!][vehicleId!] = {}
      }
      localSettings[userId!][vehicleId!][key] = newSetting
      this.setLocalSettings(localSettings)
      this.notifyAllListenersAboutSettingsChange()

      this.pushKeyValueUpdateToVehicleUpdateQueue(vehicleId!, userId!, key, storedValue, newEpoch)

      // A failed push must not escape this timeout as an unhandled rejection. The updates stay in the
      // vehicle queue, so whatever drains it next retries them.
      try {
        await this.sendKeyValueUpdatesToVehicle(userId!, vehicleId!, this.currentVehicleAddress)
      } catch (error) {
        console.error('[SettingsManager]', `Could not send queued settings to vehicle '${vehicleId}'.`, error)
      }

    }, keyValueUpdateDebounceTime)
  }

  /**
   * Gets a key-value pair from the local settings
   * @param {string} key - The key of the setting to get
   * @param {string} userId - The ID of the user to which the setting belongs
   * @param {string} vehicleId - The ID of the vehicle to which the setting belongs
   * @returns {any | undefined} The value of the setting
   */
  public getKeyValue = <T extends SettingValue>(key: string, userId?: string, vehicleId?: string): T | undefined => {
    if (userId === undefined) {
      userId = this.currentUsername
    }

    if (vehicleId === undefined) {
      vehicleId = this.currentVehicleId
    }

    // Writes are debounced, so a read right after one would otherwise return the value it replaces.
    const pending = this.pendingKeyValues[key]
    if (pending?.userId === userId && pending.vehicleId === vehicleId) return pending.value as T

    const localSettings = this.getLocalSettings()

    if (localSettings[userId][vehicleId][key] === undefined) {
      return undefined
    }

    return localSettings[userId][vehicleId][key].value
  }

  /**
   * Copies a user's setting from one vehicle to all of that user's other vehicles. Vehicles that are not connected
   * receive it at their next connection, where its newer epoch wins.
   * @param {string} key - The key of the setting to copy
   * @param {string} userId - The ID of the user to which the setting belongs
   * @param {string} fromVehicleId - The ID of the vehicle holding the setting to copy
   * @returns {string[]} The IDs of the vehicles that received the setting
   * @throws {Error} When the values the copy would replace cannot be backed up first
   */
  public copyKeyToOtherVehicles = (key: string, userId: string, fromVehicleId: string): string[] => {
    const localSettings = this.getLocalSettings()
    const otherVehicleIds = Object.keys(localSettings[userId] ?? {}).filter((vehicleId) => vehicleId !== fromVehicleId)
    if (!this.storeSettingCopiesBackup(localSettings, userId, otherVehicleIds, [key])) {
      throw new Error(`Could not back up the values of '${key}' that the copy would replace.`)
    }
    const epoch = Date.now()
    const targets = copySettingToOtherVehicles(localSettings, key, userId, fromVehicleId, epoch)
    if (targets.length === 0) return targets

    this.setLocalSettings(localSettings)
    this.notifyAllListenersAboutSettingsChange()
    const value = localSettings[userId][fromVehicleId][key].value
    targets.forEach((vehicleId) => this.pushKeyValueUpdateToVehicleUpdateQueue(vehicleId, userId, key, value, epoch))
    if (targets.includes(this.currentVehicleId)) {
      this.sendKeyValueUpdatesToVehicle(userId, this.currentVehicleId, this.currentVehicleAddress).catch((error) => {
        console.error('[SettingsManager]', `Could not send copied key '${key}' to the connected vehicle.`, error)
      })
    }
    return targets
  }

  /**
   * Registers a listener for local settings changes
   * @param {string} key - The key of the setting to listen for
   * @param {SettingsListener} callback - The callback to call when the setting changes
   * @returns {string} The key of the setting that was listened to
   */
  public registerListener = (key: string, callback: SettingsListener): string => {
    const listenerId = uuidv4()
    if (!this.listeners[key]) {
      this.listeners[key] = []
    }
    this.listeners[key].push({ id: listenerId, callback })
    return listenerId
  }

  /**
   * Unregisters a listener for local settings changes
   * @param {string} key - The key of the setting to unregister the listener for
   * @param {string} listenerId - The id of the listener to unregister
   */
  public unregisterListener = (key: string, listenerId: string): void => {
    if (!this.listeners[key]) {
      return
    }
    this.listeners[key] = this.listeners[key].filter((listener) => listener.id !== listenerId)
  }

  /**
   * Retrieves the current local settings
   * @returns {LocalSyncedSettings} The local settings
   */
  public getLocalSettings = (): LocalSyncedSettings => {
    if (this.cachedSettings) {
      return this.cachedSettings
    }
    const storedLocalSettings = this.storage.getItem(localSyncedSettingsKey)
    if (storedLocalSettings) {
      this.cachedSettings = deserialize(storedLocalSettings)
      return this.cachedSettings!
    }
    return {}
  }

  /**
   * Removes every setting a user has on this computer
   * @param {string} username - The user to remove
   */
  public deleteLocalUser = (username: string): void => {
    const localSettings = this.getLocalSettings()
    if (!(username in localSettings)) return
    delete localSettings[username]
    this.setLocalSettings(localSettings)
    this.dropUserFromSharedSettingRecords(username)
  }

  /**
   * Drops a user from the records of shared settings kept on this computer
   * @param {string} username - The user to drop
   */
  private dropUserFromSharedSettingRecords = (username: string): void => {
    ;[localSharedSettingsBackupKey, localSharedListAgreementsKey].forEach((key) => {
      const stored = this.readStoredObject<Record<string, unknown>>(key)
      if (stored === undefined || !(username in stored)) return
      delete stored[username]
      this.storage.setItem(key, JSON.stringify(stored))
    })
  }

  /**
   * Reads a JSON object kept on this computer only
   * @param {string} key - The storage key to read
   * @returns {T | undefined} The stored object, or undefined when it is missing or cannot be read
   */
  private readStoredObject = <T extends object>(key: string): T | undefined => {
    try {
      const parsed = JSON.parse(this.storage.getItem(key) ?? 'null')
      return typeof parsed === 'object' && parsed !== null ? (parsed as T) : undefined
    } catch (error) {
      console.warn('[SettingsManager]', `Ignoring unreadable stored value of '${key}'.`, error)
      return undefined
    }
  }

  /**
   * Records which entries of the shared lists this computer and some vehicles both hold, so the next merge with each
   * vehicle can tell an entry one side deleted from an entry the other side added. Failing to record only makes the
   * next merge combine the lists, which keeps every entry.
   * @param {SharedListAgreements} agreements - The agreed ids per user, vehicle and key
   */
  private recordSharedListAgreements = (agreements: SharedListAgreements): void => {
    try {
      const stored = this.readStoredObject<SharedListAgreements>(localSharedListAgreementsKey) ?? {}
      Object.entries(agreements).forEach(([userId, agreementsByVehicle]) => {
        stored[userId] ??= {}
        Object.entries(agreementsByVehicle).forEach(([vehicleId, agreement]) => {
          stored[userId][vehicleId] = { ...stored[userId][vehicleId], ...agreement }
        })
      })
      this.storage.setItem(localSharedListAgreementsKey, JSON.stringify(stored))
    } catch (error) {
      console.error('[SettingsManager]', 'Could not record the shared lists agreed with the vehicle.', error)
    }
  }

  /**
   * Records the agreements found by the last merge with the vehicle, once its result is stored on this computer
   */
  private commitSharedListAgreements = (): void => {
    this.recordSharedListAgreements(this.pendingSharedListAgreements)
    this.pendingSharedListAgreements = {}
  }

  /**
   * Records copies of some keys into the local backup of settings shared across vehicles
   * @param {LocalSyncedSettings} settings - The local settings holding the copies
   * @param {string} userId - The ID of the user whose copies are recorded
   * @param {string[]} vehicleIds - The IDs of the vehicles whose copies are recorded
   * @param {string[]} keys - The keys to record
   * @returns {boolean} Whether the backup was stored
   */
  private storeSettingCopiesBackup = (
    settings: LocalSyncedSettings,
    userId: string,
    vehicleIds: string[],
    keys: string[]
  ): boolean => {
    try {
      const backup = this.readStoredObject<LocalSyncedSettings>(localSharedSettingsBackupKey) ?? {}
      backupSettingCopies(backup, settings, userId, vehicleIds, keys)
      this.storage.setItem(localSharedSettingsBackupKey, JSON.stringify(backup))
      return true
    } catch (error) {
      console.error('[SettingsManager]', 'Could not back up settings shared across vehicles.', error)
      return false
    }
  }

  /**
   * Backs up every copy of the shared settings once, then combines the copies that diverged across vehicles. Sharing
   * stays off for the session when either step fails, so no copy is overwritten without a backup to restore it from.
   */
  private reconcileUserScopedSettings = (): void => {
    try {
      const localSettings = this.getLocalSettings()
      if (this.readStoredObject(localSharedSettingsBackupKey) === undefined) {
        // Written in one go, so a full storage leaves either every user backed up or none.
        const backup: LocalSyncedSettings = {}
        const sharedKeys = Object.keys(userScopedSettings)
        Object.entries(localSettings).forEach(([userId, userSettings]) =>
          backupSettingCopies(backup, localSettings, userId, Object.keys(userSettings), sharedKeys)
        )
        this.storage.setItem(localSharedSettingsBackupKey, JSON.stringify(backup))
      }
      if (!hasDivergedUserScopedSettings(localSettings)) return
      unionDivergedUserScopedSettings(localSettings, Date.now())
      // The current vehicle is not loaded yet, so ties go to the last connected one, whose values were last on screen.
      const lastConnectedVehicleId = this.retrieveLastConnectedVehicle()
      this.setLocalSettings(localSettings, this.isNullValue(lastConnectedVehicleId) ? fallbackVehicleId : lastConnectedVehicleId!)
      this.sharedDivergedSettingsOnStart = this.shareUserScopedSettings
    } catch (error) {
      this.shareUserScopedSettings = false
      // Drops whatever was changed in place, so startup goes on from the settings as stored.
      this.cachedSettings = null
      console.error('[SettingsManager]', 'Could not prepare settings shared across vehicles. Keeping them per vehicle.', error)
    }
  }

  /**
   * Sets the local settings
   * @param {LocalSyncedSettings} newSettings - The new local settings
   * @param {string} preferredVehicleId - Vehicle whose copy of a shared setting wins when epochs tie
   */
  private setLocalSettings = (newSettings: LocalSyncedSettings, preferredVehicleId = this.currentVehicleId): void => {
    console.log('[SettingsManager]', 'Setting/saving local settings.')
    // Shared settings are written into every vehicle package, which can outgrow the storage quota, so a failed write
    // falls back to storing the settings per vehicle instead of losing them.
    if (this.shareUserScopedSettings) {
      try {
        // Copies only the two container levels the spread reassigns, since values can be reactive proxies that cannot be cloned.
        const sharedSettings: LocalSyncedSettings = Object.fromEntries(
          Object.entries(newSettings).map(([userId, userSettings]) => [
            userId,
            Object.fromEntries(Object.entries(userSettings).map(([vehicleId, settings]) => [vehicleId, { ...settings }])),
          ])
        )
        spreadUserScopedSettings(sharedSettings, preferredVehicleId)
        this.storage.setItem(localSyncedSettingsKey, JSON.stringify(sharedSettings))
        this.cachedSettings = sharedSettings
        return
      } catch (error) {
        this.shareUserScopedSettings = false
        console.error('[SettingsManager]', 'Could not share settings across vehicles. Keeping them per vehicle.', error)
      }
    }
    this.cachedSettings = newSettings
    this.storage.setItem(localSyncedSettingsKey, JSON.stringify(newSettings))
  }

  /**
   * Sets the local settings for a specific user and vehicle
   * @param {string} userId - The ID of the user
   * @param {string} vehicleId - The ID of the vehicle
   * @param {SettingsPackage} settings - The settings to set
   */
  private setLocalSettingsForUserAndVehicle = (userId: string, vehicleId: string, settings: SettingsPackage): void => {
    const localSettings = this.getLocalSettings()

    if (!localSettings[userId]) {
      localSettings[userId] = {}
    }

    localSettings[userId][vehicleId] = settings
    this.setLocalSettings(localSettings)
  }

  /**
   * Checks if a value is null or undefined
   * @param {string | undefined | null} value - The value to check
   * @returns {boolean} True if the value is null or undefined, false otherwise
   */
  private isNullValue = (value: string | undefined | null): boolean => {
    return possibleNullValues.includes(value) || value === undefined
  }

  /**
   * Notifies listeners of local settings changes, so they can update their UI.
   */
  private notifyAllListenersAboutSettingsChange = (): void => {
    if (!this.initialLoadingComplete) {
      return
    }

    const settings = this.getLocalSettings()
    if (this.lastLocalUserVehicleSettings !== undefined && Object.keys(settings).length > 0) {
      if (settings[this.currentUsername] && settings[this.currentUsername][this.currentVehicleId]) {
        Object.keys(settings[this.currentUsername][this.currentVehicleId]).forEach((key) => {
          const oldSetting = this.lastLocalUserVehicleSettings[key]
          const newSetting = settings[this.currentUsername][this.currentVehicleId][key]
          if (!isEqual(oldSetting, newSetting)) {
            this.notifyListenersAboutKeyChange(key, newSetting)
          }
        })
        this.lastLocalUserVehicleSettings = { ...settings[this.currentUsername][this.currentVehicleId] }
      }
    }
  }

  /**
   * Retrieves the last connected user
   * @returns {string | null} The last connected user (or null if there is none)
   */
  private retrieveLastConnectedUser = (): string | null => {
    return this.storage.getItem(cockpitLastConnectedUserKey)
  }

  /**
   * Retrieves the last connected vehicle
   * @returns {string | null} The last connected vehicle (or null if there is none)
   */
  private retrieveLastConnectedVehicle = (): string | null => {
    return this.storage.getItem(cockpitLastConnectedVehicleKey)
  }

  /**
   * Saves the last connected user
   * @param {string} userId - The user ID to save
   */
  private saveLastConnectedUser = (userId: string): void => {
    console.log('[SettingsManager]', 'Saving last connected user:', userId)
    this.storage.setItem(cockpitLastConnectedUserKey, userId)
  }

  /**
   * Saves the last connected vehicle
   * @param {string} vehicleId - The vehicle ID to save
   */
  private saveLastConnectedVehicle = (vehicleId: string): void => {
    console.log('[SettingsManager]', 'Saving last connected vehicle:', vehicleId)
    this.storage.setItem(cockpitLastConnectedVehicleKey, vehicleId)
  }

  /**
   * Migrates old-style settings to the new style
   * @param {OldCockpitSettingsPackage} oldStyleSettings - The old-style settings
   * @returns {SettingsPackage} The new-style settings
   */
  private getMigratedOldStyleSettingsPackage = (oldStyleSettings: OldCockpitSettingsPackage): SettingsPackage => {
    const newSettings: SettingsPackage = {}
    Object.keys(oldStyleSettings).forEach((key) => {
      newSettings[key] = {
        epochLastChangedLocally: 0,
        value: oldStyleSettings[key],
      }
    })

    return newSettings
  }

  /**
   * Notifies listeners of local settings changes
   * @param {string} key - The key of the setting that changed
   * @param {CockpitSetting} newSetting - The new setting
   */
  private notifyListenersAboutKeyChange = (key: string, newSetting: CockpitSetting): void => {
    const listeners = this.listeners[key]
    if (!listeners) {
      return
    }
    listeners.forEach((listener) => {
      listener.callback(newSetting)
    })
  }

  /**
   * Checks if settings exist for the specified user and vehicle
   * @param {string} userId - The user ID to check
   * @param {string} vehicleId - The vehicle ID to check
   * @returns {boolean} True if settings exist for the user/vehicle pair, false otherwise
   */
  private hasSettingsForUserAndVehicle = (userId: string, vehicleId: string): boolean => {
    const localSettings = this.getLocalSettings()
    return Boolean(localSettings) && Boolean(localSettings[userId]) && Boolean(localSettings[userId][vehicleId])
  }

  /**
   * Retrieves settings for a specific user and vehicle
   * @param {string} userId - The user ID
   * @param {string} vehicleId - The vehicle ID
   * @returns {SettingsPackage} The settings for the user and vehicle
   */
  private getSettingsForUserAndVehicle = (userId: string, vehicleId: string): SettingsPackage => {
    const localSettings = this.getLocalSettings()

    if (!localSettings[userId]) {
      return {}
    }
    if (!localSettings[userId][vehicleId]) {
      return {}
    }

    return localSettings[userId][vehicleId]
  }

  /**
   * Adds a new key-value update to the vehicle update queue
   * @param {string} vehicleId - The ID of the vehicle to which the update belongs
   * @param {string} userId - The ID of the user to which the update belongs
   * @param {string} key - The key of the setting to update
   * @param {any} value - The new value of the setting
   * @param {number} epochChange - The epoch time of the setting to update
   */
  private pushKeyValueUpdateToVehicleUpdateQueue = (
    vehicleId: string,
    userId: string,
    key: string,
    value: any,
    epochChange: number
  ): void => {
    if (!this.keyValueVehicleUpdateQueue[vehicleId]) {
      this.keyValueVehicleUpdateQueue[vehicleId] = {}
    }
    if (!this.keyValueVehicleUpdateQueue[vehicleId][userId]) {
      this.keyValueVehicleUpdateQueue[vehicleId][userId] = {}
    }
    this.keyValueVehicleUpdateQueue[vehicleId][userId][key] = { value, epochChange }
  }

  /**
   * Runs a vehicle-storage request with the pipeline's retries, dropping the pass once its link is gone so a
   * new link does not wait for its tries to run out.
   * @param {() => Promise<T>} fn - The request to run
   * @param {number} times - How many times to try it
   * @param {number} delay - The delay between tries, in milliseconds
   * @returns {Promise<T>} The result of the request
   */
  private tryOnVehicle = <T>(fn: () => Promise<T>, times = vehicleStorageAttempts, delay = 1000): Promise<T> => {
    const tryIfLinkIsCurrent = (): Promise<T> => {
      if (this.pipelinePassSession !== this.onlineSession) {
        return Promise.reject(new DOMException('The vehicle link changed, so this sync pass was dropped.', 'AbortError'))
      }
      return fn()
    }
    return tryACoupleOfTimes(tryIfLinkIsCurrent, times, delay, `Error while trying to execute function '${fn.name}'`)
  }

  /**
   * Retrieves settings from the vehicle
   * @param {string} vehicleAddress - The address of the vehicle to retrieve settings from
   * @returns {Promise<VehicleSettings>} The settings from the vehicle. If no settings are found, an empty object is returned.
   */
  private getValidSettingsFromVehicle = async (vehicleAddress: string): Promise<VehicleSettings> => {
    // Before any vehicle has connected there is no address to read from, which for our purposes is the
    // same as a vehicle with no settings stored on it.
    if (this.isNullValue(vehicleAddress)) {
      return {}
    }

    // eslint-disable-next-line vue/max-len, prettier/prettier, max-len
    const getSettingsFn = (): Promise<VehicleSettings | undefined> => this.vehicle.getKeyData(vehicleAddress, vehicleNewStyleSettingsKey)
    try {
      const maybeSettings = await this.tryOnVehicle(getSettingsFn, 5, 300)
      if (maybeSettings !== undefined) {
        return maybeSettings
      } else {
        console.warn(`[SettingsManager] No settings found on vehicle. Using empty settings.`)
        return {}
      }
    } catch (error) {
      throw new VehicleConnectionError(`Could not get settings from vehicle. ${error}`)
    }
  }

  /**
   * Confirms that the vehicle ID matches the expected ID
   * @param {string} vehicleAddress - The address of the vehicle to confirm
   * @param {string} vehicleId - The expected ID of the vehicle
   * @throws {Error} If the vehicle ID does not match the expected ID
   */
  private confirmVehicleIdOrThrow = async (vehicleAddress: string, vehicleId: string): Promise<void> => {
    try {
      const idOnVehicle = await this.vehicle.getKeyData(vehicleAddress, vehicleIdKey)
      if (idOnVehicle !== vehicleId) {
        throw new VehicleIdMismatchError(
          `Vehicle ID mismatch. Expected '${vehicleId}' and got '${idOnVehicle}' for vehicle on address '${vehicleAddress}'.`
        )
      }
    } catch (error) {
      if ((error as Error).name === NoPathInBlueOsErrorName) {
        const noVehicleIdError = new Error(`Could not confirm vehicle ID. ${error}`)
        noVehicleIdError.name = NoVehicleIdErrorName
        throw noVehicleIdError
      } else {
        throw new VehicleConnectionError(`Could not confirm vehicle ID. ${error}`)
      }
    }
  }

  /**
   * Retrieves the vehicle ID from the vehicle or generates a new one
   * @param {string} vehicleAddress - The address of the vehicle to retrieve the ID from
   * @returns {Promise<string>} The vehicle ID
   */
  private getVehicleIdFromVehicleOrGenerateAndPushANewOne = async (vehicleAddress: string): Promise<string> => {
    // eslint-disable-next-line vue/max-len, prettier/prettier, max-len
    const getVehicleIdFn = (): Promise<string | undefined> => this.vehicle.getKeyData(vehicleAddress, vehicleIdKey)
    const maybeId = await this.tryOnVehicle(getVehicleIdFn)
    if (typeof maybeId === 'string') {
      return maybeId
    } else {
      console.error(`[SettingsManager] Vehicle ID is not defined. Generating a new one.`)
      return this.generateAndPushNewVehicleId(vehicleAddress)
    }
  }

  /**
   * Generates a new vehicle ID and pushes it to the vehicle
   * @param {string} vehicleAddress - The address of the vehicle to generate the ID for
   * @returns {Promise<string>} The generated vehicle ID
   */
  private generateAndPushNewVehicleId = async (vehicleAddress: string): Promise<string> => {
    const newVehicleId = uuidv4()
    console.log(`Trying to set new vehicle ID '${newVehicleId}' on vehicle '${vehicleAddress}'.`)

    // eslint-disable-next-line vue/max-len, prettier/prettier, max-len
    const setVehicleIdFn = (): Promise<void> => this.vehicle.setKeyData(vehicleAddress, vehicleIdKey, newVehicleId)
    await this.tryOnVehicle(setVehicleIdFn)

    console.log(`Successfully set new vehicle ID '${newVehicleId}' on vehicle '${vehicleAddress}'.`)

    return newVehicleId
  }

  /**
   * Sends key value updates to a vehicle
   * @param {string} userId - The ID of the user to which the updates belong
   * @param {string} vehicleId - The ID of the vehicle to which the updates belong
   * @param {string} vehicleAddress - The address of the vehicle to send updates to
   */
  private sendKeyValueUpdatesToVehicle = async (
    userId: string,
    vehicleId: string,
    vehicleAddress: string
  ): Promise<void> => {
    // Without an address there is nowhere to send the updates to, and they stay queued until there is one.
    if (this.isNullValue(vehicleAddress)) {
      return
    }

    if (
      !this.keyValueVehicleUpdateQueue[vehicleId] ||
      !this.keyValueVehicleUpdateQueue[vehicleId]?.[userId] ||
      Object.keys(this.keyValueVehicleUpdateQueue[vehicleId][userId]).length === 0
    ) {
      return
    }

    // Let's first get the settings from the vehicle, so we only update the settings that have changed
    const vehicleSettings = await this.getValidSettingsFromVehicle(vehicleAddress)
    await this.confirmVehicleIdOrThrow(vehicleAddress, vehicleId)

    while (Object.keys(this.keyValueVehicleUpdateQueue[vehicleId][userId]).length !== 0) {
      // A failing key is kept in the queue and retried once per second, so if the vehicle goes away
      // mid-drain we stop here and leave the rest to the next connection.
      if (this.currentVehicleAddress !== vehicleAddress) {
        return
      }

      const updatesForUser = Object.entries(this.keyValueVehicleUpdateQueue[vehicleId][userId])
      for (const [key, update] of updatesForUser) {
        // A setting with no value would land on the vehicle as an entry every topside then reads back as a valid
        // setting, so it is dropped whether or not the key already exists there.
        if (update.value === undefined) {
          delete this.keyValueVehicleUpdateQueue[vehicleId][userId][key]
          continue
        }
        // A value-less entry already on the vehicle counts as no setting at all, so its epoch must not win the
        // comparison below and shield itself from the real value being sent.
        if (vehicleSettings[userId]?.[key]?.value !== undefined) {
          const sameValue = isEqual(vehicleSettings[userId][key].value, update.value)
          const vehicleSettingIsNewer = vehicleSettings[userId][key].epochLastChangedLocally > update.epochChange
          if (sameValue || vehicleSettingIsNewer) {
            delete this.keyValueVehicleUpdateQueue[vehicleId][userId][key]
            continue
          }
        }
        console.log(`[SettingsManager] Sending updated key '${key}' for user '${userId}' to vehicle '${vehicleId}'.`)
        try {
          const listMerged = this.shareUserScopedSettings && userScopedSettings[key] === 'union'
          const setting: CockpitSetting = {
            epochLastChangedLocally: update.epochChange,
            value: update.value,
            ...(listMerged && { listMerged }),
          }
          await this.vehicle.setKeyData(vehicleAddress, `${vehicleNewStyleSettingsKey}/${userId}/${key}`, setting)
          delete this.keyValueVehicleUpdateQueue[vehicleId][userId][key]
          this.recordSentSharedList(userId, vehicleId, key, update.value)
        } catch (error) {
          const msg = `Error sending key '${key}' for user '${userId}' to vehicle '${vehicleId}'.`
          console.error('[SettingsManager]', msg, error)
        }
      }
      await sleep(1000)
    }
  }

  /**
   * Checks if the current vehicle address is defined
   * @returns {boolean} True if the current vehicle address is defined, false otherwise
   */
  private hasVehicleAddress = (): boolean => {
    return !this.isNullValue(this.currentVehicleAddress)
  }

  /**
   * Checks if the vehicle settings are in the new style
   * @param {VehicleSettings} vehicleSettings - The vehicle settings to check
   * @returns {boolean} True if the vehicle settings are in the new style, false otherwise
   */
  private areVehicleSettingsInNewStyle = (vehicleSettings: VehicleSettings): boolean => {
    // Check if there are keys (users) in the vehicle settings
    const users = Object.keys(vehicleSettings)
    if (users.length === 0) {
      console.debug('[SettingsManager] No users found in vehicle settings. Assuming this is compliant with the new style.')
      return true
    }

    // Check if the values are SettingsPackage
    for (const user of users) {
      const userSettings = vehicleSettings[user]
      for (const key of Object.keys(userSettings)) {
        if (userSettings[key].epochLastChangedLocally === undefined) {
          console.debug(`[SettingsManager] User '${user}' has a setting with an undefined epoch. Assuming this is not compliant with the new style.`)
          return false
        }
      }
    }
    return true
  }

  /**
   * Backs up the current vehicle settings, if there's no backup yet, and pushes them to the vehicle
   * @param {string} vehicleAddress - The address of the vehicle to backup settings for
   */
  private backupOldStyleVehicleSettingsIfNeeded = async (vehicleAddress: string): Promise<void> => {
    console.info(`[SettingsManager] Looking for old-style settings backup on vehicle '${vehicleAddress}'.`)

    // eslint-disable-next-line vue/max-len, prettier/prettier, max-len, @typescript-eslint/explicit-function-return-type
    const getOldStyleVehicleSettingsBackupFn = () => this.vehicle.getKeyData(vehicleAddress, vehicleOldStyleSettingsBackupKey)
    const oldStyleVehicleSettingsBackup = await this.tryOnVehicle(getOldStyleVehicleSettingsBackupFn)

    if (oldStyleVehicleSettingsBackup !== undefined) {
      console.info('[SettingsManager] Found old-style settings backup on vehicle. Skipping backup.')
      return
    }

    console.info('[SettingsManager] Retrieving old-style vehicle settings.')
    // eslint-disable-next-line vue/max-len, prettier/prettier, max-len, @typescript-eslint/explicit-function-return-type
    const getOldStyleVehicleSettingsFn = () => this.vehicle.getKeyData(vehicleAddress, vehicleOldStyleSettingsKey)
    const oldStyleVehicleSettings = await this.tryOnVehicle(getOldStyleVehicleSettingsFn)

    if (!oldStyleVehicleSettings || Object.keys(oldStyleVehicleSettings).length === 0) {
      console.warn('[SettingsManager] No old-style vehicle settings found. Skipping backup.')
      return
    }
    console.info('[SettingsManager] No old-style settings backup found on vehicle. Backing up current old-style settings.')

    // eslint-disable-next-line vue/max-len, prettier/prettier, max-len
    const setOldStyleVehicleSettingsBackupFn = (): Promise<void> => this.vehicle.setKeyData(vehicleAddress, vehicleOldStyleSettingsBackupKey, oldStyleVehicleSettings)
    await this.tryOnVehicle(setOldStyleVehicleSettingsBackupFn)
    console.info('[SettingsManager] Successfully backed up old-style vehicle settings.')
  }

  /**
   * Migrates old-style vehicle settings to the new style, if needed, and pushes them to the vehicle
   * @param {string} vehicleAddress - The address of the vehicle to migrate settings for
   */
  private migrateOldStyleVehicleSettingsIfNeeded = async (vehicleAddress: string): Promise<void> => {
    console.info('[SettingsManager] Checking if vehicle settings are in the new style already.')

    console.info('[SettingsManager] Retrieving new-style vehicle settings.')
    // eslint-disable-next-line @typescript-eslint/explicit-function-return-type
    const newStyleVehicleSettingsFn = () => this.vehicle.getKeyData(vehicleAddress, vehicleNewStyleSettingsKey)
    const newStyleVehicleSettings = await this.tryOnVehicle(newStyleVehicleSettingsFn)

    if (newStyleVehicleSettings && this.areVehicleSettingsInNewStyle(newStyleVehicleSettings)) {
      console.info('[SettingsManager] Vehicle settings in the new style already exist. Skipping migration.')
      return
    }

    console.info('[SettingsManager] Did not find new-style vehicle settings. Migrating old-style settings to the new style.')

    console.info('[SettingsManager] Retrieving old-style vehicle settings.')
    // eslint-disable-next-line vue/max-len, prettier/prettier, max-len, @typescript-eslint/explicit-function-return-type
    const getOldStyleVehicleSettingsFn = () => this.vehicle.getKeyData(vehicleAddress, vehicleOldStyleSettingsKey)
    const oldStyleVehicleSettings = await this.tryOnVehicle(getOldStyleVehicleSettingsFn)

    if (!oldStyleVehicleSettings || Object.keys(oldStyleVehicleSettings).length === 0) {
      console.warn('[SettingsManager] No old-style vehicle settings found. Skipping migration.')
      return
    }

    console.info('[SettingsManager] Migrating old-style settings to the new style.')
    const newStyleMigratedSettings: VehicleSettings = {}
    for (const [user, oldStyleUserSettings] of Object.entries(oldStyleVehicleSettings)) {
      const newStyleVehicleUserSettings = this.getMigratedOldStyleSettingsPackage(oldStyleUserSettings as OldCockpitSettingsPackage)
      newStyleMigratedSettings[user] = newStyleVehicleUserSettings
    }

    // eslint-disable-next-line vue/max-len, prettier/prettier, max-len, @typescript-eslint/explicit-function-return-type
    const setNewStyleSettingsFn = () => this.vehicle.setKeyData(vehicleAddress, vehicleNewStyleSettingsKey, newStyleMigratedSettings)
    await this.tryOnVehicle(setNewStyleSettingsFn)
    console.info('[SettingsManager] Successfully migrated old-style vehicle settings to new style.')
  }

  /**
   * Imports migrated vehicle settings to local storage if needed
   * @param {string} vehicleAddress - The address of the vehicle to import settings for
   */
  private importMigratedVehicleSettingsToLocalStorageIfNeeded = async (vehicleAddress: string): Promise<void> => {
    console.info('[SettingsManager] Importing migrated vehicle settings to local storage if needed.')

    // If we already have new-style settings locally, we don't need to import them
    if (this.storage.getItem(localSyncedSettingsKey)) {
      console.info('[SettingsManager] New-style settings already exist locally. Skipping import.')
      return
    }

    // Getting new-style vehicle settings
    console.info('[SettingsManager] Retrieving new-style vehicle settings from vehicle.')
    // eslint-disable-next-line @typescript-eslint/explicit-function-return-type
    const getNewStyleVehicleSettingsFn = () => this.vehicle.getKeyData(vehicleAddress, vehicleNewStyleSettingsKey)
    const newStyleVehicleSettings = await this.tryOnVehicle(getNewStyleVehicleSettingsFn)

    if (!newStyleVehicleSettings || Object.keys(newStyleVehicleSettings).length <= 0) {
      console.info('[SettingsManager] No new-style vehicle settings found. Aborting import.')
      return
    }

    console.info('[SettingsManager] Importing migrated vehicle settings to local storage.')
    Object.entries(newStyleVehicleSettings).forEach(([user, vehicleSettings]) => {
      this.setLocalSettingsForUserAndVehicle(user, this.currentVehicleId, vehicleSettings as SettingsPackage)
    })

    console.info('[SettingsManager] Successfully imported migrated vehicle settings to local storage.')
  }

  /**
   * Syncs local settings with vehicle settings, keeping the most recent based on epoch time
   * @param {string} vehicleAddress - The address of the vehicle to sync with
   * @param {string} vehicleId - The ID of the vehicle to sync with
   * @returns {Promise<LocalSyncedSettings>} A promise that resolves when sync is complete
   */
  private getBestSettingsBetweenLocalAndVehicle = async (
    vehicleAddress: string,
    vehicleId: string
  ): Promise<LocalSyncedSettings> => {
    // Get settings from vehicle
    const vehicleSettings = await this.getValidSettingsFromVehicle(vehicleAddress)
    const localSettings = this.getLocalSettings()
    const usersOnVehicle = Object.keys(vehicleSettings)
    const usersOnLocal = Object.keys(localSettings)

    if (usersOnVehicle.length > 0) {
      console.debug(`[SettingsManager] Users on vehicle: ${usersOnVehicle.join(', ')}.`)
    } else {
      console.debug('[SettingsManager] No users on vehicle.')
    }

    if (usersOnLocal.length > 0) {
      console.debug(`[SettingsManager] Users on local: ${usersOnLocal.join(', ')}.`)
    } else {
      console.debug('[SettingsManager] No users on local.')
    }

    // Create a Set to ensure uniqueness, then convert back to array
    const usersToSync = [...new Set([...usersOnVehicle, ...usersOnLocal])]
    console.debug(`[SettingsManager] Users to sync: ${usersToSync.join(', ')}.`)

    const mergedSettings: LocalSyncedSettings = {}
    this.pendingSharedListAgreements = {}

    for (const user of usersToSync) {
      console.debug(`[SettingsManager] Syncing user '${user}' and vehicle '${vehicleId}'.`)
      const vehicleUserSettings: SettingsPackage = vehicleSettings[user] ?? {}
      const localUserSettings: UserSettings = localSettings[user] ?? {}
      const localUserVehicleSettings: SettingsPackage = localUserSettings[vehicleId] ?? {}

      mergedSettings[user] = {}
      mergedSettings[user][vehicleId] = {}

      Object.keys({ ...localUserVehicleSettings, ...vehicleUserSettings }).forEach((key) => {
        console.debug('[SettingsManager]', `Comparing key '${key}'.`)

        const vehicleSetting = vehicleUserSettings[key]
        const localSetting = localUserVehicleSettings[key]

        // A stored setting can carry no value at all, and preferring one by epoch would serve it back to every
        // topside, so it counts as absent and gets dropped from the merged package instead.
        const hasLocalSetting = localSetting?.value !== undefined
        if (hasLocalSetting) {
          console.debug(`[SettingsManager] Has local setting with epoch ${localSetting.epochLastChangedLocally}.`)
          console.debug('[SettingsManager] Local setting value:')
          console.debug(JSON.stringify(localSetting.value, null, 2))
        } else {
          console.debug(`[SettingsManager] No local setting.`)
        }

        const hasVehicleSetting = vehicleSetting?.value !== undefined
        if (hasVehicleSetting) {
          console.debug(`[SettingsManager] Has vehicle setting with epoch ${vehicleSetting.epochLastChangedLocally}.`)
          console.debug('[SettingsManager] Vehicle setting value:')
          console.debug(JSON.stringify(vehicleSetting.value, null, 2))
        } else {
          console.debug(`[SettingsManager] No vehicle setting.`)
        }

        switch (true) {
          case hasLocalSetting && hasVehicleSetting && isEqual(localSetting.value, vehicleSetting.value):
            console.debug(`[SettingsManager] Setting key '${key}' to the common version (both local and vehicle versions are defined and equal).`)
            mergedSettings[user][vehicleId][key] = localSetting
            break
          case !hasLocalSetting && !hasVehicleSetting:
            console.debug(`[SettingsManager] Skipping key '${key}' (both local and vehicle versions are undefined).`)
            break
          case hasLocalSetting && !hasVehicleSetting:
            console.debug(`[SettingsManager] Setting key '${key}' to local version (local version is defined and vehicle version is undefined).`)
            mergedSettings[user][vehicleId][key] = localSetting
            break
          case !hasLocalSetting && hasVehicleSetting:
            console.debug(`[SettingsManager] Setting key '${key}' to vehicle version (vehicle version is defined and local version is undefined).`)
            mergedSettings[user][vehicleId][key] = vehicleSetting
            break
          case localSetting.epochLastChangedLocally > vehicleSetting.epochLastChangedLocally:
            console.debug(`[SettingsManager] Setting key '${key}' to local version (local version is newer than vehicle version).`)
            mergedSettings[user][vehicleId][key] = localSetting
            break
          case vehicleSetting.epochLastChangedLocally > localSetting.epochLastChangedLocally:
            console.debug(`[SettingsManager] Setting key '${key}' to vehicle version (vehicle version is newer than local version).`)
            mergedSettings[user][vehicleId][key] = vehicleSetting
            break
          case localSetting.epochLastChangedLocally === vehicleSetting.epochLastChangedLocally:
            console.debug(`[SettingsManager] Setting key '${key}' to vehicle version (both versions have the same epoch).`)
            mergedSettings[user][vehicleId][key] = vehicleSetting
            break
          default:
            console.debug(`[SettingsManager] Setting key '${key}' to vehicle version (default case).`)
            mergedSettings[user][vehicleId][key] = {
              epochLastChangedLocally: 0,
              value: vehicleSetting.value,
            }
            break
        }
      })

      // Only the current user's merge is stored locally, so only its agreement can be trusted.
      if (user === this.currentUsername && this.shareUserScopedSettings) {
        this.mergeSharedListsWithVehicle(mergedSettings[user][vehicleId], localUserVehicleSettings, vehicleUserSettings, user, vehicleId)
      }
    }

    return mergedSettings
  }

  /**
   * Merges the shared lists of a user with a vehicle's copies, keeping the result per vehicle when the merge fails
   * @param {SettingsPackage} merged - The merged package for the vehicle, updated in place
   * @param {SettingsPackage} local - This computer's package for the vehicle
   * @param {SettingsPackage} vehicle - The vehicle's package
   * @param {string} userId - The ID of the user
   * @param {string} vehicleId - The ID of the vehicle
   */
  private mergeSharedListsWithVehicle = (
    merged: SettingsPackage,
    local: SettingsPackage,
    vehicle: SettingsPackage,
    userId: string,
    vehicleId: string
  ): void => {
    try {
      const agreement = this.readStoredObject<SharedListAgreements>(localSharedListAgreementsKey)?.[userId]?.[vehicleId]
      const backedUp = this.readStoredObject<LocalSyncedSettings>(localSharedSettingsBackupKey)?.[userId]?.[vehicleId]
      const seeded = seedAgreementFromBackup(agreement ?? {}, backedUp, vehicle)
      const agreed = mergeUserScopedListsWithVehicle(merged, local, vehicle, seeded, Date.now())
      this.pendingSharedListAgreements = { [userId]: { [vehicleId]: agreed } }
    } catch (error) {
      console.error('[SettingsManager]', 'Could not merge the shared lists with the vehicle.', error)
    }
  }

  /**
   * Records a shared list the vehicle now holds, since this computer held it too when it was sent
   * @param {string} userId - The ID of the user
   * @param {string} vehicleId - The ID of the vehicle
   * @param {string} key - The key of the setting sent
   * @param {unknown} value - The value sent
   */
  private recordSentSharedList = (userId: string, vehicleId: string, key: string, value: unknown): void => {
    if (!this.shareUserScopedSettings || userScopedSettings[key] !== 'union') return
    const ids = sharedListEntryIds(value)
    if (ids !== undefined) this.recordSharedListAgreements({ [userId]: { [vehicleId]: { [key]: ids } } })
  }

  /**
   * Pushes settings to the vehicle update queue
   * @param {string} userId - The ID of the user
   * @param {string} vehicleId - The ID of the vehicle
   * @param {string} vehicleAddress - The address of the vehicle
   * @param {SettingsPackage} userVehicleSettings - The settings to push to the vehicle update queue
   */
  private pushSettingsToVehicleUpdateQueue = async (
    userId: string,
    vehicleId: string,
    vehicleAddress: string,
    userVehicleSettings: SettingsPackage
  ): Promise<void> => {
    // Push all key-value updates to the vehicle update queue
    Object.entries(userVehicleSettings).forEach(([key, setting]) => {
      this.pushKeyValueUpdateToVehicleUpdateQueue(
        vehicleId,
        userId,
        key,
        setting.value,
        setting.epochLastChangedLocally
      )
    })

    await this.sendKeyValueUpdatesToVehicle(userId, vehicleId, vehicleAddress)
  }

  /**
   * Checks if there is a backup of the old-style settings
   * @returns {boolean} True if there is a backup, false otherwise
   */
  private isThereAnOldStyleSettingsBackup = (): boolean => {
    const storedSettings = this.storage.getItem(localOldStyleSettingsKey)
    if (storedSettings === null) {
      return false
    }
    try {
      const deserializedSettings = deserialize(storedSettings)
      return Object.keys(deserializedSettings).length > 0
    } catch (error) {
      return false
    }
  }

  /**
   * Backs up the current old-style settings
   */
  private backupCurrentOldStyleSettings = (): void => {
    const oldStyleSettings: OldCockpitSettingsPackage = {}
    const keysToIgnore = [
      localSyncedSettingsKey,
      localOldStyleSettingsKey,
      localSharedSettingsBackupKey,
      localSharedListAgreementsKey,
      cockpitLastConnectedUserKey,
      cockpitLastConnectedVehicleKey,
    ]
    const keysToBackup = this.storage.getAllKeys().filter((k) => !keysToIgnore.includes(k))
    for (const key of keysToBackup) {
      const value = this.storage.getItem(key)
      if (value) {
        oldStyleSettings[key] = deserialize(value)
      }
    }
    this.storage.setItem(localOldStyleSettingsKey, JSON.stringify(oldStyleSettings))
  }

  /**
   * Returns the settings with epochLastChangedLocally set to 0
   * @param {SettingsPackage} settings - The settings to modify
   * @returns {SettingsPackage} The settings with epochLastChangedLocally set to 0
   */
  private getSettingsWithEpochZeroed = (settings: SettingsPackage): SettingsPackage => {
    const settingsWithEpochZeroed: SettingsPackage = {}
    Object.keys(settings).forEach((key) => {
      settingsWithEpochZeroed[key] = {
        epochLastChangedLocally: 0,
        value: settings[key].value,
      }
    })
    return settingsWithEpochZeroed
  }

  /**
   * Initialize local settings and set up the state based on the flowchart
   */
  private initLocalSettings = (): void => {
    // First of all, backup old-style settings (if not done yet)
    if (this.isThereAnOldStyleSettingsBackup()) {
      console.log('[SettingsManager]', 'Found a backup of cockpit old style settings. Skipping creation of a new one.')
    } else {
      console.warn('[SettingsManager]', 'Did not find a backup for cockpit old style settings. Creating one.')
      this.backupCurrentOldStyleSettings()
    }

    // Load last connected user from storage
    console.log('[SettingsManager]', 'Retrieving last connected user from storage.')
    const storedLastConnectedUser = this.retrieveLastConnectedUser()
    if (this.isNullValue(storedLastConnectedUser)) {
      console.log('[SettingsManager]', 'No last connected user found in storage. Setting to fallback user.')
      this.currentUsername = fallbackUsername
    } else {
      console.log('[SettingsManager]', `Last connected user found in storage: '${storedLastConnectedUser}'.`)
      this.currentUsername = storedLastConnectedUser as string
    }

    // Load last connected vehicle from storage
    console.log('[SettingsManager]', 'Retrieving last connected vehicle from storage.')
    const storedLastConnectedVehicle = this.retrieveLastConnectedVehicle()
    if (this.isNullValue(storedLastConnectedVehicle)) {
      console.log('[SettingsManager]', 'No last connected vehicle found in storage. Setting to fallback vehicle.')
      this.currentVehicleId = fallbackVehicleId
    } else {
      console.log('[SettingsManager]', `Last connected vehicle found in storage: '${storedLastConnectedVehicle}'.`)
      this.currentVehicleId = storedLastConnectedVehicle as string
    }

    let settingsToBeUsed: SettingsPackage = {}

    // Generate some new settings for current user/vehicle (if needed)
    if (this.hasSettingsForUserAndVehicle(this.currentUsername, this.currentVehicleId)) {
      // We are good to go
      console.info(`[SettingsManager] We have settings for user '${this.currentUsername}' and vehicle '${this.currentVehicleId}'. No need for migrations.`)
      settingsToBeUsed = this.getSettingsForUserAndVehicle(this.currentUsername, this.currentVehicleId)
    } else {
      // Migrate all old-style local settings to the new format
      console.warn(`[SettingsManager] No settings for user '${this.currentUsername}' and vehicle '${this.currentVehicleId}'. Trying to use fallback settings.`)

      let fallbackSettings: SettingsPackage = {}
      if (this.hasSettingsForUserAndVehicle(this.currentUsername, fallbackVehicleId)) {
        console.info(`[SettingsManager] We have settings for user '${this.currentUsername}' and vehicle '${fallbackVehicleId}'. Using it instead.`)
        fallbackSettings = this.getSettingsForUserAndVehicle(this.currentUsername, fallbackVehicleId)
      } else {
        console.warn(`[SettingsManager] No settings for user '${this.currentUsername}' and vehicle '${fallbackVehicleId}'. Trying next fallback settings.`)
        if (this.hasSettingsForUserAndVehicle(fallbackUsername, fallbackVehicleId)) {
          console.info(`[SettingsManager] We have settings for user '${fallbackUsername}' and vehicle '${fallbackVehicleId}'. Using it instead.`)
          fallbackSettings = this.getSettingsForUserAndVehicle(fallbackUsername, fallbackVehicleId)
        } else {
          console.warn(`[SettingsManager] No settings for user '${fallbackUsername}' and vehicle '${fallbackVehicleId}'. Migrating old-style settings.`)
          const oldStyleSettings: OldCockpitSettingsPackage = deserialize(this.storage.getItem(localOldStyleSettingsKey)!)
          fallbackSettings = this.getMigratedOldStyleSettingsPackage(oldStyleSettings)
          console.info(`[SettingsManager] Successfully migrated old-style settings to new style.`)
        }
      }

      // As it's a fallback, we need to consider it a just-created settings package
      settingsToBeUsed = this.getSettingsWithEpochZeroed(fallbackSettings)
    }

    this.setLocalSettingsForUserAndVehicle(this.currentUsername, this.currentVehicleId, settingsToBeUsed)
    this.notifyAllListenersAboutSettingsChange()
  }

  /**
   * Handles a vehicle getting online
   * @param {string} vehicleAddress - The address of the vehicle
   */
  public handleVehicleGettingOnline = async (vehicleAddress: string): Promise<void> => {
    console.log('[SettingsManager]', 'Handling vehicle getting online!')

    const session = ++this.onlineSession
    // A pass started on an earlier link may still be running, and two passes must never interleave.
    await this.pipelinePass

    let retryDelay = firstPipelineRetryDelay
    for (let pass = 0; session === this.onlineSession; pass++) {
      this.pipelinePassSession = session
      const run = this.runVehicleGettingOnlinePipeline(vehicleAddress)
      this.pipelinePass = run.catch(() => undefined)
      let succeeded = false
      try {
        await run
        succeeded = true
      } catch (error) {
        console.error('[SettingsManager]', 'Failed to fully handle vehicle getting online.', error)
      }
      // A BlueOS that answers but whose storage is still starting gets a real sync before listeners are told.
      const blueOsAnswers = !succeeded && pass === 0 && (await getStatus(vehicleAddress).catch(() => false))
      if (session !== this.onlineSession) return

      if (succeeded || (pass === 0 && !blueOsAnswers)) {
        // Dispatch even on failure so listeners can proceed without a successful BlueOS round-trip.
        dispatchEvent(
          new CustomEvent('vehicle-sync-complete', {
            detail: {
              vehicleAddress,
              vehicleId: this.currentVehicleId,
              succeeded,
            },
          })
        )
      }
      if (succeeded) return

      // A BlueOS that answers late still gets synced, for as long as the link stays up.
      console.warn('[SettingsManager]', `Will try to sync with the vehicle again in ${retryDelay / 1000} s.`)
      await sleep(retryDelay)
      retryDelay = Math.min(retryDelay * 2, maxPipelineRetryDelay)
    }
  }

  /**
   * Handles a vehicle going offline, so nothing is synced to an address that stopped answering. Changes made
   * while offline stay in the local settings and in the vehicle queue, and go up when the vehicle is back.
   */
  public handleVehicleGettingOffline = (): void => {
    console.log('[SettingsManager]', 'Handling vehicle getting offline!')
    this.currentVehicleAddress = nullValue
    this.onlineSession++
  }

  private runVehicleGettingOnlinePipeline = async (vehicleAddress: string): Promise<void> => {
    // With the sync off, the vehicle id is still read so each vehicle keeps its own local settings, but no setting is
    // read from or written to the vehicle, and leaving the address unset keeps the later per-change pushes local too.
    const syncEnabled = isBlueOsSettingsSyncEnabled()
    if (syncEnabled) {
      // Before anything else, back up old-style vehicle settings in the vehicle, if needed
      await this.backupOldStyleVehicleSettingsIfNeeded(vehicleAddress)

      // Then migrate local old-style settings to the vehicle, if needed
      await this.migrateOldStyleVehicleSettingsIfNeeded(vehicleAddress)

      // Set the current vehicle address
      console.log(`[SettingsManager] Setting current vehicle address to: '${vehicleAddress}'.`)
      this.currentVehicleAddress = vehicleAddress
    } else {
      console.warn('[SettingsManager]', 'BlueOS settings sync is disabled. Keeping settings on this computer only.')
    }

    // Get ID of the connected vehicle
    const vehicleId = await this.getVehicleIdFromVehicleOrGenerateAndPushANewOne(vehicleAddress)
    console.log(`[SettingsManager] Got vehicle ID '${vehicleId}' from vehicle '${vehicleAddress}'.`)

    // Set the current vehicle ID
    console.log(`[SettingsManager] Setting current vehicle ID to: '${vehicleId}'.`)
    this.currentVehicleId = vehicleId

    // Import migrated vehicle settings to local storage if we don't have them yet
    // This should happen after we have the vehicle ID, because we need to know to which vehicle we are importing the settings to
    if (syncEnabled) await this.importMigratedVehicleSettingsToLocalStorageIfNeeded(vehicleAddress)

    let toBeUsedUser: string | undefined | undefined = undefined
    let toBeUsedVehicle: string | undefined | undefined = undefined

    const userVehicleCombinationsToTryInOrder = [
      { user: this.currentUsername, vehicle: this.currentVehicleId },
      { user: this.currentUsername, vehicle: this.retrieveLastConnectedVehicle() },
      { user: this.currentUsername, vehicle: fallbackVehicleId },
      { user: fallbackUsername, vehicle: this.retrieveLastConnectedVehicle() },
      { user: fallbackUsername, vehicle: fallbackVehicleId },
    ]

    for (const combination of userVehicleCombinationsToTryInOrder) {
      if (combination.user && combination.vehicle && this.hasSettingsForUserAndVehicle(combination.user, combination.vehicle)) {
        toBeUsedUser = combination.user
        toBeUsedVehicle = combination.vehicle
        break
      } else {
        console.warn(`[SettingsManager] No settings for user '${combination.user}' and vehicle '${combination.vehicle}'.`)
      }
    }

    let toBeUsedSettings: SettingsPackage = {}

    const didntFindUserAndVehicle = toBeUsedUser === undefined || toBeUsedVehicle === undefined
    const isCurrentUserAndVehicle = toBeUsedUser === this.currentUsername && toBeUsedVehicle === this.currentVehicleId
    if (didntFindUserAndVehicle) {
      console.warn(`[SettingsManager] No settings found for any user/vehicle combination. Migrating old-style settings.`)
      toBeUsedUser = fallbackUsername
      toBeUsedVehicle = fallbackVehicleId
      const oldStyleSettings: OldCockpitSettingsPackage = deserialize(this.storage.getItem(localOldStyleSettingsKey)!)
      toBeUsedSettings = this.getMigratedOldStyleSettingsPackage(oldStyleSettings)
      console.info(`[SettingsManager] Successfully migrated old-style settings to new style for user '${toBeUsedUser}' and vehicle '${toBeUsedVehicle}'.`)
    }
    else if (isCurrentUserAndVehicle) {
      console.info(`[SettingsManager] Found settings for current user '${toBeUsedUser}' and current vehicle '${toBeUsedVehicle}'.`)
      toBeUsedSettings = this.getSettingsForUserAndVehicle(toBeUsedUser!, toBeUsedVehicle!)
    } else {
      console.info(`[SettingsManager] Falling back to settings for user '${toBeUsedUser}' and vehicle '${toBeUsedVehicle}'.`)
      const fallbackSettings = this.getSettingsForUserAndVehicle(toBeUsedUser!, toBeUsedVehicle!)
      // As it's a fallback, we need to consider it a just-created settings package
      toBeUsedSettings = this.getSettingsWithEpochZeroed(fallbackSettings)
    }

    // Set the local settings for the user/vehicle combination that we found (or the migrated old-style settings)
    this.setLocalSettingsForUserAndVehicle(this.currentUsername, this.currentVehicleId, toBeUsedSettings)

    if (!syncEnabled) {
      this.saveLastConnectedVehicle(this.currentVehicleId)
      this.notifyAllListenersAboutSettingsChange()
      return
    }

    // Now that we have local settings for the current user and vehicle, we can get the best settings between local and vehicle
    console.log('[SettingsManager]', `Getting best settings between local and vehicle for user '${this.currentUsername}' and vehicle '${this.currentVehicleId}'.`)
    const bestSettingsWithVehicle = await this.getBestSettingsBetweenLocalAndVehicle(vehicleAddress, vehicleId)
    const bestSettingsForCurrentUserAndVehicle = bestSettingsWithVehicle[this.currentUsername][this.currentVehicleId]
    console.debug(`[SettingsManager] Best settings for current user and vehicle:`)
    console.debug(JSON.stringify(bestSettingsForCurrentUserAndVehicle, null, 2))

    // Set the local settings to the best settings between local and vehicle for the current user and vehicle
    this.setLocalSettingsForUserAndVehicle(this.currentUsername, this.currentVehicleId, bestSettingsForCurrentUserAndVehicle)
    this.commitSharedListAgreements()

    // Update last connected vehicle to the current one
    this.saveLastConnectedVehicle(this.currentVehicleId)

    // Apply side effect of setting local settings
    this.notifyAllListenersAboutSettingsChange()

    // Push the best settings to the vehicle
    await this.pushSettingsToVehicleUpdateQueue(
      this.currentUsername,
      this.currentVehicleId,
      this.currentVehicleAddress,
      bestSettingsForCurrentUserAndVehicle
    )

    console.info('[SettingsManager] Successfully synced settings with vehicle!')
  }

  /**
   * Handles a user changing
   * @param {string} username - The new username
   */
  public handleUserChanging = async (username: string): Promise<void> => {
    console.log('[SettingsManager]', `Will handle user change from '${this.currentUsername}' to '${username}'.`)

    // Set the current user
    if (possibleNullValues.includes(username)) {
      console.log(`[SettingsManager] Invalid username. Setting current user to the fallback user.`)
      this.currentUsername = fallbackUsername
    } else {
      console.log(`[SettingsManager] Setting current user to: '${username}'.`)
      this.currentUsername = username
    }

    let toBeUsedUser: string | undefined | undefined = undefined
    let toBeUsedVehicle: string | undefined | undefined = undefined

    const userVehicleCombinationsToTryInOrder = [
      { user: this.currentUsername, vehicle: this.currentVehicleId },
      { user: this.currentUsername, vehicle: this.retrieveLastConnectedVehicle() },
      { user: this.currentUsername, vehicle: fallbackVehicleId },
      { user: fallbackUsername, vehicle: this.currentVehicleId },
      { user: fallbackUsername, vehicle: this.retrieveLastConnectedVehicle() },
      { user: fallbackUsername, vehicle: fallbackVehicleId },
    ]

    for (const combination of userVehicleCombinationsToTryInOrder) {
      if (combination.user && combination.vehicle && this.hasSettingsForUserAndVehicle(combination.user, combination.vehicle)) {
        const isFallback = combination.user !== this.currentUsername && combination.vehicle !== this.currentVehicleId
        if (isFallback) {
          console.info(`[SettingsManager] Falling back to settings for user '${combination.user}' and vehicle '${combination.vehicle}'.`)
        } else {
          console.info(`[SettingsManager] Found settings for user '${combination.user}' and vehicle '${combination.vehicle}'.`)
        }
        toBeUsedUser = combination.user
        toBeUsedVehicle = combination.vehicle
        break
      } else {
        console.warn(`[SettingsManager] No settings for user '${combination.user}' and vehicle '${combination.vehicle}'.`)
      }
    }

    let toBeUsedSettings: SettingsPackage = {}

    if (toBeUsedUser && toBeUsedVehicle) {
      toBeUsedSettings = this.getSettingsForUserAndVehicle(toBeUsedUser, toBeUsedVehicle)
    } else {
      console.warn(`[SettingsManager] No settings found for any user/vehicle combination. Migrating old-style settings.`)
      const oldStyleSettings: OldCockpitSettingsPackage = deserialize(this.storage.getItem(localOldStyleSettingsKey)!)
      toBeUsedSettings = this.getMigratedOldStyleSettingsPackage(oldStyleSettings)
      console.info(`[SettingsManager] Successfully migrated old-style settings to new style for user '${toBeUsedUser}' and vehicle '${toBeUsedVehicle}'.`)
    }

    if (toBeUsedUser !== this.currentUsername || toBeUsedVehicle !== this.currentVehicleId) {
      console.warn(`[SettingsManager] User or vehicle are a fallback. Zeroing epochs.`)
      toBeUsedSettings = this.getSettingsWithEpochZeroed(toBeUsedSettings)
    }

    // Set the local settings for the user/vehicle combination that we found (or the migrated old-style settings)
    this.setLocalSettingsForUserAndVehicle(this.currentUsername, this.currentVehicleId, toBeUsedSettings)

    // Now that we have local settings for the current user and vehicle, we can get the best settings between local and vehicle
    console.log('[SettingsManager]', `Getting best settings between local and vehicle for user '${this.currentUsername}' and vehicle '${this.currentVehicleId}'.`)
    const bestSettingsWithVehicle = await this.getBestSettingsBetweenLocalAndVehicle(this.currentVehicleAddress, this.currentVehicleId)
    const bestSettingsForCurrentUserAndVehicle = bestSettingsWithVehicle[this.currentUsername][this.currentVehicleId]
    console.debug(`[SettingsManager] Best settings for current user and vehicle:`)
    console.debug(JSON.stringify(bestSettingsForCurrentUserAndVehicle, null, 2))

    // Set the local settings to the best settings between local and vehicle for the current user and vehicle
    this.setLocalSettingsForUserAndVehicle(this.currentUsername, this.currentVehicleId, bestSettingsForCurrentUserAndVehicle)
    this.commitSharedListAgreements()

    // Update last connected user to the current one
    this.saveLastConnectedUser(this.currentUsername)

    // Apply side effect of setting local settings
    this.notifyAllListenersAboutSettingsChange()

    // Push the best settings to the vehicle
    await this.pushSettingsToVehicleUpdateQueue(
      this.currentUsername,
      this.currentVehicleId,
      this.currentVehicleAddress,
      bestSettingsForCurrentUserAndVehicle
    )

    console.info('[SettingsManager] Successfully switched settings to those of the new user!')
  }

  /**
   * Handles a storage change
   */
  public handleStorageChanging = (): void => {
    console.log('[SettingsManager]', 'Handling storage change!')
    // Invalidate cache to force reload from localStorage
    this.cachedSettings = null
    const userVehicleSettings = this.getSettingsForUserAndVehicle(this.currentUsername, this.currentVehicleId)
    if (isEqual(this.lastLocalUserVehicleSettings, userVehicleSettings)) {
      console.log('[SettingsManager]', 'No changes in local settings. Skipping.')
      return
    }

    console.log('[SettingsManager]', 'Local settings changed externally!')
    this.notifyAllListenersAboutSettingsChange()

    if (this.hasVehicleAddress()) {
      this.pushSettingsToVehicleUpdateQueue(
        this.currentUsername,
        this.currentVehicleId,
        this.currentVehicleAddress,
        userVehicleSettings
      )
    }
  }
}

export const settingsManager = new SettingsManager()

/**
 * Event handler for when a vehicle comes online
 * @param event - The custom event containing vehicle address
 */
window.addEventListener('vehicle-online', async (event: VehicleOnlineEvent) => {
  console.log('[SettingsManager]', `Vehicle online event received. Will handle vehicle getting online with address '${event.detail.vehicleAddress}'.`)
  await settingsManager.handleVehicleGettingOnline(event.detail.vehicleAddress)
})

/**
 * Event handler for when a vehicle goes offline
 */
window.addEventListener('vehicle-offline', () => {
  console.log('[SettingsManager]', 'Vehicle offline event received. Will stop syncing settings to it.')
  settingsManager.handleVehicleGettingOffline()
})

/**
 * Event handler for when the user changes
 * @param event - The custom event containing username
 */
window.addEventListener('user-changed', (event: UserChangedEvent) => {
  console.log('[SettingsManager]', `User change event received. Will handle user change from '${settingsManager.currentUsername}' to '${event.detail.username}'.`)
  settingsManager.handleUserChanging(event.detail.username)
})

/**
 * Event handler for when the storage changes
 * @param event - The custom event containing new settings
 */
window.addEventListener('storage', () => {
  console.log('[SettingsManager]', 'Storage change event received. Will handle storage change.')
  settingsManager.handleStorageChanging()
})
