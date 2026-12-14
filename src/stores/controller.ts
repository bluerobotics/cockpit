import { useDocumentVisibility } from '@vueuse/core'
import { saveAs } from 'file-saver'
import { defineStore } from 'pinia'
import { t } from 'ttag'
import { type Ref, computed, onMounted, ref, toRaw, watch } from 'vue'

import { defaultJoystickCalibration } from '@/assets/defaults'
import { blankMapping } from '@/assets/joystick-profiles'
import { useInteractionDialog } from '@/composables/interactionDialog'
import { useBlueOsStorage } from '@/composables/settingsSyncer'
import { openActionErrorSnackbar, openSnackbar } from '@/composables/snackbar'
import { getDataLakeVariableData, listenDataLakeVariable, setDataLakeVariableData } from '@/libs/actions/data-lake'
import { checkForOtherManualControlSources } from '@/libs/blueos'
import {
  joystickCalibrationOptionsKey,
  joystickManager,
  JoystickModel,
  JoysticksMap,
  JoystickStateEvent,
} from '@/libs/joystick/manager'
import { allAvailableAxes, allAvailableButtons, performJoystickMappingMigrations } from '@/libs/joystick/protocols'
import {
  availableCockpitActions,
  CockpitActionsFunction,
  executeActionCallback,
  registerActionCallback,
  releaseActionCallback,
} from '@/libs/joystick/protocols/cockpit-actions'
import { updateDataLakeFromJoystick } from '@/libs/joystick/protocols/data-lake'
import { modifierKeyActions, otherAvailableActions } from '@/libs/joystick/protocols/other'
import { reversedMotionsVariableId } from '@/libs/joystick/protocols/predefined-resources'
import {
  type VehicleMotion,
  invertReversedAxes,
  nextMotionsToReverse,
  reversedMotionsFrom,
  reversedMotionsValue,
} from '@/libs/joystick/reverse-controls'
import { vehicleMotion } from '@/libs/joystick/stick-modes'
import { settingsManager } from '@/libs/settings-management'
import { isElectron, isEqual } from '@/libs/utils'
import { isMappingBlank } from '@/migration/default-profile-importer'
import { legacyProtocolMappingsKey, migrateLegacyJoystickMapping } from '@/migration/profile-migrations'
import {
  type GamepadToCockpitStdMapping,
  type JoystickProtocolActionsMapping,
  type JoystickState,
  type ProtocolAction,
  CockpitModifierKeyOption,
  Joystick,
  JoystickAxis,
  JoystickButton,
  JoystickCalibration,
  JoystickCalibrationOptions,
  JoystickProtocol,
} from '@/types/joystick'
import { availableGamepadToCockpitMaps } from '@/types/joystick-model-defs'

import { useMainVehicleStore } from './mainVehicle'

export type controllerUpdateCallback = (
  state: JoystickState,
  protocolActionsMapping: JoystickProtocolActionsMapping,
  activeButtonActions: ProtocolAction[],
  actionsJoystickConfirmRequired: Record<string, boolean>
) => void

const joystickFunctionsMappingKey = 'cockpit-joystick-functions-mapping-v1'
const cockpitStdMappingsKey = 'cockpit-standard-mappings-v2'
const maxSupportedInputIndexes = 63

