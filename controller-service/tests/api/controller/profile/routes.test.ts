import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest, NextResponse } from 'next/server'

const h = vi.hoisted(() => ({ session: { userId: 'u1', email: 'a@x.test', role: 'viewer', sessionId: 'cur' } as any }))
vi.mock('@/lib/controller-auth/gate', () => ({
  CONTROLLER_SID: 'controller_sid',
  requireController: vi.fn(async () => h.session ?? NextResponse.json({ error: 'Sign in' }, { status: 401 })),
}))
vi.mock('@/lib/controller-auth/sessions', () => ({
  listControllerSessions: vi.fn(async () => [{ id: 'cur' }, { id: 'other' }]),
  revokeAllControllerSessions: vi.fn(async () => 1),
  revokeControllerSessionById: vi.fn(async (_u: string, id: string) => id !== 'missing'),
}))
vi.mock('@controller/lib/team-access/profile', () => ({
  audit: vi.fn(),
  profileOverview: vi.fn(async () => ({ user: { id: 'u1' } })),
  renameSelf: vi.fn(async (_r: unknown, _s: unknown, name: string) => ({ ok: true, name })),
  setGithubLoginSelf: vi.fn(async (_r: unknown, _s: unknown, githubLogin: string) => ({ ok: true, githubLogin })),
  addPasskey: vi.fn(async () => ({ challengeId: 'c', options: {} })),
  renamePasskey: vi.fn(async () => ({ ok: true })),
  removePasskey: vi.fn(async () => ({ ok: true })),
  setUpTotp: vi.fn(async () => ({ secret: 'S' })),
  removeTotp: vi.fn(async () => ({ ok: true })),
  newRecoveryCodes: vi.fn(async () => ({ recovery_codes: ['A'] })),
}))

import * as profile from '@controller/app/api/(controller)/controller/profile/route'
import * as passkeys from '@controller/app/api/(controller)/controller/profile/passkeys/route'
import * as passkey from '@controller/app/api/(controller)/controller/profile/passkeys/[id]/route'
import * as totp from '@controller/app/api/(controller)/controller/profile/totp/route'
import * as recovery from '@controller/app/api/(controller)/controller/profile/recovery-codes/route'
import * as sessions from '@controller/app/api/(controller)/controller/profile/sessions/route'
import * as oneSession from '@controller/app/api/(controller)/controller/profile/sessions/[id]/route'
import { revokeAllControllerSessions } from '@/lib/controller-auth/sessions'
import { removePasskey } from '@controller/lib/team-access/profile'

const req = (path: string, method = 'GET', body?: unknown) =>
  new NextRequest(`http://controller.localhost/api/controller/profile${path}`, { method, ...(body ? { body: JSON.stringify(body), headers: { 'content-type': 'application/json' } } : {}) })
const p = (id: string) => ({ params: Promise.resolve({ id }) })

beforeEach(() => {
  h.session = { userId: 'u1', email: 'a@x.test', role: 'viewer', sessionId: 'cur' }
})

describe('My profile API', () => {
  it('needs a controller session', async () => {
    h.session = null
    expect((await profile.GET(req(''))).status).toBe(401)
  })

  it('reads and renames the member', async () => {
    expect(await (await profile.GET(req(''))).json()).toEqual({ user: { id: 'u1' } })
    expect(await (await profile.PATCH(req('', 'PATCH', { name: 'New' }))).json()).toEqual({ ok: true, name: 'New' })
  })

  it('sets the GitHub username, alone or with the name', async () => {
    expect(await (await profile.PATCH(req('', 'PATCH', { githubLogin: 'octo-cat' }))).json()).toEqual({ ok: true, githubLogin: 'octo-cat' })
    expect(await (await profile.PATCH(req('', 'PATCH', { name: 'New', githubLogin: '' }))).json()).toEqual({ ok: true, name: 'New', githubLogin: '' })
  })

  it('manages passkeys, the authenticator and recovery codes', async () => {
    expect(await (await passkeys.POST(req('/passkeys', 'POST', {}))).json()).toMatchObject({ challengeId: 'c' })
    expect((await passkey.PATCH(req('/passkeys/p1', 'PATCH', { name: 'Mac' }), p('p1'))).status).toBe(200)
    await passkey.DELETE(req('/passkeys/p1', 'DELETE'), p('p1'))
    expect(vi.mocked(removePasskey).mock.calls[0][2]).toBe('p1')
    expect(await (await totp.POST(req('/totp', 'POST', {}))).json()).toEqual({ secret: 'S' })
    expect((await totp.DELETE(req('/totp', 'DELETE'))).status).toBe(200)
    expect(await (await recovery.POST(req('/recovery-codes', 'POST'))).json()).toEqual({ recovery_codes: ['A'] })
  })

  it('lists sessions and signs out the others, or everywhere', async () => {
    expect(await (await sessions.GET(req('/sessions'))).json()).toEqual({ sessions: [{ id: 'cur', current: true }, { id: 'other', current: false }] })
    const others = await sessions.DELETE(req('/sessions', 'DELETE', {}))
    expect(vi.mocked(revokeAllControllerSessions).mock.calls[0]).toEqual(['u1', 'signed_out_everywhere', 'cur'])
    expect(others.headers.get('set-cookie') || '').not.toContain('controller_sid=;')
    const all = await sessions.DELETE(req('/sessions', 'DELETE', { includeThis: true }))
    expect(vi.mocked(revokeAllControllerSessions).mock.calls[1]).toEqual(['u1', 'signed_out_everywhere', null])
    expect(await all.json()).toMatchObject({ signedOut: true })
    expect(all.headers.get('set-cookie') || '').toContain('controller_sid=')
  })

  it('signs one session out', async () => {
    expect(await (await oneSession.DELETE(req('/sessions/other', 'DELETE'), p('other'))).json()).toEqual({ ok: true, signedOut: false })
    expect(await (await oneSession.DELETE(req('/sessions/cur', 'DELETE'), p('cur'))).json()).toEqual({ ok: true, signedOut: true })
    expect((await oneSession.DELETE(req('/sessions/missing', 'DELETE'), p('missing'))).status).toBe(404)
  })
})
