import { afterEach, expect, test, vi } from 'vitest'

import { fetchAuthenticatedUser, refreshAccessToken, requestDeviceAuthorization } from '@/libs/blueos-cloud/auth'

const realFetch = globalThis.fetch

afterEach(() => {
  globalThis.fetch = realFetch
})

// The regression this guards: a stalled Auth0 connection used to leave the login wizard waiting forever, because
// none of these requests carried a timeout signal.
test.each([
  ['requestDeviceAuthorization', () => requestDeviceAuthorization()],
  ['refreshAccessToken', () => refreshAccessToken('refresh-token')],
  ['fetchAuthenticatedUser', () => fetchAuthenticatedUser('access-token')],
])('%s sends its Auth0 request with a timeout signal', async (_name, call) => {
  const fetchMock = vi.fn(async () => new Response('{}', { status: 200 }))
  globalThis.fetch = fetchMock as unknown as typeof fetch

  await call()

  const init = (fetchMock.mock.calls[0] as unknown[])[1] as RequestInit
  expect(init.signal).toBeInstanceOf(AbortSignal)
  expect(init.signal?.aborted).toBe(false)
})
