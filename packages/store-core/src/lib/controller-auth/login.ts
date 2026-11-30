import 'server-only'
import { NextResponse } from 'next/server'
import QRCode from 'qrcode'
import redis from '@/lib/shared/redis'
import { buildOtpauthUrl, decryptSecret, encryptSecret, generateRecoveryCodes, generateTotpSecret, hashRecoveryCode, verifyTotp } from '@/lib/auth/mfa'
import { controllerPasskeys, controllerRelyingParty } from '@/lib/auth/passkeys'
import { verifyGoogle } from '@/lib/shared/google-verify'
import { extractSessionSignals } from '@/lib/auth/session-signals-request'
import { controllerAudit } from '@/lib/controller-auth/audit'
import { controllerCertGate } from '@/lib/controller-auth/cert-gate'
import { CONTROLLER_BRAND, sendControllerCode } from '@/lib/controller-auth/emails'
import { homeFor } from '@/lib/controller-auth/roles'
import { CONTROLLER_SESSION_TTL_S, createControllerSession, markControllerStepUp, type ControllerSession } from '@/lib/controller-auth/sessions'
import { checkEmailCode, clearFailures, codeCooldown, issueTicket, lockedFor, newEmailCode, readTicket, recordFailure, takeTicket, type ControllerTicket } from '@/lib/controller-auth/tickets'
import {
  cleanName,
  completeOnboarding,
  consumeRecoveryCode,
  ensureBootstrapUser,
  getControllerUser,
  getControllerUserByInvite,
  getTotpSecretEnc,
  markEmailVerified,
  markRecoveryCodesSaved,
  onboardingStep,
  replaceRecoveryCodes,
  saveTotp,
  setName,
  signInRefusal,
  skipTotpStep,
  type ControllerUser,
} from '@/lib/controller-auth/users'

// Controller sign-in and onboarding (controller.<root>/login). Nothing here reads store admins.
//   Identity, always: an email code (own namespace) or Google. A passkey never signs in alone.
//   Second factor, every time: a passkey (preferred when one exists here) or authenticator code; a recovery code is
//   the audited fallback.
//   Onboarding (invited members and bootstrap owners): email code → name → passkey (required) → authenticator app
//   (optional) → recovery codes (shown once) → terms. Only then is the member active and a session issued. A step left
//   unfinished resumes at the next sign-in; once a passkey exists, resuming needs it.

export const CONTROLLER_COOKIE = 'controller_sid'
export const TERMS_VERSION = '2026-11-29'

type Req = Request
type Factor = 'passkey' | 'totp' | 'recovery_code'
const json = (body: unknown, status = 200) => NextResponse.json(body, { status })
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
const NOT_ALLOWED = 'This account cannot use the controller.'
const uniq = <T>(a: T[]) => [...new Set(a)]

export function maskEmail(email: string): string {
  const [user, domain] = email.split('@')
  if (!domain) return email
  return `${user.slice(0, 2)}${'•'.repeat(Math.max(1, Math.min(6, user.length - 2)))}@${domain}`
}

// Layer 0: the platform client certificate. The edge verified it against the platform CA; production refuses a request
// without one, and the session is bound to its CN (middleware compares it on every request).
function certOf(req: Req): { cn: string; serial: string } {
  return { cn: req.headers.get('x-client-cert-cn') || '', serial: req.headers.get('x-client-cert-serial') || '' }
}
function certRefusal(req: Req): string | null {
  if (process.env.NODE_ENV !== 'production') return null
  const { cn, serial } = certOf(req)
  return serial || (cn && cn !== 'Admin User') ? null : 'A platform client certificate is required to use the controller.'
}

const audit = (u: Pick<ControllerUser, 'id' | 'email'>, action: string, summary: string, req: Req, metadata?: Record<string, unknown>) =>
  controllerAudit({ actorId: u.id, actorEmail: u.email, action, entityType: 'controller_user', entityId: u.id, summary, metadata: { kind: 'sign_in', ...metadata }, request: req })

