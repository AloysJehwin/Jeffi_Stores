import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { NextRequest } from 'next/server'

vi.mock('@controller/lib/team-access/dev-credentials/devices', () => ({
  startLogin: vi.fn(async () => ({ device_code: 'd', user_code: 'BCDF-GHJK', expires_in: 600, interval: 5 })),
  pollLogin: vi.fn(async () => ({ status: 'pending' })),
  authenticateDevice: vi.fn(async () => ({ userId: 'u1', email: 'a@x.test', role: 'developer', tokenId: 't1', machine: 'laptop', expiresAt: 'e', maxExpiresAt: 'm' })),
  countBundle: vi.fn(async () => {}),
  renewDevice: vi.fn(async () => ({ expires_at: 'e2', max_expires_at: 'm' })),
  revokeDevice: vi.fn(async () => ({ revoked: true })),
}))
vi.mock('@controller/lib/team-access/dev-credentials/catalog', () => ({ bundle: vi.fn(async () => ({ sets: { app: { A: 'v' } }, warnings: [] })) }))

import * as start from '@controller/app/api/(public)/dev-cli/start/route'
import * as poll from '@controller/app/api/(public)/dev-cli/poll/route'
import * as bundleRoute from '@controller/app/api/(public)/dev-cli/bundle/route'
import * as renew from '@controller/app/api/(public)/dev-cli/renew/route'
import * as logout from '@controller/app/api/(public)/dev-cli/logout/route'
import { authenticateDevice, countBundle, pollLogin, revokeDevice, startLogin } from '@controller/lib/team-access/dev-credentials/devices'
import { bundle } from '@controller/lib/team-access/dev-credentials/catalog'
import { TeamError } from '@controller/lib/team-access/errors'

const post = (path: string, body: unknown = {}, headers: Record<string, string> = {}) =>
  new NextRequest(`http://certificate.localhost/api/dev-cli/${path}`, {
    method: 'POST',
    body: typeof body === 'string' ? body : JSON.stringify(body),
    headers: { 'content-type': 'application/json', 'x-forwarded-for': '203.0.113.9', ...headers },
  })

beforeEach(() => vi.stubEnv('TEAM_DEV_CREDENTIALS', 'on'))
afterEach(() => vi.unstubAllEnvs())

describe('terminal API', () => {
  it.each([
    ['start', start],
    ['poll', poll],
    ['bundle', bundleRoute],
    ['renew', renew],
    ['logout', logout],
  ])('%s answers 503 while dev credentials are off', async (path, route) => {
    vi.stubEnv('TEAM_DEV_CREDENTIALS', '')
    const res = await route.POST(post(path))
    expect(res.status).toBe(503)
    expect(bundle).not.toHaveBeenCalled()
    expect(startLogin).not.toHaveBeenCalled()
  })

  it('starts a sign-in with the caller address and never caches', async () => {
    const res = await start.POST(post('start', { publicKey: 'k', machine: 'laptop', os: 'Darwin' }))
    expect(res.headers.get('cache-control')).toBe('no-store')
    expect(startLogin).toHaveBeenCalledWith({ publicKey: 'k', machine: 'laptop', os: 'Darwin', ip: '203.0.113.9' })
    expect(await res.json()).toMatchObject({ user_code: 'BCDF-GHJK' })
  })

  it('hands the poll its signature', async () => {
    await poll.POST(post('poll', { device_code: 'abc' }, { 'x-jeffi-timestamp': '1', 'x-jeffi-signature': 'sig' }))
    expect(pollLogin).toHaveBeenCalledWith('abc', { method: 'POST', path: '/api/dev-cli/poll', body: '{"device_code":"abc"}', timestamp: '1', signature: 'sig' })
  })

  it('serves the app set by default to a signed-in terminal', async () => {
    const res = await bundleRoute.POST(post('bundle', {}, { authorization: 'Bearer t' }))
    expect(countBundle).toHaveBeenCalledWith('t1')
    expect(bundle).toHaveBeenCalledWith(expect.objectContaining({ userId: 'u1' }), ['app'], expect.objectContaining({ tokenId: 't1', machine: 'laptop', ip: '203.0.113.9' }))
    expect(await res.json()).toEqual({ sets: { app: { A: 'v' } }, warnings: [], expires_at: 'e', max_expires_at: 'm' })
  })

  it.each([[['production']], [['app', 'jeffi/production']], [['__proto__']]])('refuses a set that is not a dev set %s', async (sets) => {
    expect((await bundleRoute.POST(post('bundle', { sets }))).status).toBe(400)
    expect(bundle).not.toHaveBeenCalled()
  })

  it('gives nothing to a terminal that is not signed in', async () => {
    vi.mocked(authenticateDevice).mockRejectedValueOnce(new TeamError(401, 'This terminal is not signed in.'))
    const res = await bundleRoute.POST(post('bundle'))
    expect(res.status).toBe(401)
    expect(bundle).not.toHaveBeenCalled()
  })

  it('renews and signs out only its own token', async () => {
    expect(await (await renew.POST(post('renew'))).json()).toEqual({ expires_at: 'e2', max_expires_at: 'm' })
    await logout.POST(post('logout'))
    expect(revokeDevice).toHaveBeenCalledWith(expect.objectContaining({ userId: 'u1' }), 't1', 'u1', expect.anything())
  })

  it('refuses oversized and non-JSON bodies', async () => {
    expect((await start.POST(post('start', 'x'.repeat(5000)))).status).toBe(413)
    expect((await start.POST(post('start', '{nope'))).status).toBe(400)
    expect(startLogin).not.toHaveBeenCalled()
  })
})
