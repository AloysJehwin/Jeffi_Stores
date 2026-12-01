// Admin sign-in factors and the platform policy (set in the controller) that sets their minimum. Pure: shared by the routes, the login pages and
// Account security. Layer 0 is the platform mTLS certificate (unchanged); layer 1 is identity (email code, Google or
// a passkey); layer 2 is the admin's chosen second factor, with fallbacks.

export type SecondFactor = 'passkey' | 'totp' | 'phone' | 'email_otp'
export type FactorMethod = SecondFactor | 'recovery_code'
export type IdentityMethod = 'email_otp' | 'google' | 'passkey'
export type Surface = 'admin' | 'controller'
export type StepUpGroup = 'team' | 'payouts' | 'pricing' | 'security'

export const SECOND_FACTORS: SecondFactor[] = ['passkey', 'totp', 'phone', 'email_otp']
/** Phishing-resistant or device-bound: the only ones a step-up or the controller accepts. */
export const STRONG_FACTORS: SecondFactor[] = ['passkey', 'totp']
/** Groups an owner can switch on; 'security' (an admin's own sign-in methods) always needs a step-up. */
export const STEP_UP_GROUPS: Exclude<StepUpGroup, 'security'>[] = ['team', 'payouts', 'pricing']

export const FACTOR_LABELS: Record<FactorMethod, string> = {
  passkey: 'Passkey',
  totp: 'Authenticator app',
  phone: 'Text or WhatsApp code',
  email_otp: 'Email code',
  recovery_code: 'Recovery code',
}

export const STEP_UP_LABELS: Record<StepUpGroup, string> = {
  team: 'Team changes',
  payouts: 'Payouts and wallet top-ups',
  pricing: 'Bulk price changes',
  security: 'Sign-in methods',
}

export interface AuthPolicy {
  /** Second factors admins may use. */
  allowedMethods: SecondFactor[]
  /** Roles that must sign in with a passkey. */
  requirePasskeyRoles: string[]
  /** Second factors each admin must have set up (recovery codes don't count). */
  minFactors: 1 | 2
  /** A passkey sign-in with user verification (PIN or biometric) counts as both layers. */
  passkeyTwoFactor: boolean
  stepUp: StepUpGroup[]
  stepUpMinutes: number
}

export const DEFAULT_ADMIN_POLICY: AuthPolicy = {
  allowedMethods: [...SECOND_FACTORS],
  requirePasskeyRoles: [],
  minFactors: 1,
  passkeyTwoFactor: true,
  stepUp: [],
  stepUpMinutes: 10,
}

/** The controller's floor: a passkey or authenticator code at every sign-in, a fresh one for any change. */
export const CONTROLLER_POLICY: AuthPolicy = {
  allowedMethods: ['passkey', 'totp'],
  requirePasskeyRoles: [],
  minFactors: 1,
  passkeyTwoFactor: true,
  stepUp: ['team', 'payouts', 'pricing', 'security'],
  stepUpMinutes: 15,
}

const isFactor = (v: unknown): v is SecondFactor => typeof v === 'string' && (SECOND_FACTORS as string[]).includes(v)
const isGroup = (v: unknown): v is StepUpGroup => typeof v === 'string' && (STEP_UP_GROUPS as string[]).includes(v)
const uniq = <T>(a: T[]) => [...new Set(a)]

