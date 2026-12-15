/* eslint-disable prettier/prettier */
/* eslint-disable vue/max-len */
/* eslint-disable max-len */
/* eslint-disable jsdoc/require-jsdoc */
import { t } from 'ttag'
import { capitalize } from 'vue'

import { useInteractionDialog } from '@/composables/interactionDialog'
import { getDataLakeVariableData, getDataLakeVariableInfo, setDataLakeVariableData, updateDataLakeVariableInfo } from '@/libs/actions/data-lake'
import { sendManualControl } from '@/libs/communication/mavlink'
import { mavlinkButtonInputId, mavlinkButtonsPerBitfield } from '@/libs/joystick/protocols/mavlink-buttons'
import { modifierKeyActions, otherAvailableActions } from '@/libs/joystick/protocols/other'
import { round } from '@/libs/utils'
import type { ArduPilot } from '@/libs/vehicle/ardupilot/ardupilot'
import { Type as VehicleType } from '@/libs/vehicle/vehicle'
import { type JoystickProtocolActionsMapping, type JoystickState, type ProtocolAction, CockpitModifierKeyOption, JoystickButton, JoystickProtocol } from '@/types/joystick'

/**
 * Possible axes in the MAVLink `MANUAL_CONTROL` message protocol
 */
export enum MAVLinkAxisFunction {
  X = 'axis_x',
  Y = 'axis_y',
  Z = 'axis_z',
  R = 'axis_r',
  S = 'axis_s',
  T = 'axis_t',
}

/**
 * Possible functions in the MAVLink `MANUAL_CONTROL` message protocol
 */
export enum MAVLinkButtonFunction {
  disabled = 'Disabled', // 0
  shift = 'Shift', // 1
  arm_toggle = 'Arm toggle', // 2
  arm = 'Arm', // 3
  disarm = 'Disarm', // 4
  mode_manual = 'Mode manual', // 5
  mode_stabilize = 'Mode stabilize', // 6
  mode_depth_hold = 'Mode depth hold', // 7
  mode_poshold = 'Mode poshold', // 8
  mode_auto = 'Mode auto', // 9
  mode_circle = 'Mode circle', // 10
  mode_guided = 'Mode guided', // 11
  mode_acro = 'Mode acro', // 12
  mode_surftrak = 'Mode surftrak', // 13
  mount_center = 'Mount center', // 21
  mount_tilt_up = 'Mount tilt up', // 22
  mount_tilt_down = 'Mount tilt down', // 23
  camera_trigger = 'Camera trigger', // 24
  camera_source_toggle = 'Camera source toggle', // 25
  mount_pan_right = 'Mount pan right', // 26
  mount_pan_left = 'Mount pan left', // 27
  lights1_cycle = 'Lights1 cycle', // 31
  lights1_brighter = 'Lights1 brighter', // 32
  lights1_dimmer = 'Lights1 dimmer', // 33
  lights2_cycle = 'Lights2 cycle', // 34
  lights2_brighter = 'Lights2 brighter', // 35
  lights2_dimmer = 'Lights2 dimmer', // 36
  gain_toggle = 'Gain toggle', // 41
  gain_inc = 'Gain inc', // 42
  gain_dec = 'Gain dec', // 43
  trim_roll_inc = 'Trim roll inc', // 44
  trim_roll_dec = 'Trim roll dec', // 45
  trim_pitch_inc = 'Trim pitch inc', // 46
  trim_pitch_dec = 'Trim pitch dec', // 47
  input_hold_set = 'Input hold set', // 48
  roll_pitch_toggle = 'Roll pitch toggle', // 49
  relay1_on = 'Relay 1 on', // 51
  relay1_off = 'Relay 1 off', // 52
  relay1_toggle = 'Relay 1 toggle', // 53
  relay2_on = 'Relay 2 on', // 54
  relay2_off = 'Relay 2 off', // 55
  relay2_toggle = 'Relay 2 toggle', // 56
  relay3_on = 'Relay 3 on', // 57
  relay3_off = 'Relay 3 off', // 58
  relay3_toggle = 'Relay 3 toggle', // 59
  actuator_1_inc = 'Actuator 1 inc', // 61
  actuator_1_dec = 'Actuator 1 dec', // 62
  actuator_1_min = 'Actuator 1 min', // 63
  actuator_1_max = 'Actuator 1 max', // 64
  actuator_1_center = 'Actuator 1 center', // 65
  actuator_2_inc = 'Actuator 2 inc', // 66
  actuator_2_dec = 'Actuator 2 dec', // 67
  actuator_2_min = 'Actuator 2 min', // 68
  actuator_2_max = 'Actuator 2 max', // 69
  actuator_2_center = 'Actuator 2 center', // 70
  actuator_3_inc = 'Actuator 3 inc', // 71
  actuator_3_dec = 'Actuator 3 dec', // 72
  actuator_3_min = 'Actuator 3 min', // 73
  actuator_3_max = 'Actuator 3 max', // 74
  actuator_3_center = 'Actuator 3 center', // 75
  actuator_1_min_momentary = 'Actuator 1 min momentary', // 76
  actuator_1_max_momentary = 'Actuator 1 max momentary', // 77
  actuator_1_min_toggle = 'Actuator 1 min toggle', // 78
  actuator_1_max_toggle = 'Actuator 1 max toggle', // 79
  actuator_2_min_momentary = 'Actuator 2 min momentary', // 80
  actuator_2_max_momentary = 'Actuator 2 max momentary', // 81
  actuator_2_min_toggle = 'Actuator 2 min toggle', // 82
  actuator_2_max_toggle = 'Actuator 2 max toggle', // 83
  actuator_3_min_momentary = 'Actuator 3 min momentary', // 84
  actuator_3_max_momentary = 'Actuator 3 max momentary', // 85
  actuator_3_min_toggle = 'Actuator 3 min toggle', // 86
  actuator_3_max_toggle = 'Actuator 3 max toggle', // 87
  custom1 = 'Custom 1', // 91
  custom2 = 'Custom 2', // 92
  custom3 = 'Custom 3', // 93
  custom4 = 'Custom 4', // 94
  custom5 = 'Custom 5', // 95
  custom6 = 'Custom 6', // 96
  relay4_on = 'Relay 4 on', // 101
  relay4_off = 'Relay 4 off', // 102
  relay4_toggle = 'Relay 4 toggle', // 103
  relay1_momentary = 'Relay 1 momentary', // 104
  relay2_momentary = 'Relay 2 momentary', // 105
  relay3_momentary = 'Relay 3 momentary', // 106
  relay4_momentary = 'Relay 4 momentary', // 107
  script_1 = 'Script 1', // 108
  script_2 = 'Script 2', // 109
  script_3 = 'Script 3', // 110
  script_4 = 'Script 4', // 111
  actuator_4_min = 'Actuator 4 min', // 112
  actuator_4_max = 'Actuator 4 max', // 113
  actuator_4_center = 'Actuator 4 center', // 114
  actuator_4_inc = 'Actuator 4 inc', // 115
  actuator_4_dec = 'Actuator 4 dec', // 116
  actuator_4_min_momentary = 'Actuator 4 min momentary', // 117
  actuator_4_max_momentary = 'Actuator 4 max momentary', // 118
  actuator_4_min_toggle = 'Actuator 4 min toggle', // 119
  actuator_4_max_toggle = 'Actuator 4 max toggle', // 120
  actuator_5_min = 'Actuator 5 min', // 121
  actuator_5_max = 'Actuator 5 max', // 122
  actuator_5_center = 'Actuator 5 center', // 123
  actuator_5_inc = 'Actuator 5 inc', // 124
  actuator_5_dec = 'Actuator 5 dec', // 125
  actuator_5_min_momentary = 'Actuator 5 min momentary', // 126
  actuator_5_max_momentary = 'Actuator 5 max momentary', // 127
  actuator_5_min_toggle = 'Actuator 5 min toggle', // 128
  actuator_5_max_toggle = 'Actuator 5 max toggle', // 129
  actuator_6_min = 'Actuator 6 min', // 130
  actuator_6_max = 'Actuator 6 max', // 131
  actuator_6_center = 'Actuator 6 center', // 132
  actuator_6_inc = 'Actuator 6 inc', // 133
  actuator_6_dec = 'Actuator 6 dec', // 134
  actuator_6_min_momentary = 'Actuator 6 min momentary', // 135
  actuator_6_max_momentary = 'Actuator 6 max momentary', // 136
  actuator_6_min_toggle = 'Actuator 6 min toggle', // 137
  actuator_6_max_toggle = 'Actuator 6 max toggle', // 138
}

