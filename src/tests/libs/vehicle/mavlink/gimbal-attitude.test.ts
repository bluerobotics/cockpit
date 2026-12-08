import { describe, expect, test } from 'vitest'

import { degrees, radians } from '@/libs/utils'
import { gimbalPitchFromQuaternion } from '@/libs/vehicle/mavlink/gimbal-attitude'

const pitchQ = (deg: number): number[] => [Math.cos(radians(deg) / 2), 0, Math.sin(radians(deg) / 2), 0]
const yawQ = (deg: number): number[] => [Math.cos(radians(deg) / 2), 0, 0, Math.sin(radians(deg) / 2)]

const multiply = ([w1, x1, y1, z1]: number[], [w2, x2, y2, z2]: number[]): number[] => [
  w1 * w2 - x1 * x2 - y1 * y2 - z1 * z2,
  w1 * x2 + x1 * w2 + y1 * z2 - z1 * y2,
  w1 * y2 - x1 * z2 + y1 * w2 + z1 * x2,
  w1 * z2 + x1 * y2 - y1 * x2 + z1 * w2,
]

const pitchDeg = (q: number[]): number | undefined => {
  const pitch = gimbalPitchFromQuaternion(q)
  return pitch === undefined ? undefined : degrees(pitch)
}

describe('gimbalPitchFromQuaternion', () => {
  test('reads a positive pitch as camera up', () => {
    expect(pitchDeg(pitchQ(20))).toBeCloseTo(20)
  })

  test('reads a negative pitch as camera down', () => {
    expect(pitchDeg(pitchQ(-35))).toBeCloseTo(-35)
  })

  test('reads the null rotation as level', () => {
    expect(pitchDeg([1, 0, 0, 0])).toBeCloseTo(0)
  })

  test('does not leak yaw into pitch', () => {
    expect(pitchDeg(multiply(yawQ(90), pitchQ(20)))).toBeCloseTo(20)
  })

  test('clamps to ±90 degrees', () => {
    expect(pitchDeg(pitchQ(90))).toBeCloseTo(90)
    expect(pitchDeg(pitchQ(-90))).toBeCloseTo(-90)
    expect(pitchDeg([0.75, 0, 0.75, 0])).toBe(90)
    expect(pitchDeg([0.75, 0, -0.75, 0])).toBe(-90)
  })

  test('returns undefined for malformed quaternions', () => {
    expect(gimbalPitchFromQuaternion([1, 0, 0])).toBeUndefined()
    expect(gimbalPitchFromQuaternion([1, 0, 0, 0, 0])).toBeUndefined()
    expect(gimbalPitchFromQuaternion([NaN, 0, 0, 0])).toBeUndefined()
    expect(gimbalPitchFromQuaternion([1, 0, Infinity, 0])).toBeUndefined()
    expect(gimbalPitchFromQuaternion(undefined as unknown as number[])).toBeUndefined()
  })
})
