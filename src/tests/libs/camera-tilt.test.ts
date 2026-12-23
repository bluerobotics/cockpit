import { describe, expect, test } from 'vitest'

import {
  CameraTiltFrame,
  cameraTiltRelativeToVehicle,
  CameraTiltSource,
  mountTiltLimits,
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

  test('only the limits that are set are checked', () => {
    expect(reachedTiltLimit(-90, undefined, 45)).toBeUndefined()
    expect(reachedTiltLimit(60, undefined, 45)).toBe('max')
    expect(reachedTiltLimit(90, -45, undefined)).toBeUndefined()
    expect(reachedTiltLimit(-50, -45, undefined)).toBe('min')
    expect(reachedTiltLimit(0, undefined, undefined)).toBeUndefined()
  })
})

describe('mountTiltLimits', () => {
  test('a value that is not a finite number means no limit', () => {
    for (const unset of ['', null, undefined, NaN, Infinity, '30']) {
      expect(mountTiltLimits(unset, 45)).toEqual({ min: undefined, max: 45 })
      expect(mountTiltLimits(-45, unset)).toEqual({ min: -45, max: undefined })
    }
    expect(mountTiltLimits('', null)).toEqual({ min: undefined, max: undefined })
  })

  test('zero is a real limit', () => {
    expect(mountTiltLimits(0, 45)).toEqual({ min: 0, max: 45 })
    expect(mountTiltLimits(-45, 0)).toEqual({ min: -45, max: 0 })
  })

  test('limits entered the wrong way round are swapped', () => {
    expect(mountTiltLimits(45, -45)).toEqual({ min: -45, max: 45 })
    expect(mountTiltLimits(-45, 45)).toEqual({ min: -45, max: 45 })
  })
})