export enum MAVLinkManualControlButton {
  R0 = 'BTN0_FUNCTION',
  S0 = 'BTN0_SFUNCTION',
  R1 = 'BTN1_FUNCTION',
  S1 = 'BTN1_SFUNCTION',
  R2 = 'BTN2_FUNCTION',
  S2 = 'BTN2_SFUNCTION',
  R3 = 'BTN3_FUNCTION',
  S3 = 'BTN3_SFUNCTION',
  R4 = 'BTN4_FUNCTION',
  S4 = 'BTN4_SFUNCTION',
  R5 = 'BTN5_FUNCTION',
  S5 = 'BTN5_SFUNCTION',
  R6 = 'BTN6_FUNCTION',
  S6 = 'BTN6_SFUNCTION',
  R7 = 'BTN7_FUNCTION',
  S7 = 'BTN7_SFUNCTION',
  R8 = 'BTN8_FUNCTION',
  S8 = 'BTN8_SFUNCTION',
  R9 = 'BTN9_FUNCTION',
  S9 = 'BTN9_SFUNCTION',
  R10 = 'BTN10_FUNCTION',
  S10 = 'BTN10_SFUNCTION',
  R11 = 'BTN11_FUNCTION',
  S11 = 'BTN11_SFUNCTION',
  R12 = 'BTN12_FUNCTION',
  S12 = 'BTN12_SFUNCTION',
  R13 = 'BTN13_FUNCTION',
  S13 = 'BTN13_SFUNCTION',
  R14 = 'BTN14_FUNCTION',
  S14 = 'BTN14_SFUNCTION',
  R15 = 'BTN15_FUNCTION',
  S15 = 'BTN15_SFUNCTION',
  R16 = 'BTN16_FUNCTION',
  S16 = 'BTN16_SFUNCTION',
  R17 = 'BTN17_FUNCTION',
  S17 = 'BTN17_SFUNCTION',
  R18 = 'BTN18_FUNCTION',
  S18 = 'BTN18_SFUNCTION',
  R19 = 'BTN19_FUNCTION',
  S19 = 'BTN19_SFUNCTION',
  R20 = 'BTN20_FUNCTION',
  S20 = 'BTN20_SFUNCTION',
  R21 = 'BTN21_FUNCTION',
  S21 = 'BTN21_SFUNCTION',
  R22 = 'BTN22_FUNCTION',
  S22 = 'BTN22_SFUNCTION',
  R23 = 'BTN23_FUNCTION',
  S23 = 'BTN23_SFUNCTION',
  R24 = 'BTN24_FUNCTION',
  S24 = 'BTN24_SFUNCTION',
  R25 = 'BTN25_FUNCTION',
  S25 = 'BTN25_SFUNCTION',
  R26 = 'BTN26_FUNCTION',
  S26 = 'BTN26_SFUNCTION',
  R27 = 'BTN27_FUNCTION',
  S27 = 'BTN27_SFUNCTION',
  R28 = 'BTN28_FUNCTION',
  S28 = 'BTN28_SFUNCTION',
  R29 = 'BTN29_FUNCTION',
  S29 = 'BTN29_SFUNCTION',
  R30 = 'BTN30_FUNCTION',
  S30 = 'BTN30_SFUNCTION',
  R31 = 'BTN31_FUNCTION',
  S31 = 'BTN31_SFUNCTION',
}

const { showDialog } = useInteractionDialog()

// MANUAL_CONTROL marks an axis as invalid with INT16_MAX, so the autopilot releases it instead of reading a value
const INT16_MAX = 32767

const manualControlButtonFromParameterName = (name: string): MAVLinkManualControlButton | undefined => {
  const button = Object.entries(MAVLinkManualControlButton).find((entry) => entry[1] === name)?.[0]
  return button === undefined ? button : button as MAVLinkManualControlButton
}

/**
 * A button action meant to be used with MAVLink's `MANUAL_CONTROL` message
 */
export class MAVLinkManualControlButtonAction implements ProtocolAction {
  readonly protocol = JoystickProtocol.MAVLinkManualControl
  /**
   * Create a button input
   * @param {MAVLinkButtonFunction} id Button identification
   * @param {string} name Button human-readable name
   */
  constructor(public id: MAVLinkButtonFunction, public name: string) { }
}