/** The member named by an invite token or an email address. A bootstrap owner gets their row on first use. */
async function memberFrom(body: { email?: unknown; invite?: unknown }): Promise<ControllerUser | null> {
  if (typeof body.invite === 'string' && body.invite) return getControllerUserByInvite(body.invite)
  const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : ''
  return EMAIL_RE.test(email) ? ensureBootstrapUser(email) : null
}

async function factorMethods(req: Req, u: ControllerUser): Promise<Factor[]> {
  const rp = controllerRelyingParty(req.headers, CONTROLLER_BRAND)
  const here = rp ? await controllerPasskeys.count(u.id, rp.rpID) : 0
  return [...(here ? (['passkey'] as Factor[]) : []), ...(u.totp ? (['totp'] as Factor[]) : []), ...(u.recovery_remaining ? (['recovery_code'] as Factor[]) : [])]
}

function setSessionCookie(res: NextResponse, sid: string): NextResponse {
  // Host-only (no Domain): never sent to the admin panel or a store.
  res.cookies.set(CONTROLLER_COOKIE, sid, {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'strict',
    path: '/',
    maxAge: CONTROLLER_SESSION_TTL_S,
  })
  return res
}

async function finishSession(req: Req, u: ControllerUser, amr: string[], certCN: string | null | undefined, certSerial?: string | null): Promise<NextResponse> {
  const stepUp = [...amr].reverse().find(m => m === 'passkey' || m === 'totp') ?? null
  const s = await createControllerSession({ userId: u.id, methods: amr, certCN: certCN || null, certSerial: certSerial || null, signals: extractSessionSignals(req as never), stepUpMethod: stepUp })
  void audit(u, 'sign_in', `Signed in with ${amr.join(' + ')}`, req, { methods: amr, session_id: s.id })
  return setSessionCookie(json({ success: true, next: homeFor(u) }), s.sid)
}

async function startOnboarding(req: Req, u: ControllerUser, amr: string[], certCN: string | null | undefined, certSerial?: string | null): Promise<NextResponse> {
  await markEmailVerified(u.id)
  const fresh = (await getControllerUser(u.id))!
  const ticket = await issueTicket({ userId: u.id, purpose: 'onboard', amr, certCN, certSerial })
  return json({ onboarding: true, ticket, ...onboardingView(fresh) })
}

function onboardingView(u: ControllerUser) {
  return { step: onboardingStep(u), email: u.email, name: u.name, role: u.role, passkeys: u.passkeys, totp: u.totp, termsVersion: TERMS_VERSION }
}

// ── Identity ──

export async function emailStart(req: Req, body: { email?: unknown; invite?: unknown }): Promise<NextResponse> {
  const cert = certRefusal(req)
  if (cert) return json({ error: cert }, 403)
  const u = await memberFrom(body)
  const refusal = signInRefusal(u)
  if (refusal || !u) return json({ error: refusal || NOT_ALLOWED }, 403)
  const wait = await codeCooldown(u.email)
  if (wait > 0) return json({ error: 'Please wait before requesting another code.', retryAfter: wait }, 429)
  const { code, retryAfter } = await newEmailCode(u.email)
  await sendControllerCode(u.email, code, u.name)
  return json({ sent: true, to: maskEmail(u.email), retryAfter, onboarding: u.status !== 'active' })
}

export async function emailVerify(req: Req, body: { email?: unknown; invite?: unknown; code?: unknown }): Promise<NextResponse> {
  const cert = certRefusal(req)
  if (cert) return json({ error: cert }, 403)
  const u = await memberFrom(body)
  if (!u || signInRefusal(u)) return json({ error: signInRefusal(u) || 'Invalid or expired code' }, u ? 403 : 401)
  // Same local convenience as the admin login; never in production.
  const devBypass = process.env.NODE_ENV !== 'production' && String(body.code ?? '').trim() === (process.env.ADMIN_DEV_OTP || '000000')
  if (!devBypass && !(await checkEmailCode(u.email, body.code))) return json({ error: 'Invalid or expired code' }, 401)
  return afterIdentity(req, u, 'email_otp')
}

