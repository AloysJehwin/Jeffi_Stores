import { describe, it, expect } from 'vitest'
import {
  CONTROLLER_POLICY,
  DEFAULT_ADMIN_POLICY,
  effectivePolicy,
  enrollAfterVerify,
  normalizePolicy,
  orderedFactors,
  planSecondFactor,
  removalBlocked,
  stepUpMethods,
  type FactorState,
} from '@/lib/auth/factors'

const state = (o: Partial<FactorState> = {}): FactorState => ({ passkeys: 0, totp: false, phone: false, recoveryRemaining: 0, preferred: [], ...o })
const plan = (s: FactorState, o: Partial<Parameters<typeof planSecondFactor>[0]> = {}) =>
  planSecondFactor({ state: s, policy: DEFAULT_ADMIN_POLICY, role: 'admin', identity: 'email_otp', surface: 'admin', ...o })

describe('normalizePolicy', () => {
  it('falls back to the default on junk and clamps values', () => {
    expect(normalizePolicy({ role: 'admin', scopes: [] })).toEqual(DEFAULT_ADMIN_POLICY)
    const p = normalizePolicy({ allowedMethods: ['phone', 'nope'], minFactors: 7, stepUp: ['team', 'security', 'x'], stepUpMinutes: 999 })
    expect(p.allowedMethods).toEqual(['phone', 'totp'])
    expect(p.minFactors).toBe(1)
    expect(p.stepUp).toEqual(['team'])
    expect(p.stepUpMinutes).toBe(120)
  })

  it('keeps passkeys allowed when a role requires them', () => {
    expect(normalizePolicy({ allowedMethods: ['totp'], requirePasskeyRoles: ['administrator'] }).allowedMethods).toEqual(['totp', 'passkey'])
  })
})

describe('effectivePolicy', () => {
  it('holds the controller to passkey or authenticator and its step-ups', () => {
    const p = effectivePolicy('controller', normalizePolicy({ allowedMethods: ['phone', 'email_otp', 'totp'], stepUpMinutes: 60 }))
    expect(p.allowedMethods).toEqual(['totp'])
    expect(p.stepUp).toEqual(CONTROLLER_POLICY.stepUp)
    expect(p.stepUpMinutes).toBe(15)
    expect(effectivePolicy('controller', null).allowedMethods).toEqual(['passkey', 'totp'])
  })
})