// Available button actions
const mavlinkManualControlButtonFunctions: { [key in MAVLinkButtonFunction]: MAVLinkManualControlButtonAction } = {
  [MAVLinkButtonFunction.disabled]: new MAVLinkManualControlButtonAction(MAVLinkButtonFunction.disabled, 'Disabled'),
  [MAVLinkButtonFunction.shift]: new MAVLinkManualControlButtonAction(MAVLinkButtonFunction.shift, 'Shift'),
  [MAVLinkButtonFunction.arm_toggle]: new MAVLinkManualControlButtonAction(MAVLinkButtonFunction.arm_toggle, 'Arm toggle'),
  [MAVLinkButtonFunction.arm]: new MAVLinkManualControlButtonAction(MAVLinkButtonFunction.arm, 'Arm'),
  [MAVLinkButtonFunction.disarm]: new MAVLinkManualControlButtonAction(MAVLinkButtonFunction.disarm, 'Disarm'),
  [MAVLinkButtonFunction.mode_manual]: new MAVLinkManualControlButtonAction(MAVLinkButtonFunction.mode_manual, 'Mode manual'),
  [MAVLinkButtonFunction.mode_stabilize]: new MAVLinkManualControlButtonAction(MAVLinkButtonFunction.mode_stabilize, 'Mode stabilize'),
  [MAVLinkButtonFunction.mode_depth_hold]: new MAVLinkManualControlButtonAction(MAVLinkButtonFunction.mode_depth_hold, 'Mode depth hold'),
  [MAVLinkButtonFunction.mode_poshold]: new MAVLinkManualControlButtonAction(MAVLinkButtonFunction.mode_poshold, 'Mode poshold'),
  [MAVLinkButtonFunction.mode_auto]: new MAVLinkManualControlButtonAction(MAVLinkButtonFunction.mode_auto, 'Mode auto'),
  [MAVLinkButtonFunction.mode_circle]: new MAVLinkManualControlButtonAction(MAVLinkButtonFunction.mode_circle, 'Mode circle'),
  [MAVLinkButtonFunction.mode_guided]: new MAVLinkManualControlButtonAction(MAVLinkButtonFunction.mode_guided, 'Mode guided'),
  [MAVLinkButtonFunction.mode_acro]: new MAVLinkManualControlButtonAction(MAVLinkButtonFunction.mode_acro, 'Mode acro'),
  [MAVLinkButtonFunction.mode_surftrak]: new MAVLinkManualControlButtonAction(MAVLinkButtonFunction.mode_surftrak, 'Mode surftrak'),
  [MAVLinkButtonFunction.mount_center]: new MAVLinkManualControlButtonAction(MAVLinkButtonFunction.mount_center, 'Mount center'),
  [MAVLinkButtonFunction.mount_tilt_up]: new MAVLinkManualControlButtonAction(MAVLinkButtonFunction.mount_tilt_up, 'Mount tilt up'),
  [MAVLinkButtonFunction.mount_tilt_down]: new MAVLinkManualControlButtonAction(MAVLinkButtonFunction.mount_tilt_down, 'Mount tilt down'),
  [MAVLinkButtonFunction.camera_trigger]: new MAVLinkManualControlButtonAction(MAVLinkButtonFunction.camera_trigger, 'Camera trigger'),
  [MAVLinkButtonFunction.camera_source_toggle]: new MAVLinkManualControlButtonAction(MAVLinkButtonFunction.camera_source_toggle, 'Camera source toggle'),
  [MAVLinkButtonFunction.mount_pan_right]: new MAVLinkManualControlButtonAction(MAVLinkButtonFunction.mount_pan_right, 'Mount pan right'),
  [MAVLinkButtonFunction.mount_pan_left]: new MAVLinkManualControlButtonAction(MAVLinkButtonFunction.mount_pan_left, 'Mount pan left'),
  [MAVLinkButtonFunction.lights1_cycle]: new MAVLinkManualControlButtonAction(MAVLinkButtonFunction.lights1_cycle, 'Lights1 cycle'),
  [MAVLinkButtonFunction.lights1_brighter]: new MAVLinkManualControlButtonAction(MAVLinkButtonFunction.lights1_brighter, 'Lights1 brighter'),
  [MAVLinkButtonFunction.lights1_dimmer]: new MAVLinkManualControlButtonAction(MAVLinkButtonFunction.lights1_dimmer, 'Lights1 dimmer'),
  [MAVLinkButtonFunction.lights2_cycle]: new MAVLinkManualControlButtonAction(MAVLinkButtonFunction.lights2_cycle, 'Lights2 cycle'),
  [MAVLinkButtonFunction.lights2_brighter]: new MAVLinkManualControlButtonAction(MAVLinkButtonFunction.lights2_brighter, 'Lights2 brighter'),
  [MAVLinkButtonFunction.lights2_dimmer]: new MAVLinkManualControlButtonAction(MAVLinkButtonFunction.lights2_dimmer, 'Lights2 dimmer'),
  [MAVLinkButtonFunction.gain_toggle]: new MAVLinkManualControlButtonAction(MAVLinkButtonFunction.gain_toggle, 'Gain toggle'),
  [MAVLinkButtonFunction.gain_inc]: new MAVLinkManualControlButtonAction(MAVLinkButtonFunction.gain_inc, 'Gain inc'),
  [MAVLinkButtonFunction.gain_dec]: new MAVLinkManualControlButtonAction(MAVLinkButtonFunction.gain_dec, 'Gain dec'),
  [MAVLinkButtonFunction.trim_roll_inc]: new MAVLinkManualControlButtonAction(MAVLinkButtonFunction.trim_roll_inc, 'Trim roll inc'),
  [MAVLinkButtonFunction.trim_roll_dec]: new MAVLinkManualControlButtonAction(MAVLinkButtonFunction.trim_roll_dec, 'Trim roll dec'),
  [MAVLinkButtonFunction.trim_pitch_inc]: new MAVLinkManualControlButtonAction(MAVLinkButtonFunction.trim_pitch_inc, 'Trim pitch inc'),
  [MAVLinkButtonFunction.trim_pitch_dec]: new MAVLinkManualControlButtonAction(MAVLinkButtonFunction.trim_pitch_dec, 'Trim pitch dec'),
  [MAVLinkButtonFunction.input_hold_set]: new MAVLinkManualControlButtonAction(MAVLinkButtonFunction.input_hold_set, 'Input hold set'),
  [MAVLinkButtonFunction.roll_pitch_toggle]: new MAVLinkManualControlButtonAction(MAVLinkButtonFunction.roll_pitch_toggle, 'Roll pitch toggle'),
  [MAVLinkButtonFunction.relay1_on]: new MAVLinkManualControlButtonAction(MAVLinkButtonFunction.relay1_on, 'Relay 1 on'),
  [MAVLinkButtonFunction.relay1_off]: new MAVLinkManualControlButtonAction(MAVLinkButtonFunction.relay1_off, 'Relay 1 off'),
  [MAVLinkButtonFunction.relay1_toggle]: new MAVLinkManualControlButtonAction(MAVLinkButtonFunction.relay1_toggle, 'Relay 1 toggle'),
  [MAVLinkButtonFunction.relay2_on]: new MAVLinkManualControlButtonAction(MAVLinkButtonFunction.relay2_on, 'Relay 2 on'),
  [MAVLinkButtonFunction.relay2_off]: new MAVLinkManualControlButtonAction(MAVLinkButtonFunction.relay2_off, 'Relay 2 off'),
  [MAVLinkButtonFunction.relay2_toggle]: new MAVLinkManualControlButtonAction(MAVLinkButtonFunction.relay2_toggle, 'Relay 2 toggle'),
  [MAVLinkButtonFunction.relay3_on]: new MAVLinkManualControlButtonAction(MAVLinkButtonFunction.relay3_on, 'Relay 3 on'),
  [MAVLinkButtonFunction.relay3_off]: new MAVLinkManualControlButtonAction(MAVLinkButtonFunction.relay3_off, 'Relay 3 off'),
  [MAVLinkButtonFunction.relay3_toggle]: new MAVLinkManualControlButtonAction(MAVLinkButtonFunction.relay3_toggle, 'Relay 3 toggle'),
  [MAVLinkButtonFunction.actuator_1_inc]: new MAVLinkManualControlButtonAction(MAVLinkButtonFunction.actuator_1_inc, 'Actuator 1 inc'),
  [MAVLinkButtonFunction.actuator_1_dec]: new MAVLinkManualControlButtonAction(MAVLinkButtonFunction.actuator_1_dec, 'Actuator 1 dec'),
  [MAVLinkButtonFunction.actuator_1_min]: new MAVLinkManualControlButtonAction(MAVLinkButtonFunction.actuator_1_min, 'Actuator 1 min'),
  [MAVLinkButtonFunction.actuator_1_max]: new MAVLinkManualControlButtonAction(MAVLinkButtonFunction.actuator_1_max, 'Actuator 1 max'),
  [MAVLinkButtonFunction.actuator_1_center]: new MAVLinkManualControlButtonAction(MAVLinkButtonFunction.actuator_1_center, 'Actuator 1 center'),
  [MAVLinkButtonFunction.actuator_2_inc]: new MAVLinkManualControlButtonAction(MAVLinkButtonFunction.actuator_2_inc, 'Actuator 2 inc'),
  [MAVLinkButtonFunction.actuator_2_dec]: new MAVLinkManualControlButtonAction(MAVLinkButtonFunction.actuator_2_dec, 'Actuator 2 dec'),
  [MAVLinkButtonFunction.actuator_2_min]: new MAVLinkManualControlButtonAction(MAVLinkButtonFunction.actuator_2_min, 'Actuator 2 min'),
  [MAVLinkButtonFunction.actuator_2_max]: new MAVLinkManualControlButtonAction(MAVLinkButtonFunction.actuator_2_max, 'Actuator 2 max'),
  [MAVLinkButtonFunction.actuator_2_center]: new MAVLinkManualControlButtonAction(MAVLinkButtonFunction.actuator_2_center, 'Actuator 2 center'),
  [MAVLinkButtonFunction.actuator_3_inc]: new MAVLinkManualControlButtonAction(MAVLinkButtonFunction.actuator_3_inc, 'Actuator 3 inc'),
  [MAVLinkButtonFunction.actuator_3_dec]: new MAVLinkManualControlButtonAction(MAVLinkButtonFunction.actuator_3_dec, 'Actuator 3 dec'),
  [MAVLinkButtonFunction.actuator_3_min]: new MAVLinkManualControlButtonAction(MAVLinkButtonFunction.actuator_3_min, 'Actuator 3 min'),
  [MAVLinkButtonFunction.actuator_3_max]: new MAVLinkManualControlButtonAction(MAVLinkButtonFunction.actuator_3_max, 'Actuator 3 max'),
  [MAVLinkButtonFunction.actuator_3_center]: new MAVLinkManualControlButtonAction(MAVLinkButtonFunction.actuator_3_center, 'Actuator 3 center'),
  [MAVLinkButtonFunction.actuator_1_min_momentary]: new MAVLinkManualControlButtonAction(MAVLinkButtonFunction.actuator_1_min_momentary, 'Actuator 1 min momentary'),
  [MAVLinkButtonFunction.actuator_1_max_momentary]: new MAVLinkManualControlButtonAction(MAVLinkButtonFunction.actuator_1_max_momentary, 'Actuator 1 max momentary'),
  [MAVLinkButtonFunction.actuator_1_min_toggle]: new MAVLinkManualControlButtonAction(MAVLinkButtonFunction.actuator_1_min_toggle, 'Actuator 1 min toggle'),
  [MAVLinkButtonFunction.actuator_1_max_toggle]: new MAVLinkManualControlButtonAction(MAVLinkButtonFunction.actuator_1_max_toggle, 'Actuator 1 max toggle'),
  [MAVLinkButtonFunction.actuator_2_min_momentary]: new MAVLinkManualControlButtonAction(MAVLinkButtonFunction.actuator_2_min_momentary, 'Actuator 2 min momentary'),
  [MAVLinkButtonFunction.actuator_2_max_momentary]: new MAVLinkManualControlButtonAction(MAVLinkButtonFunction.actuator_2_max_momentary, 'Actuator 2 max momentary'),
  [MAVLinkButtonFunction.actuator_2_min_toggle]: new MAVLinkManualControlButtonAction(MAVLinkButtonFunction.actuator_2_min_toggle, 'Actuator 2 min toggle'),
  [MAVLinkButtonFunction.actuator_2_max_toggle]: new MAVLinkManualControlButtonAction(MAVLinkButtonFunction.actuator_2_max_toggle, 'Actuator 2 max toggle'),
  [MAVLinkButtonFunction.actuator_3_min_momentary]: new MAVLinkManualControlButtonAction(MAVLinkButtonFunction.actuator_3_min_momentary, 'Actuator 3 min momentary'),
  [MAVLinkButtonFunction.actuator_3_max_momentary]: new MAVLinkManualControlButtonAction(MAVLinkButtonFunction.actuator_3_max_momentary, 'Actuator 3 max momentary'),
  [MAVLinkButtonFunction.actuator_3_min_toggle]: new MAVLinkManualControlButtonAction(MAVLinkButtonFunction.actuator_3_min_toggle, 'Actuator 3 min toggle'),
  [MAVLinkButtonFunction.actuator_3_max_toggle]: new MAVLinkManualControlButtonAction(MAVLinkButtonFunction.actuator_3_max_toggle, 'Actuator 3 max toggle'),
  [MAVLinkButtonFunction.custom1]: new MAVLinkManualControlButtonAction(MAVLinkButtonFunction.custom1, 'Custom 1'),
  [MAVLinkButtonFunction.custom2]: new MAVLinkManualControlButtonAction(MAVLinkButtonFunction.custom2, 'Custom 2'),
  [MAVLinkButtonFunction.custom3]: new MAVLinkManualControlButtonAction(MAVLinkButtonFunction.custom3, 'Custom 3'),
  [MAVLinkButtonFunction.custom4]: new MAVLinkManualControlButtonAction(MAVLinkButtonFunction.custom4, 'Custom 4'),
  [MAVLinkButtonFunction.custom5]: new MAVLinkManualControlButtonAction(MAVLinkButtonFunction.custom5, 'Custom 5'),
  [MAVLinkButtonFunction.custom6]: new MAVLinkManualControlButtonAction(MAVLinkButtonFunction.custom6, 'Custom 6'),
  [MAVLinkButtonFunction.relay4_on]: new MAVLinkManualControlButtonAction(MAVLinkButtonFunction.relay4_on, 'Relay 4 on'),
  [MAVLinkButtonFunction.relay4_off]: new MAVLinkManualControlButtonAction(MAVLinkButtonFunction.relay4_off, 'Relay 4 off'),
  [MAVLinkButtonFunction.relay4_toggle]: new MAVLinkManualControlButtonAction(MAVLinkButtonFunction.relay4_toggle, 'Relay 4 toggle'),
  [MAVLinkButtonFunction.relay1_momentary]: new MAVLinkManualControlButtonAction(MAVLinkButtonFunction.relay1_momentary, 'Relay 1 momentary'),
  [MAVLinkButtonFunction.relay2_momentary]: new MAVLinkManualControlButtonAction(MAVLinkButtonFunction.relay2_momentary, 'Relay 2 momentary'),
  [MAVLinkButtonFunction.relay3_momentary]: new MAVLinkManualControlButtonAction(MAVLinkButtonFunction.relay3_momentary, 'Relay 3 momentary'),
  [MAVLinkButtonFunction.relay4_momentary]: new MAVLinkManualControlButtonAction(MAVLinkButtonFunction.relay4_momentary, 'Relay 4 momentary'),
  [MAVLinkButtonFunction.script_1]: new MAVLinkManualControlButtonAction(MAVLinkButtonFunction.script_1, 'Script 1'),
  [MAVLinkButtonFunction.script_2]: new MAVLinkManualControlButtonAction(MAVLinkButtonFunction.script_2, 'Script 2'),
  [MAVLinkButtonFunction.script_3]: new MAVLinkManualControlButtonAction(MAVLinkButtonFunction.script_3, 'Script 3'),
  [MAVLinkButtonFunction.script_4]: new MAVLinkManualControlButtonAction(MAVLinkButtonFunction.script_4, 'Script 4'),
  [MAVLinkButtonFunction.actuator_4_min]: new MAVLinkManualControlButtonAction(MAVLinkButtonFunction.actuator_4_min, 'Actuator 4 min'),
  [MAVLinkButtonFunction.actuator_4_max]: new MAVLinkManualControlButtonAction(MAVLinkButtonFunction.actuator_4_max, 'Actuator 4 max'),
  [MAVLinkButtonFunction.actuator_4_inc]: new MAVLinkManualControlButtonAction(MAVLinkButtonFunction.actuator_4_inc, 'Actuator 4 inc'),
  [MAVLinkButtonFunction.actuator_4_dec]: new MAVLinkManualControlButtonAction(MAVLinkButtonFunction.actuator_4_dec, 'Actuator 4 dec'),
  [MAVLinkButtonFunction.actuator_4_center]: new MAVLinkManualControlButtonAction(MAVLinkButtonFunction.actuator_4_center, 'Actuator 4 center'),
  [MAVLinkButtonFunction.actuator_4_min_momentary]: new MAVLinkManualControlButtonAction(MAVLinkButtonFunction.actuator_4_min_momentary, 'Actuator 4 min momentary'),
  [MAVLinkButtonFunction.actuator_4_max_momentary]: new MAVLinkManualControlButtonAction(MAVLinkButtonFunction.actuator_4_max_momentary, 'Actuator 4 max momentary'),
  [MAVLinkButtonFunction.actuator_4_min_toggle]: new MAVLinkManualControlButtonAction(MAVLinkButtonFunction.actuator_4_min_toggle, 'Actuator 4 min toggle'),
  [MAVLinkButtonFunction.actuator_4_max_toggle]: new MAVLinkManualControlButtonAction(MAVLinkButtonFunction.actuator_4_max_toggle, 'Actuator 4 max toggle'),
  [MAVLinkButtonFunction.actuator_5_min]: new MAVLinkManualControlButtonAction(MAVLinkButtonFunction.actuator_5_min, 'Actuator 5 min'),
  [MAVLinkButtonFunction.actuator_5_max]: new MAVLinkManualControlButtonAction(MAVLinkButtonFunction.actuator_5_max, 'Actuator 5 max'),
  [MAVLinkButtonFunction.actuator_5_inc]: new MAVLinkManualControlButtonAction(MAVLinkButtonFunction.actuator_5_inc, 'Actuator 5 inc'),
  [MAVLinkButtonFunction.actuator_5_dec]: new MAVLinkManualControlButtonAction(MAVLinkButtonFunction.actuator_5_dec, 'Actuator 5 dec'),
  [MAVLinkButtonFunction.actuator_5_center]: new MAVLinkManualControlButtonAction(MAVLinkButtonFunction.actuator_5_center, 'Actuator 5 center'),
  [MAVLinkButtonFunction.actuator_5_min_momentary]: new MAVLinkManualControlButtonAction(MAVLinkButtonFunction.actuator_5_min_momentary, 'Actuator 5 min momentary'),
  [MAVLinkButtonFunction.actuator_5_max_momentary]: new MAVLinkManualControlButtonAction(MAVLinkButtonFunction.actuator_5_max_momentary, 'Actuator 5 max momentary'),
  [MAVLinkButtonFunction.actuator_5_min_toggle]: new MAVLinkManualControlButtonAction(MAVLinkButtonFunction.actuator_5_min_toggle, 'Actuator 5 min toggle'),
  [MAVLinkButtonFunction.actuator_5_max_toggle]: new MAVLinkManualControlButtonAction(MAVLinkButtonFunction.actuator_5_max_toggle, 'Actuator 5 max toggle'),
  [MAVLinkButtonFunction.actuator_6_min]: new MAVLinkManualControlButtonAction(MAVLinkButtonFunction.actuator_6_min, 'Actuator 6 min'),
  [MAVLinkButtonFunction.actuator_6_max]: new MAVLinkManualControlButtonAction(MAVLinkButtonFunction.actuator_6_max, 'Actuator 6 max'),
  [MAVLinkButtonFunction.actuator_6_inc]: new MAVLinkManualControlButtonAction(MAVLinkButtonFunction.actuator_6_inc, 'Actuator 6 inc'),
  [MAVLinkButtonFunction.actuator_6_dec]: new MAVLinkManualControlButtonAction(MAVLinkButtonFunction.actuator_6_dec, 'Actuator 6 dec'),
  [MAVLinkButtonFunction.actuator_6_center]: new MAVLinkManualControlButtonAction(MAVLinkButtonFunction.actuator_6_center, 'Actuator 6 center'),
  [MAVLinkButtonFunction.actuator_6_min_momentary]: new MAVLinkManualControlButtonAction(MAVLinkButtonFunction.actuator_6_min_momentary, 'Actuator 6 min momentary'),
  [MAVLinkButtonFunction.actuator_6_max_momentary]: new MAVLinkManualControlButtonAction(MAVLinkButtonFunction.actuator_6_max_momentary, 'Actuator 6 max momentary'),
  [MAVLinkButtonFunction.actuator_6_min_toggle]: new MAVLinkManualControlButtonAction(MAVLinkButtonFunction.actuator_6_min_toggle, 'Actuator 6 min toggle'),
  [MAVLinkButtonFunction.actuator_6_max_toggle]: new MAVLinkManualControlButtonAction(MAVLinkButtonFunction.actuator_6_max_toggle, 'Actuator 6 max toggle'),
}