/** Identity proven (email code or Google): onboarding for an unfinished member, else the second factor. */
async function afterIdentity(req: Req, u: ControllerUser, identity: 'email_otp' | 'google'): Promise<NextResponse> {
  // Layer 0b: the certificate must be this member's (or their same-email admin certificate), live and unrevoked.
  const gate = await controllerCertGate(u, certOf(req))
  if (!gate.ok) return json({ error: gate.error }, gate.status)
  const certCN = gate.cn
  const certSerial = gate.serial
  if (u.status !== 'active') {
    // Resuming after a passkey was made: prove it first.
    const rp = controllerRelyingParty(req.headers, CONTROLLER_BRAND)
    if (u.passkeys > 0 && rp && (await controllerPasskeys.count(u.id, rp.rpID)) > 0) {
      const ticket = await issueTicket({ userId: u.id, purpose: 'verify', amr: [identity], certCN, certSerial, next: 'onboard' })
      return json({ mfa_required: true, ticket, methods: ['passkey'] })
    }
    return startOnboarding(req, u, [identity], certCN, certSerial)
  }
  const methods = await factorMethods(req, u)
  if (!methods.length) return json({ error: 'No sign-in method is left on this account. Ask an administrator to reset your access.' }, 403)
  const ticket = await issueTicket({ userId: u.id, purpose: 'verify', amr: [identity], certCN, certSerial, next: 'session' })
  return json({ mfa_required: true, ticket, methods })
}

/** Google identity: the verified address must be a controller member (an invite link also pins the address). */
export async function googleIdentity(req: Req, body: { accessToken?: unknown; idToken?: unknown; invite?: unknown }): Promise<NextResponse> {
  const cert = certRefusal(req)
  if (cert) return json({ error: cert }, 403)
  const accessToken = typeof body.accessToken === 'string' ? body.accessToken : undefined
  const idToken = typeof body.idToken === 'string' ? body.idToken : undefined
  if (!accessToken && !idToken) return json({ error: 'Google sign-in failed' }, 401)
  const g = await verifyGoogle({ idToken, accessToken })
  if (!g) return json({ error: 'Google sign-in failed' }, 401)
  const email = g.email.trim().toLowerCase()
  const u = await memberFrom({ email, invite: body.invite })
  if (!u || u.email.toLowerCase() !== email || signInRefusal(u)) return json({ error: (u && signInRefusal(u)) || NOT_ALLOWED }, 403)
  return afterIdentity(req, u, 'google')
}

// ── Second factor ──

async function openVerify(req: Req, ticket: unknown): Promise<{ t: ControllerTicket; u: ControllerUser } | NextResponse> {
  const t = await readTicket(ticket, 'verify')
  if (!t) return json({ error: 'This sign-in step expired. Start again.' }, 401)
  const locked = await lockedFor(t.userId)
  if (locked) return json({ error: `Too many wrong attempts. Try again in ${Math.ceil(locked / 60)} min.`, retryAfter: locked }, 429)
  const u = await getControllerUser(t.userId)
  if (!u || signInRefusal(u)) return json({ error: signInRefusal(u) || NOT_ALLOWED }, 403)
  return { t, u }
}

async function afterSecondFactor(req: Req, ticket: unknown, t: ControllerTicket, u: ControllerUser, method: Factor): Promise<NextResponse> {
  // Single use: a replayed ticket issues nothing.
  if (!(await takeTicket(ticket, 'verify'))) return json({ error: 'This sign-in step was already used. Start again.' }, 401)
  await clearFailures(u.id)
  const amr = uniq([...t.amr, method])
  if (t.next === 'onboard' || u.status !== 'active') return startOnboarding(req, u, amr, t.certCN, t.certSerial)
  return finishSession(req, u, amr, t.certCN, t.certSerial)
}