describe('planSecondFactor', () => {
  it('asks a TOTP-only admin for TOTP, with recovery codes as the fallback', () => {
    expect(plan(state({ totp: true, recoveryRemaining: 3 }))).toEqual({ done: false, methods: ['totp', 'recovery_code'], enroll: [] })
  })

  it('follows the admin order and never repeats the identity method', () => {
    const s = state({ passkeys: 1, totp: true, phone: true, preferred: ['phone', 'email_otp', 'totp'] })
    expect(plan(s).methods).toEqual(['phone', 'totp', 'passkey'])
    expect(plan(s, { identity: 'passkey', userVerified: false }).methods).toEqual(['phone', 'email_otp', 'totp'])
  })

  it('treats a user-verified passkey as both layers unless the policy says otherwise', () => {
    const s = state({ passkeys: 1, totp: true })
    expect(plan(s, { identity: 'passkey', userVerified: true }).done).toBe(true)
    expect(plan(s, { identity: 'passkey', userVerified: false }).methods).toEqual(['totp'])
    const strict = normalizePolicy({ passkeyTwoFactor: false })
    expect(plan(s, { identity: 'passkey', userVerified: true, policy: strict }).methods).toEqual(['totp'])
    expect(plan(state({ passkeys: 1 }), { identity: 'passkey', userVerified: true, policy: strict }).done).toBe(true)
  })

  it('never pairs Google with an email code: both prove the mailbox', () => {
    const s = state({ totp: true, preferred: ['email_otp', 'totp'] })
    expect(plan(s, { identity: 'google' }).methods).toEqual(['totp'])
  })

  it('refuses a passkey without user verification that is the only factor, instead of enrolling a new one', () => {
    expect(plan(state({ passkeys: 1 }), { identity: 'passkey', userVerified: false })).toEqual({ done: false, methods: [], enroll: [] })
  })

  it('asks for another factor after a lone passkey when the policy counts it once', () => {
    const policy = normalizePolicy({ passkeyTwoFactor: false, allowedMethods: ['passkey'] })
    expect(policy.allowedMethods).toEqual(['passkey', 'totp'])
    expect(plan(state({ passkeys: 1 }), { identity: 'passkey', userVerified: true, policy }).done).toBe(true)
    expect(enrollAfterVerify(state({ passkeys: 1 }), policy, 'admin', ['passkey'])).toEqual(['totp'])
    expect(enrollAfterVerify(state({ passkeys: 1 }), policy, 'admin', ['email_otp', 'passkey'])).toEqual([])
  })

  it('enrols a brand-new admin straight after identity', () => {
    expect(plan(state())).toEqual({ done: false, methods: [], enroll: ['passkey', 'totp'] })
  })

  it('requires a passkey for listed roles, proving an existing factor before enrolling one', () => {
    const policy = normalizePolicy({ requirePasskeyRoles: ['administrator'] })
    expect(plan(state({ totp: true }), { policy, role: 'administrator' }).methods).toEqual(['totp'])
    expect(plan(state({ passkeys: 1, totp: true, recoveryRemaining: 2 }), { policy, role: 'administrator' }).methods).toEqual(['passkey', 'recovery_code'])
    expect(plan(state(), { policy, role: 'administrator' }).enroll).toEqual(['passkey'])
    expect(enrollAfterVerify(state({ totp: true }), policy, 'administrator')).toEqual(['passkey'])
  })

  it('makes an admin whose factor the policy dropped prove it before setting up an allowed one', () => {
    const policy = normalizePolicy({ allowedMethods: ['passkey'] })
    expect(plan(state({ totp: true }), { policy })).toEqual({ done: false, methods: ['totp'], enroll: [] })
    expect(enrollAfterVerify(state({ totp: true }), policy, 'admin')).toEqual(['passkey'])
  })

  it('offers only passkey and authenticator on the controller, never recovery codes', () => {
    const s = state({ passkeys: 1, totp: true, phone: true, recoveryRemaining: 5, preferred: ['phone'] })
    expect(plan(s, { surface: 'controller', policy: effectivePolicy('controller', null) }).methods).toEqual(['passkey', 'totp'])
  })
})

describe('enrollAfterVerify', () => {
  it('asks for a second factor when the store requires two, and keeps both strong factors enrollable', () => {
    expect(normalizePolicy({ minFactors: 2, allowedMethods: ['passkey'] }).allowedMethods).toEqual(['passkey', 'totp'])
    const policy = normalizePolicy({ minFactors: 2 })
    expect(enrollAfterVerify(state({ totp: true }), policy, 'admin')).toEqual(['passkey'])
    expect(enrollAfterVerify(state({ totp: true, passkeys: 1 }), policy, 'admin')).toEqual([])
  })
})

describe('removalBlocked', () => {
  it('keeps at least one strong factor and the policy minimum', () => {
    expect(removalBlocked(state({ totp: true }), DEFAULT_ADMIN_POLICY, 'admin', 'totp')).toMatch(/at least one/)
    expect(removalBlocked(state({ totp: true, phone: true, preferred: ['phone'] }), DEFAULT_ADMIN_POLICY, 'admin', 'totp')).toMatch(/passkey or an authenticator/)
    expect(removalBlocked(state({ totp: true, passkeys: 1 }), DEFAULT_ADMIN_POLICY, 'admin', 'totp')).toBeNull()
    expect(removalBlocked(state({ totp: true, passkeys: 1 }), normalizePolicy({ minFactors: 2 }), 'admin', 'passkey', 0)).toMatch(/two sign-in methods/)
    expect(removalBlocked(state({ totp: true, passkeys: 1 }), normalizePolicy({ requirePasskeyRoles: ['admin'] }), 'admin', 'passkey', 0)).toMatch(/requires a passkey/)
  })
})

describe('ordering helpers', () => {
  it('drops methods that are off or disallowed and offers only strong ones for a step-up', () => {
    const s = state({ passkeys: 2, totp: true, phone: false, preferred: ['phone', 'totp'] })
    expect(orderedFactors(s, DEFAULT_ADMIN_POLICY)).toEqual(['totp', 'passkey'])
    expect(stepUpMethods(state({ totp: true, preferred: ['email_otp'] }), DEFAULT_ADMIN_POLICY)).toEqual(['totp'])
  })
})