// Exclude shift key so it's not mapped by user, as it's automatically handled by Cockpit backend.
export const { [MAVLinkButtonFunction.shift]: _, ...availableMavlinkManualControlButtonFunctions } = mavlinkManualControlButtonFunctions

export class MavlinkManualControlState {
  public static readonly BUTTONS_PER_BITFIELD = mavlinkButtonsPerBitfield
  x = 0
  y = 0
  z = 0
  r = 0
  s = 0
  t = 0
  buttons = 0
  buttons2 = 0
  target = 1
}

/**
 * A MAVLink button function mapped on the joystick that has no matching vehicle button parameter
 */
export interface UnassignedButtonFunction {
  /**
   * Modifier layer the function is mapped on
   */
  modifier: CockpitModifierKeyOption
  /**
   * Joystick button the function is mapped to
   */
  button: JoystickButton
  /**
   * The mapped function
   */
  action: ProtocolAction
}

type VehicleButtonFunction = { button: string; actionId: string }

export class MavlinkManualControlManager {
  joystickState: JoystickState
  currentActionsMapping: JoystickProtocolActionsMapping
  activeButtonsActions: ProtocolAction[]
  manualControlState: MavlinkManualControlState | undefined = undefined
  lastValidActionsMapping: JoystickProtocolActionsMapping
  parametersTable: { title: string; value: number }[] = []
  vehicleButtonParameterTable: { title: string; value: number }[] = []
  currentVehicleParameters: { [key in string]: number } = {}
  vehicleTotalParametersCount: number | undefined = undefined
  public vehicle: ArduPilot | undefined
  autoAssignButtonFunctions = true
  private lastWrittenButtonStates: number[] = []
  onUnassignedButtonFunctions?: (functions: UnassignedButtonFunction[]) => void