/** A stored or submitted policy, clamped to what is valid. Unknown input falls back to the default. */
export function normalizePolicy(raw: unknown): AuthPolicy {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>
  const allowed = Array.isArray(r.allowedMethods) ? uniq(r.allowedMethods.filter(isFactor)) : DEFAULT_ADMIN_POLICY.allowedMethods
  // The policy can never switch every strong factor off: admins would have nothing to enrol.
  const allowedMethods = allowed.some(m => STRONG_FACTORS.includes(m)) ? allowed : uniq([...allowed, 'totp' as SecondFactor])
  const roles = Array.isArray(r.requirePasskeyRoles) ? uniq(r.requirePasskeyRoles.filter((x): x is string => typeof x === 'string' && /^[a-z_]{2,40}$/.test(x))) : []
  const minutes = Number(r.stepUpMinutes)
  const minFactors: 1 | 2 = Number(r.minFactors) === 2 ? 2 : 1
  const passkeyTwoFactor = r.passkeyTwoFactor !== false
  // Every requirement must be one an admin can enrol at sign-in: a required passkey needs passkeys; two factors need
  // both strong ones; a passkey that counts once needs the authenticator beside it.
  const needed: SecondFactor[] = [
    ...(roles.length || minFactors === 2 ? (['passkey'] as SecondFactor[]) : []),
    ...(minFactors === 2 || !passkeyTwoFactor ? (['totp'] as SecondFactor[]) : []),
  ]
  return {
    allowedMethods: uniq([...allowedMethods, ...needed]),
    requirePasskeyRoles: roles,
    minFactors,
    passkeyTwoFactor,
    stepUp: Array.isArray(r.stepUp) ? uniq(r.stepUp.filter(isGroup)) : [],
    stepUpMinutes: Number.isFinite(minutes) && minutes >= 1 ? Math.min(120, Math.round(minutes)) : DEFAULT_ADMIN_POLICY.stepUpMinutes,
  }
}

/** The policy in force on a surface: the controller can only be stricter than its floor. */
export function effectivePolicy(surface: Surface, stored: AuthPolicy | null): AuthPolicy {
  const p = stored ?? DEFAULT_ADMIN_POLICY
  if (surface === 'admin') return p
  const f = CONTROLLER_POLICY
  return {
    allowedMethods: f.allowedMethods.filter(m => p.allowedMethods.includes(m)).length ? f.allowedMethods.filter(m => p.allowedMethods.includes(m)) : f.allowedMethods,
    requirePasskeyRoles: p.requirePasskeyRoles,
    minFactors: p.minFactors,
    passkeyTwoFactor: p.passkeyTwoFactor,
    stepUp: f.stepUp,
    stepUpMinutes: Math.min(p.stepUpMinutes, f.stepUpMinutes),
  }
}

/** What an admin has set up. phone/email_otp count only once the admin turned them on. */
export interface FactorState {
  passkeys: number
  totp: boolean
  /** A verified mobile number. */
  phone: boolean
  recoveryRemaining: number
  /** Stored order (first = primary); may name methods no longer available. */
  preferred: SecondFactor[]
}

export function availableFactors(s: FactorState): SecondFactor[] {
  const out: SecondFactor[] = []
  if (s.passkeys > 0) out.push('passkey')
  if (s.totp) out.push('totp')
  if (s.phone && s.preferred.includes('phone')) out.push('phone')
  if (s.preferred.includes('email_otp')) out.push('email_otp')
  return out
}

/** Set-up factors in the admin's order, then any not yet ordered, limited to what the policy allows. */
export function orderedFactors(s: FactorState, policy: AuthPolicy): SecondFactor[] {
  const have = availableFactors(s).filter(m => policy.allowedMethods.includes(m))
  return uniq([...s.preferred.filter(m => have.includes(m)), ...have])
}

export interface SecondFactorPlan {
  /** Identity alone is enough (a user-verified passkey that counts as both layers). */
  done: boolean
  /** Second factors to offer, primary first; recovery_code last when codes remain. */
  methods: FactorMethod[]
  /** Nothing usable: the admin must set one of these up before the session is issued. */
  enroll: SecondFactor[]
}

export function requiresPasskey(policy: AuthPolicy, role: string): boolean {
  return policy.requirePasskeyRoles.includes(role)
}

/** Which second factors to ask for after identity, or what must be set up first. Nothing to ask and nothing to enrol
 *  means this identity can't sign the admin in (e.g. a passkey without user verification that is their only factor). */