async function failed(req: Req, u: ControllerUser, method: Factor): Promise<void> {
  await recordFailure(u.id)
  void audit(u, 'sign_in_failed', `Failed ${method} at controller sign-in`, req, { method, outcome: 'failed' })
}

export async function verifyCode(req: Req, body: { ticket?: unknown; code?: unknown; method?: unknown }): Promise<NextResponse> {
  const s = await openVerify(req, body.ticket)
  if (s instanceof NextResponse) return s
  const { t, u } = s
  const code = String(body.code ?? '').trim().toUpperCase()
  const method: Factor = body.method === 'recovery_code' || (!/^\d{6}$/.test(code) && body.method !== 'totp') ? 'recovery_code' : 'totp'
  if (t.next === 'onboard' && method !== 'totp') return json({ error: 'Use your passkey to continue setting up.' }, 400)
  if (!(await factorMethods(req, u)).includes(method)) return json({ error: 'That sign-in method is not available here.' }, 400)
  let ok = false
  if (method === 'totp') {
    const enc = await getTotpSecretEnc(u.id)
    ok = !!enc && (await verifyTotp(decryptSecret(enc), code))
  } else {
    const normalized = code.replace(/\s+/g, '').replace(/^([A-Z0-9]{5})([A-Z0-9]{5})$/, '$1-$2')
    ok = await consumeRecoveryCode(u.id, hashRecoveryCode(normalized))
  }
  if (!ok) {
    await failed(req, u, method)
    return json({ error: 'Invalid code' }, 401)
  }
  if (method === 'recovery_code') void audit(u, 'recovery_code_used', 'Used a recovery code to sign in', req, { method })
  return afterSecondFactor(req, body.ticket, t, u, method)
}

export async function verifyPasskey(req: Req, body: { ticket?: unknown; challengeId?: unknown; response?: unknown }): Promise<NextResponse> {
  const s = await openVerify(req, body.ticket)
  if (s instanceof NextResponse) return s
  const { t, u } = s
  const rp = controllerRelyingParty(req.headers, CONTROLLER_BRAND)
  if (!rp) return json({ error: 'Passkeys are not available on this address.' }, 400)
  if (!body.response) {
    const o = await controllerPasskeys.authenticationOptions({ rp, userId: u.id, userVerification: 'preferred' })
    return o ? json(o) : json({ error: 'No passkey is registered on this address for your account. Try another way.' }, 400)
  }
  const v = await controllerPasskeys.verifyAuthentication({ rp, challengeId: body.challengeId, response: body.response, userId: u.id })
  if (!v.ok) {
    await failed(req, u, 'passkey')
    return json({ error: v.error }, 401)
  }
  return afterSecondFactor(req, body.ticket, t, u, 'passkey')
}

// ── Onboarding ──

type Onboard = { t: ControllerTicket; u: ControllerUser }

async function openOnboarding(ticket: unknown, step?: ReturnType<typeof onboardingStep>): Promise<Onboard | NextResponse> {
  const t = await readTicket(ticket, 'onboard')
  if (!t) return json({ error: 'Your setup session expired. Sign in again to continue where you left off.' }, 401)
  const u = await getControllerUser(t.userId)
  if (!u || signInRefusal(u) || (u.status !== 'invited' && u.status !== 'onboarding')) return json({ error: signInRefusal(u) || NOT_ALLOWED }, 403)
  if (step && onboardingStep(u) !== step) return json({ error: 'That setup step is not next.', onboarding: true, ticket, ...onboardingView(u) }, 409)
  return { t, u }
}

// Every onboarding reply carries the ticket and the next step, the shape the sign-in page reads after each step.
const progress = async (userId: string, ticket: unknown, extra?: Record<string, unknown>) =>
  json({ onboarding: true, ticket, ...onboardingView((await getControllerUser(userId))!), ...extra })