  constructor() {
    setInterval(() => {
      this.remapActionsToVehicleButtonParameters()
    }, 1000)
  }

  setVehicle(vehicle: ArduPilot): void {
    // Set vehicle instance
    this.vehicle = vehicle

    // Update interval parameters when they are available
    this.vehicle.onParameter.add(([newParameter, parametersCount]) => {
      const newVehicleParameters = { ...this.currentVehicleParameters, ...{ [newParameter.name]: newParameter.value } }
      this.currentVehicleParameters = newVehicleParameters
      this.vehicleTotalParametersCount = parametersCount
      this.updateButtonVariableName(newParameter.name)
    })

    this.vehicle.requestParametersList()
    this.updateVehicleButtonsParameters()
    this.upadteManualControlState()
  }

  sendManualControl(): void {
    // The axis fallbacks depend on the vehicle type, so nothing is sent before the vehicle is identified
    if (!this.vehicle) return
    // Without a joystick nothing else creates it, and the axes still come from the data lake
    this.manualControlState ??= new MavlinkManualControlState()
    // Joystick events only fire on change, and other sources (e.g. the keyboard) also write these variables
    this.updateAxesFromDataLake()
    this.updateButtonsFromDataLake()
    sendManualControl(this.manualControlState, this.vehicle.systemId)
  }

  updateControllerData = (state: JoystickState, protocolActionsMapping: JoystickProtocolActionsMapping, activeButtonsActions: ProtocolAction[]): void => {
    this.joystickState = state
    this.currentActionsMapping = protocolActionsMapping
    this.activeButtonsActions = activeButtonsActions

    // Update our mapping with the changes made by the user.
    // Act over the vehicle (by changing it's buttons parameters) if needed.
    this.upadteManualControlState()
  }

