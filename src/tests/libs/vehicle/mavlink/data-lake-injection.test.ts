import { expect, test, vi } from 'vitest'

import { setDataLakeVariableData } from '@/libs/actions/data-lake'
import type { Package } from '@/libs/connection/m2r/messages/mavlink2rest'
import { injectMavlinkPackageIntoDataLake } from '@/libs/vehicle/mavlink/data-lake-injection'

// The real data lake pulls in the settings manager, which needs a working localStorage the test environment
// does not provide, so the injected variables are read back from what the injection tried to write.
vi.mock('@/libs/actions/data-lake', () => ({
  createDataLakeVariable: vi.fn(),
  getDataLakeVariableInfo: vi.fn(),
  setDataLakeVariableData: vi.fn(),
}))

// Mapping the vehicle type imports the vehicle base class, whose name generator reads the interface language
// from i18n at import time, and i18n reaches the settings manager.
vi.mock('@/libs/settings-management', () => ({
  settingsManager: { getKeyValue: () => undefined, setKeyValue: () => undefined, registerListener: () => undefined },
}))

const variables = (): Map<string, string | number> =>
  new Map(vi.mocked(setDataLakeVariableData).mock.calls as [string, string | number][])

const mavlinkPackage = (systemId: number | undefined, message: Record<string, unknown>): Package =>
  ({ header: { system_id: systemId, component_id: 1, sequence: 0 }, message } as unknown as Package)

test('Variables are named after the system and component the package came from', () => {
  injectMavlinkPackageIntoDataLake(mavlinkPackage(3, { type: 'ATTITUDE', roll: 0.5 }))

  expect(variables().get('/mavlink/3/1/ATTITUDE/roll')).toBe(0.5)
  expect(variables().has('ATTITUDE/roll')).toBe(false)
})

test('Legacy unprefixed variables are created only for the system that asked for them', () => {
  injectMavlinkPackageIntoDataLake(mavlinkPackage(1, { type: 'VFR_HUD', alt: 10 }), 1)
  expect(variables().get('VFR_HUD/alt')).toBe(10)

  injectMavlinkPackageIntoDataLake(mavlinkPackage(2, { type: 'VFR_HUD', alt: 20 }), 1)
  expect(variables().get('VFR_HUD/alt')).toBe(10)
})

test('A name the remote endpoint chose is not turned into a variable when it could be read as code', () => {
  const name = 'depth}}+(globalThis.pwned=true)+{{/mavlink/42/1/NAMED_VALUE_FLOAT/depth'
  injectMavlinkPackageIntoDataLake(mavlinkPackage(42, { type: 'NAMED_VALUE_FLOAT', name: [...name], value: 1 }))
  injectMavlinkPackageIntoDataLake(mavlinkPackage(42, { type: 'ATTITUDE ', roll: 0.5 }))

  expect([...variables().keys()].filter((id) => /[{}\s]/.test(id))).toEqual([])
  expect(variables().get('/mavlink/42/1/NAMED_VALUE_FLOAT/depth')).toBe(undefined)
})

test('A package with no system id does not create legacy variables while they are disabled', () => {
  injectMavlinkPackageIntoDataLake(mavlinkPackage(undefined, { type: 'AHRS2', altitude: 5 }))

  expect(variables().has('AHRS2/altitude')).toBe(false)
})

test('Each vehicle gets its own info variables, keyed by system ID', () => {
  vi.mocked(setDataLakeVariableData).mockClear()
  const heartbeat = (armed: boolean): Record<string, unknown> => ({
    type: 'HEARTBEAT',
    autopilot: { type: 'MAV_AUTOPILOT_ARDUPILOTMEGA' },
    mavtype: { type: 'MAV_TYPE_SUBMARINE' },
    base_mode: { bits: armed ? 128 : 0 },
  })
  injectMavlinkPackageIntoDataLake(mavlinkPackage(1, heartbeat(true)))
  injectMavlinkPackageIntoDataLake(mavlinkPackage(2, { ...heartbeat(false), mavtype: { type: 'MAV_TYPE_GENERIC' } }))
  injectMavlinkPackageIntoDataLake(mavlinkPackage(2, { type: 'AUTOPILOT_VERSION', flight_sw_version: 0x04050700 }))

  expect(variables().get('vehicle/1/type')).toBe('sub')
  expect(variables().get('vehicle/1/firmware_type')).toBe('ArduPilot')
  expect(variables().get('vehicle/1/armed')).toBe(true)
  expect(variables().get('vehicle/2/type')).toBe('Unknown')
  expect(variables().get('vehicle/2/armed')).toBe(false)
  expect(variables().get('vehicle/2/firmware_version')).toBe('4.5.7')
  expect(variables().has('vehicle/1/firmware_version')).toBe(false)
})

test('Info variables only come from the autopilot component', () => {
  vi.mocked(setDataLakeVariableData).mockClear()
  const gimbalHeartbeat = { header: { system_id: 1, component_id: 154, sequence: 0 }, message: { type: 'HEARTBEAT' } }
  injectMavlinkPackageIntoDataLake(gimbalHeartbeat as unknown as Package)

  expect([...variables().keys()].some((id) => id.startsWith('vehicle/'))).toBe(false)
})

test('Non-autopilot heartbeats and missing system IDs do not create vehicle info variables', () => {
  vi.mocked(setDataLakeVariableData).mockClear()
  injectMavlinkPackageIntoDataLake(
    mavlinkPackage(255, {
      type: 'HEARTBEAT',
      autopilot: { type: 'MAV_AUTOPILOT_INVALID' },
      mavtype: { type: 'MAV_TYPE_ONBOARD_CONTROLLER' },
      base_mode: { bits: 0 },
    })
  )
  injectMavlinkPackageIntoDataLake(
    mavlinkPackage(254, {
      type: 'HEARTBEAT',
      autopilot: { type: 'MAV_AUTOPILOT_ARDUPILOTMEGA' },
      mavtype: { type: 'MAV_TYPE_GCS' },
      base_mode: { bits: 0 },
    })
  )
  injectMavlinkPackageIntoDataLake(
    mavlinkPackage(undefined, {
      type: 'HEARTBEAT',
      autopilot: { type: 'MAV_AUTOPILOT_ARDUPILOTMEGA' },
      mavtype: { type: 'MAV_TYPE_SUBMARINE' },
      base_mode: { bits: 0 },
    })
  )

  expect([...variables().keys()].some((id) => id.startsWith('vehicle/'))).toBe(false)
})

test('Inherited object keys fall back to Unknown and legacy vehicle/* mirrors only the requested system', () => {
  vi.mocked(setDataLakeVariableData).mockClear()
  injectMavlinkPackageIntoDataLake(
    mavlinkPackage(1, {
      type: 'HEARTBEAT',
      autopilot: { type: 'constructor' },
      mavtype: { type: 'toString' },
      base_mode: { bits: 128 },
    }),
    1
  )
  injectMavlinkPackageIntoDataLake(
    mavlinkPackage(2, {
      type: 'HEARTBEAT',
      autopilot: { type: 'MAV_AUTOPILOT_PX4' },
      mavtype: { type: 'MAV_TYPE_SUBMARINE' },
      base_mode: { bits: 0 },
    }),
    1
  )

  expect(variables().get('vehicle/1/firmware_type')).toBe('Unknown')
  expect(variables().get('vehicle/1/type')).toBe('Unknown')
  expect(variables().get('vehicle/firmware_type')).toBe('Unknown')
  expect(variables().get('vehicle/type')).toBe('Unknown')
  expect(variables().get('vehicle/armed')).toBe(true)
})