export async function onboardingState(_req: Req, body: { ticket?: unknown }): Promise<NextResponse> {
  const o = await openOnboarding(body.ticket)
  return o instanceof NextResponse ? o : json({ onboarding: true, ticket: body.ticket, ...onboardingView(o.u) })
}

export async function onboardingName(req: Req, body: { ticket?: unknown; name?: unknown }): Promise<NextResponse> {
  const o = await openOnboarding(body.ticket, 'name')
  if (o instanceof NextResponse) return o
  const name = cleanName(body.name)
  if (!name) return json({ error: 'Enter your name.' }, 400)
  await setName(o.u.id, name)
  void audit(o.u, 'onboarding', 'Set their name during onboarding', req, { step: 'name' })
  return progress(o.u.id, body.ticket)
}

export async function onboardingPasskey(req: Req, body: { ticket?: unknown; challengeId?: unknown; response?: unknown; name?: unknown }): Promise<NextResponse> {
  const o = await openOnboarding(body.ticket, 'passkey')
  if (o instanceof NextResponse) return o
  const rp = controllerRelyingParty(req.headers, CONTROLLER_BRAND)
  if (!rp) return json({ error: 'Passkeys are not available on this address.' }, 400)
  if (!body.response) return json(await controllerPasskeys.registrationOptions({ userId: o.u.id, userName: o.u.email, displayName: o.u.name || o.u.email, rp }))
  const r = await controllerPasskeys.verifyRegistration({ userId: o.u.id, challengeId: body.challengeId, response: body.response, name: body.name, rp })
  if (!r.ok) return json({ error: r.error }, 400)
  void audit(o.u, 'passkey_added', `Added passkey "${r.name}" during onboarding`, req, { step: 'passkey', passkey_id: r.id })
  return progress(o.u.id, body.ticket)
}

const totpKey = (userId: string) => `ctl:totp-pending:${userId}`

/** No code = a new secret (kept server-side for 10 minutes) with its QR; with a code = confirm and save it. */
export async function startTotp(userId: string, email: string): Promise<{ secret: string; otpauth_url: string; qr_data_url: string }> {
  const secret = await generateTotpSecret()
  await redis.set(totpKey(userId), secret, 'EX', 600)
  const otpauth_url = await buildOtpauthUrl(email, secret, CONTROLLER_BRAND)
  return { secret, otpauth_url, qr_data_url: await QRCode.toDataURL(otpauth_url, { width: 240 }) }
}

export async function confirmTotp(userId: string, code: unknown): Promise<boolean> {
  const secret = await redis.get(totpKey(userId))
  if (!secret || !(await verifyTotp(secret, String(code ?? '')))) return false
  await saveTotp(userId, encryptSecret(secret))
  await redis.del(totpKey(userId))
  return true
}

export async function onboardingTotp(req: Req, body: { ticket?: unknown; code?: unknown; skip?: unknown }): Promise<NextResponse> {
  const o = await openOnboarding(body.ticket, 'totp')
  if (o instanceof NextResponse) return o
  if (body.skip === true) {
    await skipTotpStep(o.u.id)
    void audit(o.u, 'onboarding', 'Skipped the authenticator app during onboarding', req, { step: 'totp', skipped: true })
    return progress(o.u.id, body.ticket)
  }
  if (body.code === undefined) return json(await startTotp(o.u.id, o.u.email))
  if (!(await confirmTotp(o.u.id, body.code))) return json({ error: 'That code doesn’t match. Check the app and try again.' }, 400)
  void audit(o.u, 'totp_added', 'Set up an authenticator app during onboarding', req, { step: 'totp' })
  return progress(o.u.id, body.ticket)
}

