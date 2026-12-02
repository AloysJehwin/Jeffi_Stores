import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest } from 'next/server'

const { ok } = vi.hoisted(() => ({ ok: (tag: string) => vi.fn(async () => Response.json({ tag })) }))
vi.mock('@/lib/controller-auth/login', () => ({
  emailStart: ok('email-start'),
  emailVerify: ok('email-verify'),
  googleIdentity: ok('google'),
  verifyCode: ok('verify'),
  verifyPasskey: ok('verify-passkey'),
  onboardingState: ok('onboarding'),
  onboardingName: ok('onboarding-name'),
  onboardingPasskey: ok('onboarding-passkey'),
  onboardingTotp: ok('onboarding-totp'),
  onboardingRecovery: ok('onboarding-recovery'),
  onboardingTerms: ok('onboarding-terms'),
  stepUpChallenge: ok('step-up-challenge'),
  stepUpVerify: ok('step-up-verify'),
}))
vi.mock('@/lib/controller-auth/gate', () => ({ controllerSessionOf: vi.fn() }))
vi.mock('@controller/lib/team-access/provisioning/reconcile', () => ({ reconcileNewlyActive: vi.fn() }))

import { GET, POST } from '@controller/app/api/(controller)/controller/auth/[action]/route'
import { controllerSessionOf } from '@/lib/controller-auth/gate'
import { emailStart, onboardingTerms, stepUpVerify } from '@/lib/controller-auth/login'
import { reconcileNewlyActive } from '@controller/lib/team-access/provisioning/reconcile'

const post = (action: string, body: unknown = {}) =>
  POST(new NextRequest(`http://controller.localhost/api/controller/auth/${action}`, { method: 'POST', body: JSON.stringify(body), headers: { 'content-type': 'application/json' } }), {
    params: Promise.resolve({ action }),
  })
const get = (action: string) => GET(new NextRequest(`http://controller.localhost/api/controller/auth/${action}`), { params: Promise.resolve({ action }) })
const session = { userId: 'u1', sessionId: 's1', email: 'u@x.test', role: 'developer', deadlineAt: 'd' }

beforeEach(() => vi.mocked(controllerSessionOf).mockReset())

describe('controller sign-in route', () => {
  it.each(['email-start', 'email-verify', 'google', 'verify', 'verify-passkey', 'onboarding', 'onboarding-name', 'onboarding-passkey', 'onboarding-totp', 'onboarding-recovery', 'onboarding-terms'])(
    'sends %s to the controller sign-in',
    async action => {
      expect(await (await post(action, { a: 1 })).json()).toEqual({ tag: action })
    }
  )

  it('gives a newly active member their role’s access once onboarding finishes', async () => {
    vi.mocked(reconcileNewlyActive).mockClear()
    await post('onboarding-name', { name: 'A' })
    expect(reconcileNewlyActive).not.toHaveBeenCalled()
    vi.mocked(onboardingTerms).mockResolvedValueOnce(Response.json({ error: 'Accept the terms to finish.' }, { status: 400 }) as never)
    await post('onboarding-terms', { accept: false })
    expect(reconcileNewlyActive).not.toHaveBeenCalled()
    await post('onboarding-terms', { accept: true })
    expect(reconcileNewlyActive).toHaveBeenCalledTimes(1)
  })

  it('no longer has a passkey-only sign-in', async () => {
    expect((await post('passkey', {})).status).toBe(404)
  })

  it('passes the body through and answers 404 for anything else', async () => {
    await post('email-start', { email: 'x@y.test' })
    expect(vi.mocked(emailStart).mock.calls[0][1]).toEqual({ email: 'x@y.test' })
    expect((await post('reset-everything')).status).toBe(404)
    expect((await get('nope')).status).toBe(404)
  })

  it('needs a controller session for step-ups', async () => {
    expect((await post('step-up', { method: 'totp' })).status).toBe(401)
    expect((await get('step-up')).status).toBe(401)
    vi.mocked(controllerSessionOf).mockResolvedValue(session as never)
    expect(await (await post('step-up', { method: 'totp', code: '1' })).json()).toEqual({ tag: 'step-up-verify' })
    expect(vi.mocked(stepUpVerify).mock.calls[0][1]).toBe(session)
    expect(await (await get('step-up')).json()).toEqual({ tag: 'step-up-challenge' })
  })

  it('reports the session deadline without counting as activity', async () => {
    expect((await get('session')).status).toBe(401)
    vi.mocked(controllerSessionOf).mockResolvedValue(session as never)
    expect(await (await get('session')).json()).toEqual({ deadlineAt: 'd', role: 'developer' })
    expect(vi.mocked(controllerSessionOf).mock.calls.at(-1)?.[1]).toEqual({ touch: false })
  })

  it('answers 500 when a step throws', async () => {
    vi.mocked(emailStart).mockRejectedValueOnce(new Error('boom'))
    expect((await post('email-start')).status).toBe(500)
  })
})