export const useControllerStore = defineStore('controller', () => {
  const mainVehicleStore = useMainVehicleStore()
  // A plain `ref` would unwrap `Joystick` into a shape without its private members
  const joysticks = ref(new Map()) as Ref<Map<number, Joystick>>
  const updateCallbacks = ref<controllerUpdateCallback[]>([])
  const protocolMapping = useBlueOsStorage<JoystickProtocolActionsMapping>(
    joystickFunctionsMappingKey,
    migrateLegacyJoystickMapping() ?? blankMapping
  )
  const userCustomCockpitStdMappings = useBlueOsStorage<{ [key in JoystickModel]?: GamepadToCockpitStdMapping }>(
    cockpitStdMappingsKey,
    {}
  )
  const availableAxesActions = ref(allAvailableAxes())
  const availableButtonActions = ref(allAvailableButtons())
  const enableForwarding = ref(false)
  const preventJoystickForwarding = ref(false)
  const showOtherControlStationWarning = ref(false)
  // Persisted: a pilot who flies a reversed vehicle flies it reversed every session, and the snackbar at startup
  // below says so, so a forgotten toggle is announced rather than silent.
  const controlsReversed = useBlueOsStorage('cockpit-controls-reversed', false)
  // The pilot's choice of motions to reverse, mirrored from the data-lake variable so the joystick hot path reads a
  // plain value instead of the lake on every event. The variable is the source of truth: a widget or another action
  // writing it changes what gets reversed, and the listener below picks the new value up.
  const reversedMotions = ref<VehicleMotion[]>(reversedMotionsFrom(getDataLakeVariableData(reversedMotionsVariableId)))
  // The other-GCS conflict check runs at most once per session. Neither of the calls it awaits can reject, so there
  // is no failure path that would have to reset this back to 'pending'.
  let otherSourcesCheck: 'pending' | 'running' | 'done' = 'pending'
  let otherSourceWasDetected = false
  // Every other writer of enableForwarding is one of Cockpit's own lifecycle hooks, so the conflict check can only
  // tell a deliberate choice from an internal toggle if the gesture is stamped here, where the user actually makes it.
  let userChangedForwarding = false
  // Without a joystick, forwarding only drives the vehicle through other inputs (e.g. the keyboard), so only the user
  // turns it on, and the automatic re-enables only restore that choice.
  let userWantsForwarding = false
  // The latch holds the sticks off while a conflict is known and the user is not holding forwarding on by hand, so
  // both writers derive it here instead of setting it directly — getting either side wrong lets the next internal
  // off/on cycle revoke or restore control at a moment the user cannot connect to anything they did. Call it only
  // where enableForwarding carries the user's own answer, never after an internal toggle.
  const updateForwardingPrevention = (): void => {
    preventJoystickForwarding.value = otherSourceWasDetected && !enableForwarding.value
  }
  const setForwardingByUser = async (value: boolean): Promise<void> => {
    userWantsForwarding = value
    if (value && joysticks.value.size === 0) {
      releaseJoystickInputs()
      // With no joystick nothing has checked for another station yet, and Cockpit is about to start sending, so the
      // check decides here, as it would for a first joystick
      if (otherSourcesCheck === 'pending') {
        otherSourcesCheck = 'running'
        userChangedForwarding = false
        await runOtherSourcesCheck()
        return
      }
    }
    userChangedForwarding = true
    enableForwarding.value = value
    updateForwardingPrevention()
  }
  const holdLastInputWhenWindowHidden = useBlueOsStorage('cockpit-hold-last-joystick-input-when-window-hidden', false)
  const autoAssignVehicleButtonFunctions = useBlueOsStorage('cockpit-auto-assign-vehicle-button-functions', true)

  // Self-heal: if we booted with a blank mapping but legacy data is reachable now (e.g. from raw localStorage or
  // from a late settings-manager import), migrate it in place so the user doesn't have to lose their bindings.
  if (isMappingBlank(protocolMapping.value)) {
    const migrated = migrateLegacyJoystickMapping()
    if (migrated) protocolMapping.value = migrated
  }

  // Re-run migration when the vehicle sync pulls the legacy key into local storage, as long as we haven't already
  // received a real (non-blank) mapping from the user / vehicle.
  settingsManager.registerListener(legacyProtocolMappingsKey, () => {
    if (!isMappingBlank(protocolMapping.value)) return
    const migrated = migrateLegacyJoystickMapping(mainVehicleStore.vehicleType)
    if (migrated) protocolMapping.value = migrated
  })

  // Imports, vehicle syncs and vehicle switches assign this ref after boot, so migrate on every write
  watch(
    protocolMapping,
    (mapping) => {
      const [migrated] = performJoystickMappingMigrations([mapping])
      if (!isEqual(migrated, mapping)) protocolMapping.value = migrated
    },
    { immediate: true, deep: true }
  )

  const cockpitStdMappings = computed<typeof availableGamepadToCockpitMaps>(() => {
    const mappings = {} as typeof availableGamepadToCockpitMaps
    Object.entries(userCustomCockpitStdMappings.value).forEach(([key, value]) => {
      mappings[key as JoystickModel] = value
    })
    // Always use (and override with) mappings from our database if available
    Object.entries(availableGamepadToCockpitMaps).forEach(([key, value]) => {
      mappings[key as JoystickModel] = value
    })
    return mappings
  })

  const joystickCalibrationOptions = useBlueOsStorage<JoystickCalibrationOptions>(joystickCalibrationOptionsKey, {
    [JoystickModel.Unknown]: defaultJoystickCalibration,
  })

  const disabledJoysticks = useBlueOsStorage<string[]>('cockpit-disabled-joystick-models', [])

  const currentMainJoystick = ref<Joystick | undefined>(undefined)

  // Confirmation per joystick action required currently is only available for cockpit actions
  const actionsJoystickConfirmRequired = useBlueOsStorage(
    'cockpit-actions-joystick-confirm-required',
    {} as Record<string, boolean>
  )

  const initializeProtocolMapping = (mapping: JoystickProtocolActionsMapping): void => {
    // Initialize axesCorrespondencies for all axes up to maxSupportedInputIndexes
    for (let axis = 0; axis <= maxSupportedInputIndexes; axis++) {
      if (mapping.axesCorrespondencies[axis] === undefined) {
        mapping.axesCorrespondencies[axis] = {
          action: otherAvailableActions.no_function,
          min: -1.0,
          max: 1.0,
        }
      }
    }

    // Initialize buttonsCorrespondencies for all buttons up to maxSupportedInputIndexes
    const modifierKeys = Object.keys(mapping.buttonsCorrespondencies)
    for (const modKey of modifierKeys) {
      const buttonsCorrespondency = mapping.buttonsCorrespondencies[modKey as CockpitModifierKeyOption]
      for (let button = 0; button <= maxSupportedInputIndexes; button++) {
        if (buttonsCorrespondency[button] === undefined) {
          buttonsCorrespondency[button] = {
            action: otherAvailableActions.no_function,
          }
        }
      }
    }
  }

  onMounted(() => {
    initializeProtocolMapping(protocolMapping.value)

    // The data-lake variable is the source of truth for which motions get reversed, so anything that writes it (a
    // widget, a text field, another action) changes what the sticks do without this store having to know about it.
    listenDataLakeVariable(reversedMotionsVariableId, (value) => {
      reversedMotions.value = reversedMotionsFrom(value)
    })
    // Read once more: creating the variable does not notify value listeners, so a store mounted before the resources
    // were set up would otherwise keep the defaults and ignore the value the pilot saved.
    reversedMotions.value = reversedMotionsFrom(getDataLakeVariableData(reversedMotionsVariableId))

    registerActionCallback(availableCockpitActions.toggle_reverse_controls, () => {
      controlsReversed.value = !controlsReversed.value
      openSnackbar({
        message: controlsReversed.value ? t`Controls reversed.` : t`Controls back to normal.`,
        variant: 'info',
        duration: 3000,
      })
      logUserAction(`Toggled reversed joystick controls ${controlsReversed.value ? 'on' : 'off'}`)
    })

    // A single button cannot pick one motion out of four, so this walks through the useful combinations instead of
    // asking for a UI. The variable stays writable for anything that wants to set an exact list.
    registerActionCallback(availableCockpitActions.cycle_reversed_motions, () => {
      const next = nextMotionsToReverse(reversedMotions.value)
      setDataLakeVariableData(reversedMotionsVariableId, reversedMotionsValue(next))
      reversedMotions.value = next
      openSnackbar({
        message:
          next.length === 0 ? t`Reversed controls flip nothing.` : t`Reversed controls now flip: ${next.join(', ')}.`,
        variant: 'info',
        duration: 3000,
      })
      logUserAction(`Reversed joystick motions set to ${next.join(', ') || 'none'}`)
    })

    // The toggle is persisted, so a session can start with the controls already reversed: say so instead of letting
    // the pilot find out on the first stick movement.
    if (controlsReversed.value) {
      openSnackbar({
        message: t`Controls are reversed (they stay reversed between sessions). Set which motions flip in the "Reversed motions" data-lake variable.`,
        variant: 'warning',
        duration: 5000,
      })
    }
  })

  watch(
    () => protocolMapping.value,
    (newMapping) => {
      initializeProtocolMapping(newMapping)
    },
    { immediate: true, deep: true }
  )

  const registerControllerUpdateCallback = (callback: controllerUpdateCallback): void => {
    updateCallbacks.value.push(callback)
  }

  joystickManager.onJoystickConnectionUpdate((event) => processJoystickConnectionEvent(event))
  joystickManager.onJoystickStateUpdate((event) => processJoystickStateEvent(event))

  const runOtherSourcesCheck = async (): Promise<void> => {
    // Check if other GCS is sending MANUAL_CONTROL messages
    const vehicleAddress = await mainVehicleStore.getVehicleAddress()
    const otherSourceDetected = await checkForOtherManualControlSources(vehicleAddress)
    otherSourcesCheck = 'done'

    // The wait above is unbounded, so the user may have moved the forwarding switch by hand in the meantime. That's
    // a deliberate action, and a check that only now came back should not undo it — but the warning is still worth
    // showing, and a detected conflict blocks the automatic re-enables the user did not ask for.
    if (otherSourceDetected) {
      otherSourceWasDetected = true
      if (!userChangedForwarding) enableForwarding.value = false
      updateForwardingPrevention()

      openSnackbar({
        message: t`Another ground control station is sending joystick commands to this vehicle.`,
        variant: 'warning',
        persistent: true,
        action: { label: t`Details`, handler: () => (showOtherControlStationWarning.value = true) },
      })
    } else if (!userChangedForwarding) {
      console.info('No other sources of joystick commands detected. Enabling joystick forwarding.')
      enableJoystickForwardingIfSafe()
    }
  }

  const processJoystickConnectionEvent = async (event: JoysticksMap): Promise<void> => {
    const newMap = new Map(Array.from(event).map(([index, gamepad]) => [index, new Joystick(gamepad)]))
    let shouldCheckOtherSources = false

    // Add new joysticks
    for (const [index, joystick] of newMap) {
      if (joysticks.value.has(index)) continue
      joystick.model = joystickManager.getModel(joystick.gamepad.id)
      const { product_id, vendor_id } = joystickManager.getVidPid(joystick.gamepad.id)
      joysticks.value.set(index, joystick)
      console.info(`Joystick ${index} connected. Model: ${joystick.model} // VID: ${vendor_id} // PID: ${product_id}`)

      // The conflict check is only meaningful for the first joystick that takes control. Re-running it on every
      // (re)connection made the warning dialog pop up repeatedly and kept disabling forwarding, stealing control
      // from the joystick already in use (issue #2798). Once it has run, a reconnection only restores forwarding,
      // which the helper refuses if the check did find another source.
      if (otherSourcesCheck === 'done') {
        enableJoystickForwardingIfSafe()
        continue
      }
      // While it is still waiting on the vehicle we know nothing yet, so a second joystick just waits it out.
      if (otherSourcesCheck === 'running') continue
      otherSourcesCheck = 'running'
      userChangedForwarding = false
      shouldCheckOtherSources = true
    }

    // Remove joysticks that doesn't not exist anymore
    for (const key of joysticks.value.keys()) {
      if (event.has(key)) continue
      const model = joysticks.value.get(key)?.model
      joysticks.value.delete(key)
      heldButtonsActions.delete(key)
      console.info(`Joystick ${key} (${model ?? 'Unknown model'}) disconnected.`)
      if (joysticks.value.size === 0) {
        console.warn('Disabling joystick forwarding.')
        userWantsForwarding = false
        enableForwarding.value = false
      }
    }

    // If there's at least one joystick connected, set it as the current main joystick
    if (joysticks.value.size >= 1) {
      currentMainJoystick.value = Array.from(joysticks.value.values())[0]

      // If there's no calibration options for the current main joystick, use the default calibration
      if (joystickCalibrationOptions.value[currentMainJoystick.value.model] === undefined) {
        console.info('No calibration options found for joystick model. Using default calibration.')
        const newCalibration = {
          deadband: { enabled: false, thresholds: { axes: [], buttons: [] } },
          exponential: { enabled: false, factors: { axes: [], buttons: [] } },
        } as JoystickCalibration
        currentMainJoystick.value.gamepad.axes.forEach((_, index) => {
          newCalibration.deadband.thresholds.axes[index] = defaultJoystickCalibration.deadband.thresholds.axes[index]
          newCalibration.exponential.factors.axes[index] = defaultJoystickCalibration.exponential.factors.axes[index]
        })
        currentMainJoystick.value.gamepad.buttons.forEach((_, index) => {
          newCalibration.deadband.thresholds.buttons[index] =
            defaultJoystickCalibration.deadband.thresholds.buttons[index]
          newCalibration.exponential.factors.buttons[index] =
            defaultJoystickCalibration.exponential.factors.buttons[index]
        })
        joystickCalibrationOptions.value[currentMainJoystick.value.model] = newCalibration
      }
    }

    if (shouldCheckOtherSources) await runOtherSourcesCheck()
  }

  // Disable joystick forwarding if the window/tab is not visible (except on Electron)
  const windowVisibility = useDocumentVisibility()
  watch(windowVisibility, (value) => {
    // Disable this failcheck if the user explicitly wants to hold the last input when the window is hidden
    // This can be considered unsafe, as the user might not be aware of the joystick input being forwarded to the vehicle
    if (holdLastInputWhenWindowHidden.value) return
    if (isElectron()) return

    if (value === 'hidden') {
      console.warn('Window/tab hidden. Disabling joystick forwarding.')
      enableForwarding.value = false
    } else {
      console.info('Window/tab visible. Enabling joystick forwarding.')
      enableJoystickForwardingIfSafe()
    }
  })

  const { showDialog } = useInteractionDialog()

  const processJoystickStateEvent = (event: JoystickStateEvent): void => {
    const joystick = joysticks.value.get(event.index)
    if (joystick === undefined) return
    joystick.gamepad = event.gamepad
    joystick.rawCalibratedState = event.calibratedState

    const joystickModel = joystick.model || JoystickModel.Unknown
    joystick.gamepadToCockpitMap = cockpitStdMappings.value[joystickModel]
    const currentState = {
      axes: [...event.calibratedState.axes],
      buttons: [...event.calibratedState.buttons],
    }

    // Reverse only the copy handed to the callbacks: the stored joystick state, the stick diagram and the motion
    // preview keep following the physical sticks.
    if (controlsReversed.value) {
      const motions = currentState.axes.map((_, index) =>
        vehicleMotion(protocolMapping.value.axesCorrespondencies[index]?.action, mainVehicleStore.vehicleType)
      )
      currentState.axes = invertReversedAxes(currentState.axes, motions, reversedMotions.value)
    }

    // If joystick forwarding is disabled, disable the callback processing
    if (!enableForwarding.value) return

    // A throw here would unwind the joystick manager's polling loop and stop it for good, so catch it like the callbacks
    let modifierKeyId: CockpitModifierKeyOption
    try {
      modifierKeyId = activeModifierKeyId(currentState, protocolMapping.value)
      logButtonPressesAndReleases(event.index, currentState, protocolMapping.value, modifierKeyId)
    } catch (error) {
      console.error('Error while processing joystick state event:', error)
      return
    }

    runUpdateCallbacks(currentState, modifierKeyId)
  }

  const runUpdateCallbacks = (state: JoystickState, modifierKeyId: CockpitModifierKeyOption): void => {
    for (const callback of updateCallbacks.value) {
      try {
        callback(
          state,
          protocolMapping.value,
          activeButtonActions(state, protocolMapping.value, modifierKeyId),
          actionsJoystickConfirmRequired.value
        )
      } catch (error) {
        console.error('Error while processing joystick state event:', error)
      }
    }
  }

  // A centred stick with nothing pressed, so forwarding without a joystick starts from the vehicle's neutral rather
  // than the boot-time zeros (full descent on a Sub) or whatever a joystick held when it was unplugged
  const releaseJoystickInputs = (): void => {
    const { axesCorrespondencies, buttonsCorrespondencies } = protocolMapping.value
    const axesCount = Math.max(-1, ...Object.keys(axesCorrespondencies).map(Number)) + 1
    const buttonsCount = Math.max(-1, ...Object.keys(buttonsCorrespondencies.regular).map(Number)) + 1
    const releasedState = { axes: Array(axesCount).fill(0), buttons: Array(buttonsCount).fill(0) }
    runUpdateCallbacks(releasedState, CockpitModifierKeyOption.regular)
  }

  const modifierKeyActionsJson = Object.values(modifierKeyActions).map((a) => JSON.stringify(a))
  const isModifierKeyAction = (action: ProtocolAction): boolean =>
    modifierKeyActionsJson.includes(JSON.stringify(action))

  const activeModifierKeyId = (
    joystickState: JoystickState,
    mapping: JoystickProtocolActionsMapping
  ): CockpitModifierKeyOption => {
    let modifierKeyId = modifierKeyActions.regular.id

    Object.entries(mapping.buttonsCorrespondencies.regular).forEach(([key, value]) => {
      const buttonActive = (joystickState.buttons[Number(key)] ?? 0) > 0.5
      const isModifier = isModifierKeyAction(value.action)
      if (buttonActive && isModifier) {
        modifierKeyId = value.action.id
      }
    })

    return modifierKeyId as CockpitModifierKeyOption
  }

  // Action each held button is forwarding, per joystick, so a modifier change mid-hold logs the switch and the release
  // names what was really being sent
  const heldButtonsActions = new Map<number, Map<number, ProtocolAction>>()
  watch(enableForwarding, (enabled) => {
    if (!enabled) heldButtonsActions.clear()
  })

  const logButtonPressesAndReleases = (
    joystickIndex: number,
    joystickState: JoystickState,
    mapping: JoystickProtocolActionsMapping,
    modifierKeyId: CockpitModifierKeyOption
  ): void => {
    const heldActions = heldButtonsActions.get(joystickIndex) ?? new Map<number, ProtocolAction>()
    heldButtonsActions.set(joystickIndex, heldActions)

    joystickState.buttons.forEach((value, idx) => {
      const heldAction = heldActions.get(idx)
      let action: ProtocolAction | undefined
      if ((value ?? 0) > 0.5) {
        const regularAction = mapping.buttonsCorrespondencies.regular[idx]?.action
        action =
          regularAction && isModifierKeyAction(regularAction)
            ? regularAction
            : mapping.buttonsCorrespondencies[modifierKeyId][idx]?.action
        if (action?.id === otherAvailableActions.no_function.id) action = undefined
      }
      if (action?.id === heldAction?.id && action?.protocol === heldAction?.protocol) return
      if (heldAction !== undefined) {
        heldActions.delete(idx)
        logUserAction(`Released joystick button B${idx} (${heldAction.name}, ${heldAction.protocol})`)
      }
      if (action === undefined) return
      heldActions.set(idx, action)
      logUserAction(`Pressed joystick button B${idx} (${action.name}, ${action.protocol})`)
    })
  }

  const activeButtonActions = (
    joystickState: JoystickState,
    mapping: JoystickProtocolActionsMapping,
    modifierKeyId: CockpitModifierKeyOption
  ): ProtocolAction[] => {
    const modKeyAction = modifierKeyActions[modifierKeyId as CockpitModifierKeyOption]

    const activeActions = joystickState.buttons
      .map((btnState, idx) => ({ id: idx, value: btnState }))
      .filter((btn) => (btn.value ?? 0) > 0.5)
      .map((btn) => {
        const btnMapping = mapping.buttonsCorrespondencies[modifierKeyId as CockpitModifierKeyOption][btn.id]
        if (btnMapping && btnMapping.action) {
          return btnMapping.action
        } else {
          // Return a default action or handle accordingly
          return otherAvailableActions.no_function
        }
      })

    return activeActions.concat(modKeyAction)
  }

  let lastValidProtocolMapping = structuredClone(toRaw(protocolMapping.value))
  watch(
    protocolMapping,
    () => {
      // Check if there's any duplicated axis actions. If so, unmap (set to no_function) the axes that use to have the same action
      const oldMapping = structuredClone(toRaw(lastValidProtocolMapping))
      const newMapping = protocolMapping.value
      const mappedAxisActions = Object.values(newMapping.axesCorrespondencies).map((v) => v.action.id)
      const duplicateAxisActions = mappedAxisActions
        .filter((item, index) => mappedAxisActions.indexOf(item) !== index)
        .filter((v) => v !== otherAvailableActions.no_function.id)
      if (!duplicateAxisActions.isEmpty()) {
        Object.entries(newMapping.axesCorrespondencies).forEach(([axis, mapping]) => {
          const isDuplicated = duplicateAxisActions.includes(mapping.action.id)
          const oldMappingId = oldMapping.axesCorrespondencies[axis as unknown as JoystickAxis]?.action?.id
          const wasMapped = oldMappingId === mapping.action.id
          if (isDuplicated && wasMapped) {
            const warningText = t`Unmapping '${mapping.action.name}' from input ${axis} layout. Cannot use same action on multiple axes.`
            showDialog({ message: warningText, variant: 'warning' })
            newMapping.axesCorrespondencies[axis as unknown as JoystickAxis].action = otherAvailableActions.no_function
          }
        })
      }
      lastValidProtocolMapping = structuredClone(toRaw(protocolMapping.value))
    },
    { deep: true }
  )

  setInterval(() => {
    // eslint-disable-next-line jsdoc/require-jsdoc
    const btnsToUnmap: { modKey: CockpitModifierKeyOption; button: JoystickButton }[] = []
    Object.entries(protocolMapping.value.buttonsCorrespondencies.regular).forEach((v) => {
      if (v[1].action.protocol == JoystickProtocol.CockpitModifierKey) {
        btnsToUnmap.push({ modKey: v[1].action.id as CockpitModifierKeyOption, button: Number(v[0]) as JoystickButton })
      }
    })

    Object.entries(protocolMapping.value.buttonsCorrespondencies).forEach(([modKey, mapping]) => {
      Object.entries(mapping).forEach(([btn, action]) => {
        const modKeyAction = modifierKeyActions[modKey as CockpitModifierKeyOption]
        if (JSON.stringify(action.action) !== JSON.stringify(modKeyAction)) return
        showDialog({ message: t`Cannot map modifier key to it's own layout.`, variant: 'warning' })
        protocolMapping.value.buttonsCorrespondencies[modKey as CockpitModifierKeyOption][
          Number(btn) as JoystickButton
        ].action = otherAvailableActions.no_function
      })
    })

    btnsToUnmap.forEach((v) => {
      const actionToUnmap = protocolMapping.value.buttonsCorrespondencies[v.modKey][v.button].action
      if (JSON.stringify(actionToUnmap) === JSON.stringify(otherAvailableActions.no_function)) return
      showDialog({
        message: t`Unmapping '${actionToUnmap.name} from ${v.modKey} layout. Cannot use same button as the modifier.`,
        variant: 'warning',
      })
      protocolMapping.value.buttonsCorrespondencies[v.modKey][v.button].action = otherAvailableActions.no_function
    })
  }, 500)

  const exportJoystickMapping = (joystick: Joystick): void => {
    const blob = new Blob([JSON.stringify(joystick.gamepadToCockpitMap)], { type: 'text/plain;charset=utf-8' })
    saveAs(blob, `cockpit-std-profile-joystick-${joystick.model}.json`)
  }

  const importJoystickMapping = async (joystick: Joystick, e: Event): Promise<void> => {
    const reader = new FileReader()
    reader.onload = (event: Event) => {
      // @ts-ignore: We know the event type and need refactor of the event typing
      const contents = event.target.result
      const maybeProfile = JSON.parse(contents)
      if (!maybeProfile['name'] || !maybeProfile['axes'] || !maybeProfile['buttons']) {
        showDialog({ variant: 'error', message: t`Invalid joystick mapping file.`, timer: 3000 })
        return
      }
      cockpitStdMappings.value[joystick.model] = maybeProfile
    }
    // @ts-ignore: We know the event type and need refactor of the event typing
    reader.readAsText(e.target.files[0])
  }

  const exportFunctionsMapping = (protocolActionsMapping: JoystickProtocolActionsMapping): void => {
    const blob = new Blob([JSON.stringify(protocolActionsMapping)], { type: 'text/plain;charset=utf-8' })
    saveAs(blob, `cockpit-joystick-functions-mapping-${protocolActionsMapping.name}.json`)
  }

  const importFunctionsMapping = async (e: Event): Promise<void> => {
    const reader = new FileReader()
    reader.onload = (event: Event) => {
      // @ts-ignore: We know the event type and need refactor of the event typing
      const contents = event.target.result
      const maybeFunctionsMapping = JSON.parse(contents)
      if (
        !maybeFunctionsMapping['name'] ||
        !maybeFunctionsMapping['axesCorrespondencies'] ||
        !maybeFunctionsMapping['buttonsCorrespondencies']
      ) {
        showDialog({ message: t`Invalid functions mapping file.`, variant: 'error', timer: 3000 })
        return
      }
      protocolMapping.value = maybeFunctionsMapping
      showDialog({ message: t`Functions mapping imported successfully.`, variant: 'success', timer: 2000 })
    }
    // @ts-ignore: We know the event type and need refactor of the event typing
    reader.readAsText(e.target.files[0])
  }

  const actionsToCallFromJoystick = ref<CockpitActionsFunction[]>([])
  const addActionToCallFromJoystick = (actionId: CockpitActionsFunction): void => {
    if (!actionsToCallFromJoystick.value.includes(actionId)) {
      actionsToCallFromJoystick.value.push(actionId)
    }
  }

  const enableJoystickForwardingIfSafe = (): void => {
    if (preventJoystickForwarding.value) {
      console.warn('Joystick forwarding is being prevented explicitly. Not enabling.')
      return
    }
    if (joysticks.value.size === 0 && !userWantsForwarding) return
    enableForwarding.value = true
  }

  // Track previous button states to detect rising edges (button press transitions)
  // Format: Map<actionId, wasActive>
  const previousActionStates = ref<Map<string, boolean>>(new Map())

  registerControllerUpdateCallback(updateDataLakeFromJoystick)

  registerControllerUpdateCallback(async (joystickState, actionsMapping, activeActions, actionsConfirmRequired) => {
    if (!joystickState || !actionsMapping || !activeActions || !actionsConfirmRequired) {
      return
    }

    actionsToCallFromJoystick.value = []

    // Get list of active actions for this joystick state
    const currentActiveActions = activeActions.filter((action) => action.protocol === JoystickProtocol.CockpitAction)

    // Process each active cockpit action
    currentActiveActions.forEach((action) => {
      // Create a unique key for this action
      const actionStateKey = `action_${action.id}`

      // Check if this action was active in the previous state
      const wasActive = previousActionStates.value.get(actionStateKey) || false

      // Store current state for next time
      previousActionStates.value.set(actionStateKey, true)

      // Only trigger action on rising edge (button was just pressed)
      if (!wasActive) {
        try {
          addActionToCallFromJoystick(action.id as CockpitActionsFunction)
        } catch (error) {
          console.error(error)
        }
      }
    })

    // Reset inactive actions' states
    Array.from(previousActionStates.value.keys()).forEach((actionStateKey) => {
      const actionId = actionStateKey.replace('action_', '')
      const isCurrentlyActive = currentActiveActions.some((action) => action.id === actionId)

      if (!isCurrentlyActive) {
        if (previousActionStates.value.get(actionStateKey)) releaseActionCallback(actionId)
        previousActionStates.value.set(actionStateKey, false)
      }
    })

    if (enableForwarding.value) {
      actionsToCallFromJoystick.value.forEach((a) =>
        executeActionCallback(a as CockpitActionsFunction, openActionErrorSnackbar)
      )
    }
  })

  setInterval(() => {
    availableButtonActions.value = allAvailableButtons()
    availableAxesActions.value = allAvailableAxes()
  }, 1000)

  return {
    registerControllerUpdateCallback,
    enableForwarding,
    setForwardingByUser,
    showOtherControlStationWarning,
    enableJoystickForwardingIfSafe,
    holdLastInputWhenWindowHidden,
    autoAssignVehicleButtonFunctions,
    joysticks,
    protocolMapping,
    cockpitStdMappings,
    availableAxesActions,
    availableButtonActions,
    actionsJoystickConfirmRequired,
    exportJoystickMapping,
    importJoystickMapping,
    exportFunctionsMapping,
    importFunctionsMapping,
    joystickCalibrationOptions,
    currentMainJoystick,
    disabledJoysticks,
    checkForOtherManualControlSources,
    controlsReversed,
  }
})