  upadteManualControlState(): void {
    // Return if insuficient joystick data
    if (!this.joystickState || !this.currentActionsMapping || !this.activeButtonsActions) return

    // Instantiate manual control state if not already done
    if (!this.manualControlState) {
      this.manualControlState = new MavlinkManualControlState()
    }

    const pressedVehicleButtons = new Set<number>()

    // If insuficient vehicle data, do not send buttons values (preventing dangerous manual control messages)
    if (this.currentVehicleParameters && this.vehicleButtonParameterTable) {
      const buttonParametersNamedObject: { [key in number]: string } = {}
      this.vehicleButtonParameterTable.forEach((entry) => (buttonParametersNamedObject[entry.value] = entry.title))
      const currentRegularButtonParameters = Object.entries(this.currentVehicleParameters)
        .filter(([k]) => k.includes('BTN') && !k.includes('S'))
        .map((btn) => ({ button: btn[0], actionId: buttonParametersNamedObject[btn[1]] }))
      const currentShiftButtonParameters = Object.entries(this.currentVehicleParameters)
        .filter(([k]) => k.includes('BTN') && k.includes('S'))
        .map((btn) => ({ button: btn[0], actionId: buttonParametersNamedObject[btn[1]] }))

      const activeMavlinkManualControlActions = this.activeButtonsActions.filter((a) => a.protocol === JoystickProtocol.MAVLinkManualControl).map((action) => action.id)
      // The autopilot runs a function once per pressed slot, so press only the first slot mapped to each function
      const regularVehicleButtonsToActivate = activeMavlinkManualControlActions
        .map((actionId) => currentRegularButtonParameters.find((entry) => entry.actionId === actionId))
        .map((entry) => entry && manualControlButtonFromParameterName(entry.button))
      const shiftVehicleButtonsToActivate = activeMavlinkManualControlActions
        .map((actionId) => currentShiftButtonParameters.find((entry) => entry.actionId === actionId))
        .map((entry) => entry && manualControlButtonFromParameterName(entry.button))

      const useShift = this.activeButtonsActions.map((a) => a.id).includes(modifierKeyActions.shift.id)
      const shiftButton = currentRegularButtonParameters.find((v) => v.actionId === MAVLinkButtonFunction.shift)

      if (useShift && shiftButton === undefined) return

      const vehicleButtonsToActivate = useShift ? shiftVehicleButtonsToActivate.concat([manualControlButtonFromParameterName(shiftButton!.button)]) : regularVehicleButtonsToActivate

      vehicleButtonsToActivate.forEach((btn) => {
        if (btn !== undefined) pressedVehicleButtons.add(Number(btn.replace('R', '').replace('S', '')))
      })
    }

    // Only changes are written, so a button slot the user drives straight through the data lake is not zeroed on every update
    for (let i = 0; i < 2 * MavlinkManualControlState.BUTTONS_PER_BITFIELD; i++) {
      const buttonState = pressedVehicleButtons.has(i) ? 1 : 0
      if (this.lastWrittenButtonStates[i] === buttonState) continue
      this.lastWrittenButtonStates[i] = buttonState
      setDataLakeVariableData(mavlinkButtonInputId(i), buttonState)
    }
  }

  updateButtonsFromDataLake(): void {
    if (!this.manualControlState) return

    // The message fields are uint16, so the bitwise AND also turns a missing or NaN value into 0
    this.manualControlState.buttons = Number(getDataLakeVariableData('outputs/mavlink/buttons')) & 0xffff
    this.manualControlState.buttons2 = Number(getDataLakeVariableData('outputs/mavlink/buttons2')) & 0xffff
  }

  private updateButtonVariableName = (parameterName: string): void => {
    const buttonIndex = parameterName.match(/^BTN(\d+)_S?FUNCTION$/)?.[1]
    if (buttonIndex === undefined) return

    const functionTitle = (name: string): string | undefined => {
      const value = this.currentVehicleParameters[name]
      return this.vehicleButtonParameterTable.find((entry) => entry.value === value)?.title
    }
    const regularTitle = functionTitle(`BTN${buttonIndex}_FUNCTION`)
    const shiftTitle = functionTitle(`BTN${buttonIndex}_SFUNCTION`)
    const variable = getDataLakeVariableInfo(mavlinkButtonInputId(Number(buttonIndex)))
    if (regularTitle === undefined || shiftTitle === undefined || variable === undefined) return

    const name = `${regularTitle} / ${shiftTitle} (BTN${buttonIndex})`
    if (variable.name !== name) updateDataLakeVariableInfo({ ...variable, name })
  }

  updateAxesFromDataLake(): void {
    if (!this.manualControlState) return

    // Read axis values from data lake output variables (scaling is handled by the data-lake protocol handler)
    const xVal = Number(getDataLakeVariableData('outputs/mavlink/axis-x'))
    const yVal = Number(getDataLakeVariableData('outputs/mavlink/axis-y'))
    const zVal = Number(getDataLakeVariableData('outputs/mavlink/axis-z'))
    const rVal = Number(getDataLakeVariableData('outputs/mavlink/axis-r'))
    const sVal = Number(getDataLakeVariableData('outputs/mavlink/axis-s'))
    const tVal = Number(getDataLakeVariableData('outputs/mavlink/axis-t'))
    // Users can modify the inputs arbitrarily, so handle NaN values gracefully.
    // MAVLink spec treats INT16_MAX as invalid data for axes x/y/z/r, and 0 for axes s/t
    // ArduSub reads z as 0 to 1000 with 500 as neutral, so 0 would command full down.
    // TODO: replace the ArduSub fallbacks with INT16_MAX (ignored) when ArduSub supports it (ArduPilot/ardupilot#32639)
    const isSub = this.vehicle?.type() === VehicleType.Sub
    const fallback = isSub ? 0 : INT16_MAX
    const zFallback = isSub ? 500 : INT16_MAX
    const stFallback = 0
    this.manualControlState.x = round(Number.isNaN(xVal) ? fallback : xVal, 0)
    this.manualControlState.y = round(Number.isNaN(yVal) ? fallback : yVal, 0)
    this.manualControlState.z = round(Number.isNaN(zVal) ? zFallback : zVal, 0)
    this.manualControlState.r = round(Number.isNaN(rVal) ? fallback : rVal, 0)
    this.manualControlState.s = round(Number.isNaN(sVal) ? stFallback : sVal, 0)
    this.manualControlState.t = round(Number.isNaN(tVal) ? stFallback : tVal, 0)
  }

  updateVehicleButtonsParameters = (): void => {
    if (!this.vehicle) return

    const updatedParameterTable = {}
    for (const category of Object.values(this.vehicle.metadata())) {
      for (const [name, parameter] of Object.entries(category)) {
        if (!isNaN(Number(parameter))) {
          continue
        }
        const newParameterTable = { ...this.parametersTable, ...{ [name]: parameter } }
        Object.assign(updatedParameterTable, newParameterTable)
      }
    }
    Object.assign(this.parametersTable, updatedParameterTable)


    this.vehicleButtonParameterTable.splice(0)
    // @ts-ignore: This type is huge. Needs refactoring typing here.
    if (this.parametersTable['BTN0_FUNCTION'] && this.parametersTable['BTN0_FUNCTION']['Values']) {
      // @ts-ignore: This type is huge. Needs refactoring typing here.
      Object.entries(this.parametersTable['BTN0_FUNCTION']['Values']).forEach((param) => {
        const rawText = param[1] as string
        const formatedText = capitalize(rawText).replace(new RegExp('_', 'g'), ' ')
        this.vehicleButtonParameterTable.push({ title: formatedText as string, value: Number(param[0]) })
      })
    }
  }

