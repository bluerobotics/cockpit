import { describe, expect, test } from 'vitest'

import {
  CameraTiltFrame,
  cameraTiltRelativeToVehicle,
  CameraTiltSource,
  reachedTiltLimit,
  selectCameraTiltSample,
} from '@/libs/camera-tilt'

describe('cameraTiltRelativeToVehicle', () => {
  test('a tilt reported relative to the vehicle is kept', () => {
    expect(cameraTiltRelativeToVehicle(-20, 10, CameraTiltFrame.Vehicle)).toBe(-20)
  })

  test('a tilt reported relative to the horizon has the vehicle pitch taken out of it', () => {
    expect(cameraTiltRelativeToVehicle(-20, 10, CameraTiltFrame.Horizon)).toBe(-30)
  })
})

describe('selectCameraTiltSample', () => {
  const now = 10_000
  const gimbal = { tiltDeg: 1, timestampMs: now - 100 }
  const mount = { tiltDeg: 2, timestampMs: now - 100 }
  const dataLake = { tiltDeg: 3, timestampMs: now - 100 }

  test('auto picks the first live source in priority order', () => {
    const all = {
      [CameraTiltSource.GimbalAttitude]: gimbal,
      [CameraTiltSource.MountStatus]: mount,
      [CameraTiltSource.DataLake]: dataLake,
    }
    expect(selectCameraTiltSample(all, 'auto', now)).toBe(gimbal)
    expect(selectCameraTiltSample({ [CameraTiltSource.DataLake]: dataLake }, 'auto', now)).toBe(dataLake)
  })

  test('auto skips a source that stopped reporting', () => {
    const samples = {
      [CameraTiltSource.GimbalAttitude]: { tiltDeg: 1, timestampMs: now - 3001 },
      [CameraTiltSource.MountStatus]: mount,
    }
    expect(selectCameraTiltSample(samples, 'auto', now)).toBe(mount)
    expect(selectCameraTiltSample({ [CameraTiltSource.MountStatus]: mount }, 'auto', now + 2900)).toBe(mount)
    expect(selectCameraTiltSample({ [CameraTiltSource.MountStatus]: mount }, 'auto', now + 2901)).toBeUndefined()
  })

  test('a forced source is used alone, and gives nothing when it is not live', () => {
    const samples = { [CameraTiltSource.GimbalAttitude]: gimbal, [CameraTiltSource.MountStatus]: mount }
    expect(selectCameraTiltSample(samples, CameraTiltSource.MountStatus, now)).toBe(mount)
    expect(selectCameraTiltSample(samples, CameraTiltSource.DataLake, now)).toBeUndefined()
  })

  test('no samples means no data', () => {
    expect(selectCameraTiltSample({}, 'auto', now)).toBeUndefined()
  })
})

describe('reachedTiltLimit', () => {
  test('tells which limit is reached within the tolerance', () => {
    expect(reachedTiltLimit(-44.5, -45, 45)).toBe('min')
    expect(reachedTiltLimit(-50, -45, 45)).toBe('min')
    expect(reachedTiltLimit(44, -45, 45)).toBe('max')
    expect(reachedTiltLimit(60, -45, 45)).toBe('max')
  })

  test('a tilt away from both limits reaches none', () => {
    expect(reachedTiltLimit(0, -45, 45)).toBeUndefined()
    expect(reachedTiltLimit(-43.9, -45, 45)).toBeUndefined()
    expect(reachedTiltLimit(-42, -45, 45, 2)).toBeUndefined()
    expect(reachedTiltLimit(-43.5, -45, 45, 2)).toBe('min')
  })
})
