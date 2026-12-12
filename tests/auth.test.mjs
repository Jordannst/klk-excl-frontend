import assert from 'node:assert/strict'
import test from 'node:test'
import { endSession, fetchSession, hasPendingLogout, loginFailure, resetRateLimit } from '../lib/auth-session.ts'

test('password reset uses the remaining wait from either limiter without guessing a deadline', () => {
  for (const [header, duration] of [['900', '15 menit'], ['60', '1 menit'], ['71', '1 menit 11 detik'], ['8', '8 detik']]) {
    const { message, waitSeconds } = resetRateLimit(header)
    assert.equal(waitSeconds, Number(header))
    assert.equal(message, `Permintaan reset password sedang dibatasi. Tunggu ${duration} sebelum mencoba lagi.`)
  }
  for (const header of [null, '', '0', '-1', '1.5', 'invalid', '9999999999']) {
    const { message, waitSeconds } = resetRateLimit(header)
    assert.equal(waitSeconds, 0)
    assert.match(message, /Tunggu beberapa menit/)
  }
})

test('session checks retry /me once on transient failures and only refresh on 401', async (t) => {
  const me = 'GET /api/auth/me'
  const refresh = 'POST /api/auth/refresh'
  const requests = []
  const statuses = []
  const request = t.mock.method(globalThis, 'fetch', async (url, options) => {
    requests.push(`${options.method ?? 'GET'} ${url}`)
    const status = statuses.shift()
    if (!status) throw new TypeError('offline')
    return new Response(null, { status })
  })
  for (const [replies, expected, status] of [
    [[503, 200], [me, me], 200],
    [[null, 200], [me, me], 200],
    [[502, 503], [me, me], 503],
    [[null, null], [me, me], undefined],
    [[403], [me], 403],
    [[401, 200, 200], [me, refresh, me], 200],
    [[401, 200, 401], [me, refresh, me], 401],
    [[401, 503], [me, refresh], 401],
    [[503, 401, 200, 503], [me, me, refresh, me], 503],
    [[401, 200, 503, 200], [me, refresh, me, me], 200],
  ]) {
    statuses.push(...replies)
    const result = await fetchSession('', () => true)
    assert.equal(result?.status, status)
    assert.deepEqual(requests.splice(0), expected)
  }

  statuses.push(503)
  await fetchSession('', () => requests.length === 0)
  assert.deepEqual(requests, [me])
  for (const call of request.mock.calls) assert.equal(call.arguments[1].credentials, 'include')
})

test('only credential failures report attempts and only server locks set a deadline', async () => {
  const lockedUntil = new Date(Date.now() + 30 * 60_000).toISOString()
  const response = (status) => Response.json({ attemptsRemaining: 7, lockedUntil }, { status })
  const denied = await loginFailure(response(401))
  assert.equal(denied.attemptsRemaining, 7)
  assert.equal(denied.lockedUntil, undefined)
  const locked = await loginFailure(response(423))
  assert.equal(locked.lockedUntil, Date.parse(lockedUntil))
  assert.equal((await loginFailure(Response.json({}, { status: 423 }))).lockedUntil, undefined)
  for (const status of [503, 503, 503, 429]) {
    const unavailable = await loginFailure(response(status))
    assert.equal(unavailable.success, false)
    assert.equal(unavailable.attemptsRemaining, undefined)
    assert.equal(unavailable.lockedUntil, undefined)
    assert.notEqual(unavailable.error, denied.error)
  }
  const unavailable = await loginFailure(new Response('Bad gateway', { status: 502 }))
  assert.equal(unavailable.status, 502)
})

test('a failed logout stays pending across attempts until the server confirms success', async (t) => {
  const stored = new Map()
  const original = Object.getOwnPropertyDescriptor(globalThis, 'localStorage')
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: {
      getItem: key => stored.get(key),
      setItem: (key, value) => stored.set(key, value),
      removeItem: key => stored.delete(key),
    },
  })
  t.after(() => {
    if (original) Object.defineProperty(globalThis, 'localStorage', original)
    else delete globalThis.localStorage
  })
  const responses = [new Response(null, { status: 503 }), null, new Response(null, { status: 200 })]
  const request = t.mock.method(globalThis, 'fetch', async (_url, options) => {
    assert.equal(hasPendingLogout(), true)
    assert.equal(options.credentials, 'include')
    assert.equal(options.method, 'POST')
    const response = responses.shift()
    if (!response) throw new Error('offline')
    return response
  })
  assert.equal(hasPendingLogout(), false)
  for (const expected of [false, false, true]) {
    assert.equal(await endSession('/api/auth/logout'), expected)
    assert.equal(hasPendingLogout(), !expected)
  }
  assert.equal(request.mock.callCount(), 3)
  assert.equal(stored.size, 0)
})
