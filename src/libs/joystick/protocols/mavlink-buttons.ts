import { canonicalDataLakeVariableId } from '@/libs/actions/data-lake'

export const mavlinkButtonsPerBitfield = 16

const mavlinkButtonInputPrefix = 'inputs/mavlink/btn'

export const mavlinkButtonInputId = (index: number): string => `${mavlinkButtonInputPrefix}${index}`

// The joystick configuration already offers these as MAVLink MANUAL_CONTROL button functions
export const isMavlinkButtonInput = (id: string): boolean =>
  canonicalDataLakeVariableId(id).startsWith(mavlinkButtonInputPrefix)
