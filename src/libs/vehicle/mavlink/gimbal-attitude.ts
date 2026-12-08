/**
 * Extract the pitch from a GIMBAL_DEVICE_ATTITUDE_STATUS quaternion, ordered [w, x, y, z]
 * @param {number[]} q Quaternion as sent by MAVLink, with [1, 0, 0, 0] as the null rotation
 * @returns {number | undefined} Pitch in radians, positive up and clamped to ±π/2, or undefined if q is not 4 finite numbers
 */
export const gimbalPitchFromQuaternion = (q: number[]): number | undefined => {
  if (!Array.isArray(q) || q.length !== 4 || !q.every(Number.isFinite)) return undefined
  const [w, x, y, z] = q
  return Math.asin(Math.min(1, Math.max(-1, 2 * (w * y - x * z))))
}
