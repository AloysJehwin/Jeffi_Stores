import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

const h = vi.hoisted(() => {
  const kv = new Map<string, string>()
  const users = new Map<string, any>()
  const sent: { email: string; code: string }[] = []
  return { kv, users, sent }
})

vi.mock('@/lib/shared/redis', () => ({
  default: {
    get: async (k: string) => h.kv.get(k) ?? null,
    set: async (k: string, v: string) => (h.kv.set(k, v), 'OK'),
    del: async (k: string) => (h.kv.delete(k) ? 1 : 0),
    getdel: async (k: string) => {
      const v = h.kv.get(k) ?? null
      h.kv.delete(k)
      return v
    },
    incr: async (k: string) => {
      const n = Number(h.kv.get(k) || 0) + 1
      h.kv.set(k, String(n))
      return n
    },
    ttl: async () => 600,
  },
}))
vi.mock('@/lib/shared/google-verify', () => ({ verifyGoogle: vi.fn() }))
vi.mock('@/lib/shared/db', () => ({ query: vi.fn(), queryOne: vi.fn(), queryMany: vi.fn() }))
vi.mock('@/lib/controller-auth/emails', () => ({ CONTROLLER_BRAND: 'Jeffi Controller', sendControllerCode: vi.fn(async (email: string, code: string) => void h.sent.push({ email, code })) }))
vi.mock('@/lib/controller-auth/audit', () => ({ controllerAudit: vi.fn() }))
vi.mock('@/lib/controller-auth/cert-gate', () => ({ controllerCertGate: vi.fn(async (_u: unknown, c: { cn: string; serial: string }) => ({ ok: true, cn: c.cn || null, serial: c.serial || null })) }))
vi.mock('@/lib/auth/session-signals-request', () => ({ extractSessionSignals: () => ({}) }))
vi.mock('qrcode', () => ({ default: { toDataURL: async () => 'data:image/png;base64,QR' } }))
vi.mock('@/lib/auth/mfa', () => ({
  generateTotpSecret: async () => 'SECRET',
  buildOtpauthUrl: async () => 'otpauth://totp/x',
  verifyTotp: async (secret: string, code: string) => secret === 'SECRET' && code === '246810',
  encryptSecret: (s: string) => `enc:${s}`,
  decryptSecret: (s: string) => s.replace(/^enc:/, ''),
  generateRecoveryCodes: () => [{ plain: 'AAAAA-BBBBB', hash: 'h1' }],
  hashRecoveryCode: (p: string) => (p === 'AAAAA-BBBBB' ? 'h1' : 'nope'),
}))
vi.mock('@/lib/controller-auth/sessions', () => ({
  CONTROLLER_SESSION_TTL_S: 43200,
  createControllerSession: vi.fn(async () => ({ sid: 'f'.repeat(64), id: 'sess-1', expiresAt: new Date().toISOString() })),
  markControllerStepUp: vi.fn(),
}))
vi.mock('@/lib/auth/passkeys', () => ({
  controllerRelyingParty: () => ({ rpID: 'controller.localhost', origin: 'http://controller.localhost', rpName: 'Jeffi Controller' }),
  controllerPasskeys: {
    count: vi.fn(async (id: string) => h.users.get(id)?.passkeys ?? 0),
    authenticationOptions: vi.fn(async () => ({ challengeId: 'c1', options: { challenge: 'x' } })),
    verifyAuthentication: vi.fn(),
    registrationOptions: vi.fn(async () => ({ challengeId: 'r1', options: { challenge: 'y' } })),
    verifyRegistration: vi.fn(async (a: { userId: string }) => {
      h.users.get(a.userId).passkeys++
      return { ok: true, id: 'pk1', name: 'Mac' }
    }),
  },
}))
vi.mock('@/lib/controller-auth/users', async () => {
  const actual = await vi.importActual<typeof import('@/lib/controller-auth/users')>('@/lib/controller-auth/users')
  const get = (id: string) => (h.users.has(id) ? { ...h.users.get(id) } : null)
  const byEmail = (e: string) => [...h.users.values()].find(u => u.email === e.toLowerCase()) ?? null
  const set = (id: string, patch: object) => Object.assign(h.users.get(id), patch)
  return {
    ...actual,
    getControllerUser: async (id: string) => get(id),
    getControllerUserByEmail: async (e: string) => byEmail(e) && get(byEmail(e).id),
    ensureBootstrapUser: async (e: string) => {
      if (!byEmail(e) && e === 'owner@jeffi.test') h.users.set('owner', mk({ id: 'owner', email: e, role: 'administrator', owner: true, invite_expires_at: null }))
      return byEmail(e) ? get(byEmail(e).id) : null
    },
    getControllerUserByInvite: async (t: string) => (t === 'invite-token-abcdefghijkl' ? get('dev') : null),
    markEmailVerified: async (id: string) => set(id, { email_verified_at: 'now', status: h.users.get(id).status === 'invited' ? 'onboarding' : h.users.get(id).status }),
    setName: async (id: string, name: string) => set(id, { name }),
    getTotpSecretEnc: async (id: string) => h.users.get(id)?.secret ?? null,
    saveTotp: async (id: string, enc: string | null) => set(id, { secret: enc, totp: !!enc, totp_step_at: 'now' }),
    skipTotpStep: async (id: string) => set(id, { totp_step_at: 'now' }),
    replaceRecoveryCodes: async (id: string, codes: { plain: string }[]) => (set(id, { recovery_remaining: codes.length }), codes.map(c => c.plain)),
    markRecoveryCodesSaved: async (id: string) => set(id, { recovery_codes_at: 'now' }),
    consumeRecoveryCode: async (id: string, hash: string) => hash === 'h1' && h.users.get(id).recovery_remaining > 0 && (set(id, { recovery_remaining: h.users.get(id).recovery_remaining - 1 }), true),
    completeOnboarding: async (id: string) => set(id, { terms_accepted_at: 'now', status: 'active', onboarded_at: 'now' }),
  }
})

