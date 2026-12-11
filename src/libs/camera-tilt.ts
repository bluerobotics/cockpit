/**
 * Where a camera tilt reading comes from, in automatic priority order
 */
export enum CameraTiltSource {
  GimbalAttitude = 'gimbal-attitude',
  MountStatus = 'mount-status',
  DataLake = 'data-lake',
}

/**
 * Which camera tilt source to use: the first live one in priority order, or a forced one
 */
export type CameraTiltSourceMode = 'auto' | CameraTiltSource

/**
 * What a reported camera tilt is measured against
 */
export enum CameraTiltFrame {
  Vehicle = 'vehicle',
  Horizon = 'horizon',
}

/**
 * A camera tilt reading and when it arrived
 */
export interface CameraTiltSample {
  /**
   * Tilt as reported by its source, in degrees, positive up
   */
  tiltDeg: number
  /**
   * Arrival time, in milliseconds
   */
  timestampMs: number
}

const sourcePriority = [CameraTiltSource.GimbalAttitude, CameraTiltSource.MountStatus, CameraTiltSource.DataLake]
const maxSampleAgeMs = 3000

/**
 * The camera tilt sample to show
 * @param {Partial<Record<CameraTiltSource, CameraTiltSample>>} samples - Latest sample of each source
 * @param {CameraTiltSourceMode} mode - Automatic selection or a forced source
 * @param {number} nowMs - Current time, in the same clock as the sample timestamps
 * @returns {CameraTiltSample | undefined} The sample of the selected source, or undefined when it is not live
 */
export const selectCameraTiltSample = (
  samples: Partial<Record<CameraTiltSource, CameraTiltSample>>,
  mode: CameraTiltSourceMode,
  nowMs: number
): CameraTiltSample | undefined => {
  const candidates = mode === 'auto' ? sourcePriority : [mode]
  return candidates
    .map((source) => samples[source])
    .find((sample) => sample !== undefined && nowMs - sample.timestampMs <= maxSampleAgeMs)
}

/**
 * Camera tilt relative to the vehicle
 * @param {number} reportedTiltDeg - Tilt as reported, in degrees
 * @param {number} vehiclePitchDeg - Vehicle pitch, in degrees
 * @param {CameraTiltFrame} frame - What the reported tilt is measured against
 * @returns {number} The tilt relative to the vehicle body, in degrees, positive up
 */
export const cameraTiltRelativeToVehicle = (
  reportedTiltDeg: number,
  vehiclePitchDeg: number,
  frame: CameraTiltFrame
): number => (frame === CameraTiltFrame.Horizon ? reportedTiltDeg - vehiclePitchDeg : reportedTiltDeg)

/**
 * Which tilt limit of the camera mount has been reached, if any
 * @param {number} relativeTiltDeg - Tilt relative to the vehicle, in degrees
 * @param {number} minTiltDeg - Lowest tilt the mount reaches, in degrees
 * @param {number} maxTiltDeg - Highest tilt the mount reaches, in degrees
 * @param {number} toleranceDeg - How close to a limit counts as at it, in degrees
 * @returns {'min' | 'max' | undefined} The limit the tilt is at or beyond, or undefined when it is within both
 */
export const reachedTiltLimit = (
  relativeTiltDeg: number,
  minTiltDeg: number,
  maxTiltDeg: number,
  toleranceDeg = 1
): 'min' | 'max' | undefined => {
  if (relativeTiltDeg <= minTiltDeg + toleranceDeg) return 'min'
  if (relativeTiltDeg >= maxTiltDeg - toleranceDeg) return 'max'
  return undefined
}
