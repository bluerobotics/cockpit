import { afterEach, expect, test, vi } from 'vitest'

import {
  fetchAuthenticatedUser,
  pollForDeviceAuthorizationToken,
  refreshAccessToken,
  RefreshTokenRejected,
  requestDeviceAuthorization,
} from '@/libs/blueos-cloud/auth'

const realFetch = globalThis.fetch

afterEach(() => {
  globalThis.fetch = realFetch
  vi.restoreAllMocks()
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

// Backoff and poll waits fire immediately, so the tests do not sit through them.
const instantTimers = (): void => {
  vi.spyOn(globalThis, 'setTimeout').mockImplementation(((fn: () => void) => {
    fn()
    return 0
  }) as unknown as typeof setTimeout)
}
const timeoutError = (): DOMException => new DOMException('The operation timed out.', 'TimeoutError')
const tokenBody = { access_token: 'a', refresh_token: 'r', expires_in: 3600 }

test('refreshAccessToken retries a request that timed out', async () => {
  instantTimers()
  const fetchMock = vi
    .fn()
    .mockRejectedValueOnce(timeoutError())
    .mockResolvedValueOnce(new Response(JSON.stringify(tokenBody), { status: 200 }))
  globalThis.fetch = fetchMock as unknown as typeof fetch

  const pending = refreshAccessToken('refresh-token')

  expect((await pending).accessToken).toBe('a')
  expect(fetchMock).toHaveBeenCalledTimes(2)
})

test('refreshAccessToken gives up with the timeout after the last attempt', async () => {
  instantTimers()
  const fetchMock = vi.fn().mockRejectedValue(timeoutError())
  globalThis.fetch = fetchMock as unknown as typeof fetch

  const pending = refreshAccessToken('refresh-token')
  await expect(pending).rejects.toMatchObject({ name: 'TimeoutError' })
  expect(fetchMock).toHaveBeenCalledTimes(3)
})

test('refreshAccessToken does not retry an answer from Auth0', async () => {
  const fetchMock = vi.fn(async () => new Response('{"error":"invalid_grant"}', { status: 403 }))
  globalThis.fetch = fetchMock as unknown as typeof fetch

  await expect(refreshAccessToken('refresh-token')).rejects.toBeInstanceOf(RefreshTokenRejected)
  expect(fetchMock).toHaveBeenCalledTimes(1)
})

test('refreshAccessToken reports a server error without flagging the token as rejected', async () => {
  const fetchMock = vi.fn(async () => new Response('oops', { status: 503 }))
  globalThis.fetch = fetchMock as unknown as typeof fetch

  const error = await refreshAccessToken('refresh-token').catch((e) => e)
  expect(error).toBeInstanceOf(Error)
  expect(error).not.toBeInstanceOf(RefreshTokenRejected)
})

test('pollForDeviceAuthorizationToken keeps polling after a poll request times out', async () => {
  instantTimers()
  const fetchMock = vi
    .fn()
    .mockRejectedValueOnce(timeoutError())
    .mockResolvedValueOnce(new Response(JSON.stringify(tokenBody), { status: 200 }))
  globalThis.fetch = fetchMock as unknown as typeof fetch

  const pending = pollForDeviceAuthorizationToken({
    device_code: 'd',
    user_code: 'u',
    verification_uri: 'https://example.com',
    verification_uri_complete: 'https://example.com?c=u',
    expires_in: 600,
    interval: 5,
  })

  expect((await pending).accessToken).toBe('a')
  expect(fetchMock).toHaveBeenCalledTimes(2)
})