  private vehicleButtonFunctions = (): { regular: VehicleButtonFunction[]; shift: VehicleButtonFunction[] } => {
    const buttonParametersNamedObject: { [key in number]: string } = {}
    this.vehicleButtonParameterTable.forEach((entry) => (buttonParametersNamedObject[entry.value] = entry.title))
    const currentRegularButtonParameters = Object.entries(this.currentVehicleParameters)
      .filter(([k]) => k.includes('BTN') && k.includes('FUNCTION') && !k.includes('S'))
      .map((btn) => ({ button: btn[0], actionId: buttonParametersNamedObject[btn[1]] }))
    const currentShiftButtonParameters = Object.entries(this.currentVehicleParameters)
      .filter(([k]) => k.includes('BTN') && k.includes('FUNCTION') && k.includes('S'))
      .map((btn) => ({ button: btn[0], actionId: buttonParametersNamedObject[btn[1]] }))
    return { regular: currentRegularButtonParameters, shift: currentShiftButtonParameters }
  }

  private mapShiftButton = (currentRegularButtonParameters: VehicleButtonFunction[]): void => {
    // Re-use shift button if already mapped. Otherwise use R0 and S0.
    const regularShiftFunction = currentRegularButtonParameters.find((v) => v.actionId === MAVLinkButtonFunction.shift)
    const shiftActionValue = this.vehicleButtonParameterTable.find((e) => e.title === MAVLinkButtonFunction.shift)
    if (regularShiftFunction === undefined) {
      // Map shift to R0
      this.vehicle?.setParameter({ id: MAVLinkManualControlButton.R0, value: shiftActionValue!.value })

      // Map shift to S0
      this.vehicle?.setParameter({ id: MAVLinkManualControlButton.S0, value: shiftActionValue!.value })
    } else {
      const sFunction = regularShiftFunction.button.replace('FUNCTION', 'SFUNCTION')
      this.vehicle?.setParameter({ id: sFunction, value: shiftActionValue!.value })
    }
  }

  /**
   * Put a joystick-mapped function on a vehicle button that is currently disabled, never overwriting a used one
   * @param {CockpitModifierKeyOption} modifier Modifier layer the function is mapped on
   * @param {string} actionId The function to assign
   * @returns {string | undefined} Why the function could not be assigned, or undefined on success
   */
  assignButtonFunction = (modifier: CockpitModifierKeyOption, actionId: string): string | undefined => {
    if (!this.vehicle) return 'No vehicle connected.'
    const { regular, shift } = this.vehicleButtonFunctions()
    const value = this.vehicleButtonParameterTable.find((e) => e.title === actionId)?.value
    if (value === undefined) return `The vehicle does not support the '${actionId}' function.`

    const isShift = modifier === CockpitModifierKeyOption.shift
    const slots = isShift ? shift : regular
    if (slots.some((v) => v.actionId === actionId)) return undefined

    const shiftButton = regular.find((v) => v.actionId === MAVLinkButtonFunction.shift)
    const shiftSlotOfShiftButton = shiftButton?.button.replace('FUNCTION', 'SFUNCTION')
    if (isShift) {
      if (shiftButton === undefined) {
        return 'The vehicle has no Shift button, so shifted functions cannot be assigned. Set one in the vehicle parameters first.'
      }
      const shiftButtonShiftedFunction = shift.find((v) => v.button === shiftSlotOfShiftButton)?.actionId
      if (shiftButtonShiftedFunction !== MAVLinkButtonFunction.disabled && shiftButtonShiftedFunction !== MAVLinkButtonFunction.shift) {
        return `The vehicle's Shift button has '${shiftButtonShiftedFunction}' on its shifted layer, where Shift itself is needed. Clear it in the vehicle parameters first.`
      }
    }

    const freeSlot = slots.find((v) => v.actionId === MAVLinkButtonFunction.disabled && v.button !== shiftSlotOfShiftButton)
    if (freeSlot === undefined) return `The vehicle has no free button left for the '${actionId}' function.`

    if (isShift) this.mapShiftButton(regular)
    this.vehicle.setParameter({ id: freeSlot.button, value })
    // Mirror the write until the vehicle echoes it, so a quick second Assign does not pick the same slot.
    this.currentVehicleParameters = { ...this.currentVehicleParameters, [freeSlot.button]: value }
    return undefined
  }