function mk(over: Record<string, unknown>) {
  return {
    name: null,
    role: 'developer',
    status: 'invited',
    invite_expires_at: new Date(Date.now() + 86_400_000).toISOString(),
    access_expires_at: null,
    email_verified_at: null,
    totp_step_at: null,
    recovery_codes_at: null,
    terms_accepted_at: null,
    passkeys: 0,
    recovery_remaining: 0,
    totp: false,
    owner: false,
    ...over,
  }
}

import * as login from '@/lib/controller-auth/login'
import { controllerPasskeys } from '@/lib/auth/passkeys'
import { createControllerSession, markControllerStepUp } from '@/lib/controller-auth/sessions'
import { controllerAudit } from '@/lib/controller-auth/audit'
import { verifyGoogle } from '@/lib/shared/google-verify'
import { controllerCertGate } from '@/lib/controller-auth/cert-gate'

const req = (headers: Record<string, string> = {}) => new Request('http://controller.localhost/api/controller/auth/x', { method: 'POST', headers: { host: 'controller.localhost', ...headers } })
const body = async (r: Response) => r.json()
const lastCode = () => h.sent[h.sent.length - 1].code

beforeEach(() => {
  h.kv.clear()
  h.users.clear()
  h.sent.length = 0
  vi.clearAllMocks()
  h.users.set('dev', mk({ id: 'dev', email: 'dev@jeffi.test' }))
})
afterEach(() => vi.unstubAllEnvs())

describe('controller sign-in: identity', () => {
  it('refuses an address that is not a member', async () => {
    const r = await login.emailStart(req(), { email: 'stranger@x.test' })
    expect(r.status).toBe(403)
    expect(h.sent).toHaveLength(0)
  })

  it('creates a bootstrap owner on first use and sends them a code', async () => {
    const r = await login.emailStart(req(), { email: 'owner@jeffi.test' })
    expect(r.status).toBe(200)
    expect(await body(r)).toMatchObject({ sent: true, onboarding: true })
    expect(h.users.get('owner').role).toBe('administrator')
    expect(h.sent[0].email).toBe('owner@jeffi.test')
  })

  it('waits between codes', async () => {
    await login.emailStart(req(), { email: 'dev@jeffi.test' })
    expect((await login.emailStart(req(), { email: 'dev@jeffi.test' })).status).toBe(429)
  })

  it('refuses suspended members and expired invitations', async () => {
    h.users.get('dev').status = 'suspended'
    expect((await login.emailStart(req(), { email: 'dev@jeffi.test' })).status).toBe(403)
    Object.assign(h.users.get('dev'), { status: 'invited', invite_expires_at: new Date(Date.now() - 1000).toISOString() })
    expect((await login.emailStart(req(), { email: 'dev@jeffi.test' })).status).toBe(403)
  })

  it('needs a platform certificate in production', async () => {
    vi.stubEnv('NODE_ENV', 'production')
    expect((await login.emailStart(req(), { email: 'dev@jeffi.test' })).status).toBe(403)
    expect((await login.emailStart(req({ 'x-client-cert-serial': '0a1b' }), { email: 'dev@jeffi.test' })).status).toBe(200)
  })

  it('takes the invite link instead of an email', async () => {
    const r = await login.emailStart(req(), { invite: 'invite-token-abcdefghijkl' })
    expect(await body(r)).toMatchObject({ sent: true, to: expect.stringContaining('@jeffi.test') })
  })
})