/** No confirm = fresh codes, shown once (resuming makes new ones); confirm = the member saved them. */
export async function onboardingRecovery(req: Req, body: { ticket?: unknown; confirm?: unknown }): Promise<NextResponse> {
  const o = await openOnboarding(body.ticket, 'recovery')
  if (o instanceof NextResponse) return o
  if (body.confirm === true) {
    if (!o.u.recovery_remaining) return json({ error: 'Show your recovery codes first.' }, 400)
    await markRecoveryCodesSaved(o.u.id)
    void audit(o.u, 'onboarding', 'Saved recovery codes during onboarding', req, { step: 'recovery' })
    return progress(o.u.id, body.ticket)
  }
  const codes = await replaceRecoveryCodes(o.u.id, generateRecoveryCodes(10))
  return json({ recovery_codes: codes })
}

export async function onboardingTerms(req: Req, body: { ticket?: unknown; accept?: unknown }): Promise<NextResponse> {
  const o = await openOnboarding(body.ticket, 'terms')
  if (o instanceof NextResponse) return o
  if (body.accept !== true) return json({ error: 'Accept the terms to finish.' }, 400)
  if (!(await takeTicket(body.ticket, 'onboard'))) return json({ error: 'This setup step was already used. Sign in again.' }, 401)
  await completeOnboarding(o.u.id)
  void audit(o.u, 'onboarded', 'Finished onboarding and accepted the controller terms', req, { step: 'terms', terms_version: TERMS_VERSION })
  const u = (await getControllerUser(o.u.id))!
  return finishSession(req, u, uniq([...o.t.amr, 'passkey']), o.t.certCN, o.t.certSerial)
}

// ── Step-up (a signed-in member confirms before a change) ──

export async function stepUpMethods(req: Req, userId: string): Promise<Array<'passkey' | 'totp'>> {
  const u = await getControllerUser(userId)
  if (!u) return []
  return (await factorMethods(req, u)).filter((m): m is 'passkey' | 'totp' => m !== 'recovery_code')
}

export async function stepUpChallenge(req: Req, s: Pick<ControllerSession, 'userId'>): Promise<NextResponse> {
  const methods = await stepUpMethods(req, s.userId)
  const rp = controllerRelyingParty(req.headers, CONTROLLER_BRAND)
  const passkey = methods.includes('passkey') && rp ? await controllerPasskeys.authenticationOptions({ rp, userId: s.userId, userVerification: 'preferred' }) : null
  return json({ methods: passkey ? methods : methods.filter(m => m !== 'passkey'), passkey })
}

export async function stepUpVerify(req: Req, s: Pick<ControllerSession, 'userId' | 'sessionId' | 'email'>, body: { method?: unknown; code?: unknown; challengeId?: unknown; response?: unknown }): Promise<NextResponse> {
  const locked = await lockedFor(s.userId)
  if (locked) return json({ error: `Too many wrong attempts. Try again in ${Math.ceil(locked / 60)} min.`, retryAfter: locked }, 429)
  const methods = await stepUpMethods(req, s.userId)
  const method = body.method === 'passkey' || body.method === 'totp' ? body.method : null
  if (!method || !methods.includes(method)) return json({ error: 'That method is not available.' }, 400)
  let ok = false
  if (method === 'totp') {
    const enc = await getTotpSecretEnc(s.userId)
    ok = !!enc && (await verifyTotp(decryptSecret(enc), String(body.code ?? '')))
  } else {
    const rp = controllerRelyingParty(req.headers, CONTROLLER_BRAND)
    ok = !!rp && (await controllerPasskeys.verifyAuthentication({ rp, challengeId: body.challengeId, response: body.response, userId: s.userId })).ok
  }
  const who = { id: s.userId, email: s.email }
  if (!ok) {
    await recordFailure(s.userId)
    void audit(who, 'step_up_failed', `Failed ${method} step-up`, req, { method, outcome: 'failed' })
    return json({ error: method === 'totp' ? 'Invalid code' : 'That passkey could not be verified.' }, 401)
  }
  await clearFailures(s.userId)
  await markControllerStepUp(s.sessionId, method)
  void audit(who, 'step_up', `Confirmed with ${method} (step-up)`, req, { method })
  return json({ ok: true })
}