  remapActionsToVehicleButtonParameters = (): void => {
    // TODO: Refactor this routine to reuse all methods for regular and shift
    if (!this.vehicle || !this.currentActionsMapping || !this.currentVehicleParameters || !this.vehicleButtonParameterTable || !this.vehicleTotalParametersCount) return this.onUnassignedButtonFunctions?.([])
    // Do not proceed with remapping unless we already have all parameters downloaded
    // This prevents us from thinking some function is not mapped in the vehicle when in fact we just didn't download it yet
    const allParametersDownloaded = Object.entries(this.currentVehicleParameters).length >= this.vehicleTotalParametersCount
    if (!allParametersDownloaded) {
      return this.onUnassignedButtonFunctions?.([])
    }

    const { regular: currentRegularButtonParameters, shift: currentShiftButtonParameters } = this.vehicleButtonFunctions()

    // Do not use buttons system if the vehicle has no button parameters
    if (currentRegularButtonParameters.length === 0) return this.onUnassignedButtonFunctions?.([])

    const currentMappedActionsInRegularButtons = currentRegularButtonParameters.map((v) => v.actionId)
    const currentMappedActionsInShiftButtons = currentShiftButtonParameters.map((v) => v.actionId)

    const wantedRegularMavlinkActions = Object.entries(this.currentActionsMapping.buttonsCorrespondencies.regular)
      .filter((entry) => entry[1].action.protocol === JoystickProtocol.MAVLinkManualControl)
      .map((corr) => corr[1].action.id)
    const wantedUnmappedRegularMavlinkActions = wantedRegularMavlinkActions
      .filter((actionId) => !currentMappedActionsInRegularButtons.includes(actionId))
    const wantedShiftMavlinkActions = Object.entries(this.currentActionsMapping.buttonsCorrespondencies.shift)
      .filter((entry) => entry[1].action.protocol === JoystickProtocol.MAVLinkManualControl)
      .map((corr) => corr[1].action.id)
    const wantedUnmappedShiftMavlinkActions = wantedShiftMavlinkActions
      .filter((actionId) => !currentMappedActionsInShiftButtons.includes(actionId))

    if (!this.autoAssignButtonFunctions) {
      const unassigned = (modifier: CockpitModifierKeyOption, wantedUnmapped: string[]): UnassignedButtonFunction[] =>
        Object.entries(this.currentActionsMapping.buttonsCorrespondencies[modifier])
          .filter(([, corr]) => corr.action.protocol === JoystickProtocol.MAVLinkManualControl && wantedUnmapped.includes(corr.action.id))
          .map(([button, corr]) => ({ modifier, button: Number(button) as JoystickButton, action: corr.action }))
      this.onUnassignedButtonFunctions?.([
        ...unassigned(CockpitModifierKeyOption.regular, wantedUnmappedRegularMavlinkActions),
        ...unassigned(CockpitModifierKeyOption.shift, wantedUnmappedShiftMavlinkActions),
      ])
      return
    }
    this.onUnassignedButtonFunctions?.([])

    this.mapShiftButton(currentRegularButtonParameters)

    const disabledVehicleRegularButtons = currentRegularButtonParameters.filter((v) => v.actionId === 'Disabled')
    const disabledVehicleShiftButtons = currentShiftButtonParameters.filter((v) => v.actionId === 'Disabled')

    const remainingUnmappedRegularMavlinkActions: string[] = []
    let indexRegularButtonToUse = 0
    wantedUnmappedRegularMavlinkActions.forEach((actionId) => {
      if (indexRegularButtonToUse >= disabledVehicleRegularButtons.length) {
        remainingUnmappedRegularMavlinkActions.push(actionId)
      } else {
        const mavlinkActionValue = this.vehicleButtonParameterTable.find((e) => e.title === actionId)
        if (mavlinkActionValue === undefined) return
        this.vehicle?.setParameter({ id: disabledVehicleRegularButtons[indexRegularButtonToUse].button, value: mavlinkActionValue.value })
      }
      indexRegularButtonToUse++
    })

    const remainingUnmappedShiftMavlinkActions: string[] = []
    let indexShiftButtonToUse = 0
    wantedUnmappedShiftMavlinkActions.forEach((actionId) => {
      if (indexShiftButtonToUse >= disabledVehicleShiftButtons.length) {
        remainingUnmappedShiftMavlinkActions.push(actionId)
      } else {
        const mavlinkActionValue = this.vehicleButtonParameterTable.find((e) => e.title === actionId)
        if (mavlinkActionValue === undefined) return
        this.vehicle?.setParameter({ id: disabledVehicleShiftButtons[indexShiftButtonToUse].button, value: mavlinkActionValue.value })
      }
      indexShiftButtonToUse++
    })

    const unnecessaryVehicleRegularButtons = currentRegularButtonParameters.filter((v) => v.actionId !== MAVLinkButtonFunction.shift && !wantedRegularMavlinkActions.includes(v.actionId))
    const unnecessaryVehicleShiftButtons = currentShiftButtonParameters.filter((v) => v.actionId !== MAVLinkButtonFunction.shift && !wantedShiftMavlinkActions.includes(v.actionId))

    const finallyRemainedUnmappedRegularMavlinkActions: string[] = []
    indexRegularButtonToUse = 0
    remainingUnmappedRegularMavlinkActions.forEach((actionId) => {
      if (indexRegularButtonToUse >= unnecessaryVehicleRegularButtons.length) {
        finallyRemainedUnmappedRegularMavlinkActions.push(actionId)
      } else {
        const mavlinkActionValue = this.vehicleButtonParameterTable.find((e) => e.title === actionId)
        if (mavlinkActionValue === undefined) return
        this.vehicle?.setParameter({ id: unnecessaryVehicleRegularButtons[unnecessaryVehicleRegularButtons.length - 1].button, value: mavlinkActionValue.value })
      }
      indexRegularButtonToUse++
    })

    const finallyRemainedUnmappedShiftMavlinkActions: string[] = []
    indexShiftButtonToUse = 0
    remainingUnmappedShiftMavlinkActions.forEach((actionId) => {
      if (indexShiftButtonToUse >= unnecessaryVehicleShiftButtons.length) {
        finallyRemainedUnmappedShiftMavlinkActions.push(actionId)
      } else {
        const mavlinkActionValue = this.vehicleButtonParameterTable.find((e) => e.title === actionId)
        if (mavlinkActionValue === undefined) return
        this.vehicle?.setParameter({ id: unnecessaryVehicleShiftButtons[unnecessaryVehicleShiftButtons.length - 1].button, value: mavlinkActionValue.value })
      }
      indexShiftButtonToUse++
    })

    // There are no spots left to map the remaining ones, so we throw a warning and un-map them from the joystick.
    finallyRemainedUnmappedRegularMavlinkActions.forEach((actionId) => {
      const buttonAction = Object.entries(this.currentActionsMapping.buttonsCorrespondencies.regular).find((v) => v[1].action.id === actionId)
      if (buttonAction === undefined) return
      showDialog({
        maxWidth: 600,
        message: t`The autopilot's MAVLink Manual Control button slots are full - the ${actionId} function cannot be assigned. Consider mapping it to a "shift"ed slot instead, or unmapping an unused autopilot button function first.`,
        variant: 'error',
        timer: 6000,
      })
      this.currentActionsMapping.buttonsCorrespondencies.regular[Number(buttonAction[0]) as JoystickButton].action = otherAvailableActions.no_function
    })

    finallyRemainedUnmappedShiftMavlinkActions.forEach((actionId) => {
      const buttonAction = Object.entries(this.currentActionsMapping.buttonsCorrespondencies.shift).find((v) => v[1].action.id === actionId)
      if (buttonAction === undefined) return
      showDialog({
        maxWidth: 600,
        message: t`The autopilot's MAVLink Manual Control button slots are full - the ${actionId} function cannot be assigned. Consider mapping it to a "shift"ed slot instead, or unmapping an unused autopilot button function first.`,
        variant: 'error',
        timer: 6000,
      })
      this.currentActionsMapping.buttonsCorrespondencies.shift[Number(buttonAction[0]) as JoystickButton].action = otherAvailableActions.no_function
    })
  }
}

const migrateServoSubButtonsToActuators = (mappings: JoystickProtocolActionsMapping[]): JoystickProtocolActionsMapping[] => {
  const migratedMappings = JSON.parse(JSON.stringify(mappings))
  mappings.forEach((mapping, mappingIndex) => {
    Object.entries(mapping.buttonsCorrespondencies).forEach(([modKey, modKeyMapping]) => {
      Object.entries(modKeyMapping).forEach(([buttonIndex, button]) => {
        if (button.action.protocol === JoystickProtocol.MAVLinkManualControl) {
          const action = migratedMappings[mappingIndex].buttonsCorrespondencies[modKey as CockpitModifierKeyOption][buttonIndex as unknown as number].action
          action.id = action.id.replace('Servo', 'Actuator')
          action.name = action.name.replace('Servo', 'Actuator')
        }
      })
    })
  })
  return migratedMappings
}

export const migrateMavlinkManualControlButtons = (mappings: JoystickProtocolActionsMapping[]): JoystickProtocolActionsMapping[] => {
  return migrateServoSubButtonsToActuators(mappings)
}

const mavlinkAxisToDataLakeMap: Record<string, { id: string; name: string }> = {
  [MAVLinkAxisFunction.X]: { id: 'inputs/mavlink/axis-x', name: 'Axis X' },
  [MAVLinkAxisFunction.Y]: { id: 'inputs/mavlink/axis-y', name: 'Axis Y' },
  [MAVLinkAxisFunction.Z]: { id: 'inputs/mavlink/axis-z', name: 'Axis Z' },
  [MAVLinkAxisFunction.R]: { id: 'inputs/mavlink/axis-r', name: 'Axis R' },
  [MAVLinkAxisFunction.S]: { id: 'inputs/mavlink/axis-s', name: 'Axis S' },
  [MAVLinkAxisFunction.T]: { id: 'inputs/mavlink/axis-t', name: 'Axis T' },
}

// Migrate any joystick axes configured for (deprecated) direct MAVLink Manual Control to use the Data Lake pipeline instead.
// Added in v1.19.0 - remove once usage proportion is negligible.
export const migrateMavlinkManualControlAxes = (mappings: JoystickProtocolActionsMapping[]): JoystickProtocolActionsMapping[] => {
  const migratedMappings: JoystickProtocolActionsMapping[] = JSON.parse(JSON.stringify(mappings))
  mappings.forEach((mapping, mappingIndex) => {
    Object.entries(mapping.axesCorrespondencies).forEach(([axisIndex, axisConfig]) => {
      if (axisConfig.action.protocol === JoystickProtocol.MAVLinkManualControl) {
        const replacement = mavlinkAxisToDataLakeMap[axisConfig.action.id]
        if (replacement) {
          migratedMappings[mappingIndex].axesCorrespondencies[axisIndex as unknown as number].action = {
            protocol: JoystickProtocol.DataLakeVariable,
            id: replacement.id,
            name: replacement.name,
          }
        }
      }
    })
  })
  return migratedMappings
}