describe('controller sign-in: certificate gate', () => {
  beforeEach(() => {
    Object.assign(h.users.get('dev'), { status: 'active', email_verified_at: 'x', name: 'Dev', passkeys: 1, totp: true, secret: 'enc:SECRET', recovery_remaining: 1 })
  })

  it('stops sign-in before any ticket when the certificate is not the member’s', async () => {
    vi.mocked(controllerCertGate).mockResolvedValueOnce({ ok: false, status: 403, error: 'This certificate isn’t registered to your account.' })
    const r = await login.emailVerify(req(), { email: 'dev@jeffi.test', code: '000000' })
    expect(r.status).toBe(403)
    expect(await body(r)).toMatchObject({ error: 'This certificate isn’t registered to your account.' })
    expect([...h.kv.keys()].some(k => k.startsWith('ctl:ticket:'))).toBe(false)
  })

  it('refuses Google sign-in the same way', async () => {
    vi.mocked(verifyGoogle).mockResolvedValue({ email: 'dev@jeffi.test' } as never)
    vi.mocked(controllerCertGate).mockResolvedValueOnce({ ok: false, status: 403, error: 'nope' })
    expect((await login.googleIdentity(req(), { accessToken: 't' })).status).toBe(403)
  })

  it('carries the accepted serial through the ticket into the session', async () => {
    const headers = { 'x-client-cert-cn': 'dev@jeffi.test', 'x-client-cert-serial': '0a1b' }
    const step = await body(await login.emailVerify(req(headers), { email: 'dev@jeffi.test', code: '000000' }))
    expect(controllerCertGate).toHaveBeenCalledWith(expect.objectContaining({ email: 'dev@jeffi.test' }), { cn: 'dev@jeffi.test', serial: '0a1b' })
    await login.verifyCode(req(headers), { ticket: step.ticket, code: '246810' })
    expect(createControllerSession).toHaveBeenCalledWith(expect.objectContaining({ certCN: 'dev@jeffi.test', certSerial: '0a1b' }))
  })
})