export function planSecondFactor(args: {
  state: FactorState
  policy: AuthPolicy
  role: string
  identity: IdentityMethod
  /** The identity passkey did user verification. */
  userVerified?: boolean
  surface: Surface
}): SecondFactorPlan {
  const { state, policy, role, identity, surface } = args
  const recovery: FactorMethod[] = surface === 'admin' && state.recoveryRemaining > 0 ? ['recovery_code'] : []
  const ordered = orderedFactors(state, policy)
  // Google and an email code both prove the mailbox, so neither is the other's second factor.
  const sameAs = (m: SecondFactor) => m === identity || (identity === 'google' && m === 'email_otp')
  const uvPasskey = identity === 'passkey' && !!args.userVerified && ordered.includes('passkey')

  if (requiresPasskey(policy, role)) {
    // No passkey yet: prove a factor already set up (if any), then the passkey is enrolled before the session.
    if (state.passkeys === 0) {
      const prior = availableFactors(state).filter(m => !sameAs(m))
      if (prior.length || recovery.length) return { done: false, methods: [...prior, ...recovery], enroll: [] }
      return availableFactors(state).length ? { done: false, methods: [], enroll: [] } : { done: false, methods: [], enroll: ['passkey'] }
    }
    if (identity !== 'passkey') return { done: false, methods: ['passkey', ...recovery], enroll: [] }
  }
  if (uvPasskey && policy.passkeyTwoFactor) return { done: true, methods: [], enroll: [] }
  const methods = ordered.filter(m => !sameAs(m))
  if (methods.length) return { done: false, methods: [...methods, ...recovery], enroll: [] }
  // A user-verified passkey that is the admin's only factor; finish() asks for another when a passkey counts once.
  if (uvPasskey) return { done: true, methods: [], enroll: [] }
  // The policy no longer allows what the admin set up: prove the old factor first, then set up an allowed one.
  const legacy = availableFactors(state).filter(m => STRONG_FACTORS.includes(m) && !sameAs(m))
  if (legacy.length || recovery.length) return { done: false, methods: [...legacy, ...recovery], enroll: [] }
  // Only an admin with nothing set up enrols straight after identity; anyone else proves an existing factor first.
  if (availableFactors(state).length) return { done: false, methods: [], enroll: [] }
  return { done: false, methods: [], enroll: STRONG_FACTORS.filter(m => policy.allowedMethods.includes(m)) }
}

/** Before the session is issued: what the admin must still set up to meet the policy (empty = nothing). `amr` is
 *  what this sign-in proved: a lone passkey needs another factor when the policy counts it once. */
export function enrollAfterVerify(state: FactorState, policy: AuthPolicy, role: string, amr: string[] = []): SecondFactor[] {
  const have = availableFactors(state)
  const missing = (ms: SecondFactor[]) => ms.filter(m => policy.allowedMethods.includes(m) && !have.includes(m))
  if (requiresPasskey(policy, role) && state.passkeys === 0) return ['passkey']
  const ordered = orderedFactors(state, policy)
  if (ordered.length < policy.minFactors || !ordered.some(m => STRONG_FACTORS.includes(m))) return missing(STRONG_FACTORS)
  if (!policy.passkeyTwoFactor && amr.length && amr.every(m => m === 'passkey')) return missing(['totp'])
  return []
}

/** Why removing (or switching off) a factor would break the policy, or null. */
export function removalBlocked(state: FactorState, policy: AuthPolicy, role: string, method: SecondFactor, passkeysAfter?: number): string | null {
  const next: FactorState =
    method === 'passkey'
      ? { ...state, passkeys: passkeysAfter ?? 0 }
      : method === 'totp'
        ? { ...state, totp: false }
        : { ...state, preferred: state.preferred.filter(m => m !== method) }
  if (requiresPasskey(policy, role) && next.passkeys === 0) return 'The sign-in policy requires a passkey for your role. Add another passkey before removing this one.'
  const left = orderedFactors(next, policy)
  if (left.length < policy.minFactors) {
    return policy.minFactors === 2
      ? 'The sign-in policy requires two sign-in methods. Add another before removing this one.'
      : 'You need at least one sign-in method. Add another before removing this one.'
  }
  if (!left.some(m => STRONG_FACTORS.includes(m))) return 'Keep a passkey or an authenticator app: one of them is needed to confirm sensitive changes.'
  return null
}

/** The order an admin saves: only real methods, each once; the first one is the primary. */
export function normalizePreferences(raw: unknown): SecondFactor[] {
  return Array.isArray(raw) ? uniq(raw.filter(isFactor)) : []
}

export function stepUpMethods(state: FactorState, policy: AuthPolicy): SecondFactor[] {
  return orderedFactors(state, policy).filter(m => STRONG_FACTORS.includes(m))
}