describe('controller onboarding', () => {
  it('walks an invited member through every step, then signs them in', async () => {
    await login.emailStart(req(), { email: 'dev@jeffi.test' })
    expect((await login.emailVerify(req(), { email: 'dev@jeffi.test', code: '111111' })).status).toBe(401)
    const start = await body(await login.emailVerify(req(), { email: 'dev@jeffi.test', code: lastCode() }))
    expect(start).toMatchObject({ onboarding: true, step: 'name' })
    const ticket = start.ticket

    // Steps can't be skipped.
    expect((await login.onboardingTerms(req(), { ticket, accept: true })).status).toBe(409)

    // The sign-in page needs onboarding + ticket on every step's reply to move on.
    expect(await body(await login.onboardingName(req(), { ticket, name: '  Dev   One ' }))).toMatchObject({ onboarding: true, ticket, step: 'passkey', name: 'Dev One' })
    expect(await body(await login.onboardingPasskey(req(), { ticket }))).toMatchObject({ challengeId: 'r1' })
    expect(await body(await login.onboardingPasskey(req(), { ticket, challengeId: 'r1', response: {}, name: 'Mac' }))).toMatchObject({ step: 'totp' })
    expect(await body(await login.onboardingTotp(req(), { ticket }))).toMatchObject({ secret: 'SECRET', qr_data_url: expect.stringContaining('data:') })
    expect((await login.onboardingTotp(req(), { ticket, code: '000001' })).status).toBe(400)
    expect(await body(await login.onboardingTotp(req(), { ticket, code: '246810' }))).toMatchObject({ step: 'recovery', totp: true })
    expect((await login.onboardingRecovery(req(), { ticket, confirm: true })).status).toBe(400)
    expect(await body(await login.onboardingRecovery(req(), { ticket }))).toEqual({ recovery_codes: ['AAAAA-BBBBB'] })
    expect(await body(await login.onboardingRecovery(req(), { ticket, confirm: true }))).toMatchObject({ step: 'terms' })
    expect((await login.onboardingTerms(req(), { ticket, accept: false })).status).toBe(400)

    const done = await login.onboardingTerms(req(), { ticket, accept: true })
    expect(await body(done)).toMatchObject({ success: true, next: '/' })
    const cookie = done.headers.get('set-cookie') || ''
    expect(cookie).toContain('controller_sid=')
    expect(cookie.toLowerCase()).toContain('httponly')
    expect(cookie.toLowerCase()).toContain('samesite=strict')
    expect(cookie.toLowerCase()).not.toContain('domain=')
    expect(h.users.get('dev').status).toBe('active')
    expect(createControllerSession).toHaveBeenCalledWith(expect.objectContaining({ userId: 'dev', methods: ['email_otp', 'passkey'], stepUpMethod: 'passkey' }))
    // The setup ticket is spent.
    expect((await login.onboardingState(req(), { ticket })).status).toBe(401)
  })

  it('lets the authenticator app be skipped', async () => {
    Object.assign(h.users.get('dev'), { status: 'onboarding', email_verified_at: 'x', name: 'Dev', passkeys: 1 })
    const { ticket } = await body(await login.emailVerify(req(), { email: 'dev@jeffi.test', code: '000000' }))
    // A passkey already exists: resuming needs it first.
    expect(ticket).toBeTruthy()
    vi.mocked(controllerPasskeys.verifyAuthentication).mockResolvedValue({ ok: true, userId: 'dev', passkeyId: 'pk1', name: 'Mac', userVerified: true })
    const resumed = await body(await login.verifyPasskey(req(), { ticket, challengeId: 'c1', response: {} }))
    expect(resumed).toMatchObject({ onboarding: true, step: 'totp' })
    expect(await body(await login.onboardingTotp(req(), { ticket: resumed.ticket, skip: true }))).toMatchObject({ step: 'recovery' })
  })
})

describe('controller sign-in: second factor', () => {
  beforeEach(() => {
    Object.assign(h.users.get('dev'), { status: 'active', email_verified_at: 'x', name: 'Dev', passkeys: 1, totp: true, secret: 'enc:SECRET', recovery_remaining: 1 })
  })

  it('asks an active member for a passkey or authenticator code, then signs them in once', async () => {
    const step = await body(await login.emailVerify(req(), { email: 'dev@jeffi.test', code: '000000' }))
    expect(step).toMatchObject({ mfa_required: true, methods: ['passkey', 'totp', 'recovery_code'] })
    expect((await login.verifyCode(req(), { ticket: step.ticket, code: '135791' })).status).toBe(401)
    const ok = await login.verifyCode(req(), { ticket: step.ticket, code: '246810' })
    expect(await body(ok)).toMatchObject({ success: true })
    expect(createControllerSession).toHaveBeenCalledWith(expect.objectContaining({ methods: ['email_otp', 'totp'], stepUpMethod: 'totp' }))
    expect((await login.verifyCode(req(), { ticket: step.ticket, code: '246810' })).status).toBe(401)
  })

  it('accepts a recovery code once, audited, without counting as a step-up', async () => {
    const step = await body(await login.emailVerify(req(), { email: 'dev@jeffi.test', code: '000000' }))
    expect(await body(await login.verifyCode(req(), { ticket: step.ticket, code: 'aaaaabbbbb' }))).toMatchObject({ success: true })
    expect(createControllerSession).toHaveBeenCalledWith(expect.objectContaining({ stepUpMethod: null }))
    expect(controllerAudit).toHaveBeenCalledWith(expect.objectContaining({ action: 'recovery_code_used' }))
  })

  it('locks the second step after eight wrong codes', async () => {
    for (let i = 0; i < 8; i++) {
      const step = await body(await login.emailVerify(req(), { email: 'dev@jeffi.test', code: '000000' }))
      await login.verifyCode(req(), { ticket: step.ticket, code: '111111' })
    }
    const step = await body(await login.emailVerify(req(), { email: 'dev@jeffi.test', code: '000000' }))
    expect((await login.verifyCode(req(), { ticket: step.ticket, code: '246810' })).status).toBe(429)
  })

  it('has no passkey-only sign-in', () => {
    expect((login as Record<string, unknown>).passkeyIdentity).toBeUndefined()
  })
})

describe('controller sign-in: Google identity', () => {
  const asGoogle = (email: string) => vi.mocked(verifyGoogle).mockResolvedValue({ sub: 'g1', email } as never)
  beforeEach(() => Object.assign(h.users.get('dev'), { status: 'active', email_verified_at: 'x', name: 'Dev', passkeys: 1, totp: true, secret: 'enc:SECRET', recovery_remaining: 1 }))

  it('verifies the token, then asks for the second factor with the member\'s methods', async () => {
    asGoogle('Dev@Jeffi.test')
    const step = await body(await login.googleIdentity(req(), { accessToken: 'tok' }))
    expect(verifyGoogle).toHaveBeenCalledWith({ idToken: undefined, accessToken: 'tok' })
    expect(step).toMatchObject({ mfa_required: true, methods: ['passkey', 'totp', 'recovery_code'] })
    expect(await body(await login.verifyCode(req(), { ticket: step.ticket, code: '246810' }))).toMatchObject({ success: true })
    expect(createControllerSession).toHaveBeenCalledWith(expect.objectContaining({ methods: ['google', 'totp'], stepUpMethod: 'totp' }))
  })

  it('refuses a token Google rejects, or none at all', async () => {
    vi.mocked(verifyGoogle).mockResolvedValue(null)
    expect((await login.googleIdentity(req(), { accessToken: 'bad' })).status).toBe(401)
    expect((await login.googleIdentity(req(), {})).status).toBe(401)
  })

  it('refuses an address that is not a member, and suspended members', async () => {
    asGoogle('stranger@x.test')
    expect((await login.googleIdentity(req(), { accessToken: 't' })).status).toBe(403)
    asGoogle('dev@jeffi.test')
    h.users.get('dev').status = 'suspended'
    expect((await login.googleIdentity(req(), { accessToken: 't' })).status).toBe(403)
  })

  it('needs a platform certificate in production, before Google is even asked', async () => {
    vi.stubEnv('NODE_ENV', 'production')
    asGoogle('dev@jeffi.test')
    expect((await login.googleIdentity(req(), { accessToken: 't' })).status).toBe(403)
    expect(verifyGoogle).not.toHaveBeenCalled()
  })

  it('starts onboarding for an invited member, and an invite pins the Google address', async () => {
    Object.assign(h.users.get('dev'), { status: 'invited', passkeys: 0, name: null })
    asGoogle('someone-else@x.test')
    expect((await login.googleIdentity(req(), { accessToken: 't', invite: 'invite-token-abcdefghijkl' })).status).toBe(403)
    asGoogle('dev@jeffi.test')
    expect(await body(await login.googleIdentity(req(), { accessToken: 't', invite: 'invite-token-abcdefghijkl' }))).toMatchObject({ onboarding: true, step: 'name' })
  })
})

describe('controller step-up', () => {
  beforeEach(() => Object.assign(h.users.get('dev'), { status: 'active', passkeys: 1, totp: true, secret: 'enc:SECRET' }))
  const s = { userId: 'dev', sessionId: 'sess-1', email: 'dev@jeffi.test' }

  it('offers passkey and authenticator and records a fresh step-up', async () => {
    expect(await body(await login.stepUpChallenge(req(), s))).toMatchObject({ methods: ['passkey', 'totp'], passkey: { challengeId: 'c1' } })
    expect((await login.stepUpVerify(req(), s, { method: 'totp', code: '000002' })).status).toBe(401)
    expect(markControllerStepUp).not.toHaveBeenCalled()
    expect(await body(await login.stepUpVerify(req(), s, { method: 'totp', code: '246810' }))).toEqual({ ok: true })
    expect(markControllerStepUp).toHaveBeenCalledWith('sess-1', 'totp')
  })

  it('never takes a recovery code as a step-up', async () => {
    expect((await login.stepUpVerify(req(), s, { method: 'recovery_code', code: 'AAAAA-BBBBB' })).status).toBe(400)
  })
})
