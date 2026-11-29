import 'server-only'
import { NextResponse } from 'next/server'
import { query, queryOne } from '@/lib/shared/db'
import { decryptSecret, generateRecoveryCodes, hashRecoveryCode, issueMfaTicket, verifyMfaTicket, verifyTotp, type MfaTicketPayload } from '@/lib/auth/mfa'
import { issueAdminSession } from '@/lib/auth/admin-session'
import { extractSessionSignals } from '@/lib/auth/session-signals-request'
import { maskMobile } from '@/lib/auth/admin-mobile'
import { resolveAdminByEmail, type ResolvedAdmin } from '@/lib/auth/admin-identity'
import {
  auditAuth,
  checkSecondFactorCode,
  claimTicketOnce,
  clearSecondFactorFailures,
  getAuthPolicy,
  loadFactorState,
  maskEmail,
  recordSecondFactorFailure,
  secondFactorLockedFor,
  sendSecondFactorCode,
  type AdminFactorState,
} from '@/lib/auth/admin-factors'
import { enrollAfterVerify, FACTOR_LABELS, planSecondFactor, type AuthPolicy, type FactorMethod, type IdentityMethod, type Surface } from '@/lib/auth/factors'
import { countPasskeys, passkeyAuthenticationOptions, passkeyRegistrationOptions, relyingPartyFor, verifyPasskeyAuthentication, verifyPasskeyRegistration } from '@/lib/auth/passkeys'

// The sign-in steps after layer 0 (mTLS), shared by /admin/login and the controller's own sign-in.
// Layer 1 (identity) ends in continueAfterIdentity; layer 2 in one of the verify* functions; every path that
// issues a session goes through finish(), which enforces the policy minimum, burns the ticket and audits.

export interface LoginAdmin {
  id: string
  email: string | null
  first_name: string | null
  last_name: string | null
  role: string
  scopes: string[] | null
  mfa_enabled: boolean
  mfa_secret_enc: string | null
}

type Req = Request

const json = (body: unknown, status = 200) => NextResponse.json(body, { status })
const SURFACE_NAME: Record<Surface, string> = { admin: 'the admin panel', controller: 'the controller' }

async function loadLoginAdmin(adminId: string): Promise<LoginAdmin | null> {
  return queryOne<LoginAdmin>(
    `SELECT a.id, u.email, u.first_name, u.last_name, a.role, a.scopes, a.mfa_enabled, a.mfa_secret_enc
       FROM admins a LEFT JOIN users u ON u.id = a.user_id
      WHERE a.id = $1 AND a.is_active = true AND a.role IS DISTINCT FROM 'service_account'`,
    [adminId]
  )
}

async function rpName(): Promise<string> {
  try {
    const { currentBrandNameAsync } = await import('@/lib/catalog/brand')
    const brand = (await currentBrandNameAsync()).trim()
    return brand ? `${brand} Admin` : 'Admin'
  } catch {
    return 'Admin'
  }
}

function hints(state: AdminFactorState) {
  return { phone: state.mobile ? maskMobile(state.mobile) : null, email: state.email ? maskEmail(state.email) : null }
}

/** Factor state for this host: only passkeys made for its relying party count (a store can have two admin hosts). */
async function stateFor(request: Req, adminId: string): Promise<AdminFactorState> {
  const state = await loadFactorState(adminId)
  if (!state.passkeys) return state
  const rp = relyingPartyFor(request.headers)
  if (!rp) return { ...state, passkeys: 0 }
  const here = await countPasskeys(adminId, rp.rpID).catch(() => state.passkeys)
  return { ...state, passkeys: here }
}

type Progress = Pick<MfaTicketPayload, 'surface' | 'identity' | 'uv' | 'amr' | 'certCN' | 'jti'>

/** Issue the session, or (admin panel) ask for one more factor first when the admin is short of the policy. */
async function finish(request: Req, adminId: string, p: Progress, extraBody?: Record<string, unknown>, state?: AdminFactorState, policy?: AuthPolicy): Promise<NextResponse> {
  const surface = p.surface ?? 'admin'
  const admin = await loadLoginAdmin(adminId)
  if (!admin) return json({ error: 'Invalid or expired ticket' }, 401)
  const amr = p.amr?.length ? p.amr : [p.identity ?? 'email_otp']
  if (surface === 'admin') {
    const [s, pol] = await Promise.all([state ?? loadFactorState(adminId), policy ?? getAuthPolicy(surface)])
    const more = enrollAfterVerify(s, pol, admin.role, amr)
    if (more.length) {
      const ticket = await issueMfaTicket({ adminId, purpose: 'enroll', surface, identity: p.identity, certCN: p.certCN, amr, verified: true })
      return json({ enroll_required: true, ticket, enroll: more, ...(extraBody || {}) })
    }
  }
  if (!(await claimTicketOnce(p.jti))) return json({ error: 'This sign-in step was already used. Start again.' }, 401)
  const res = await issueAdminSession(admin, p.certCN, extraBody, extractSessionSignals(request as never), { surface, methods: amr })
  void auditAuth({
    adminId,
    action: 'login',
    summary: `Signed in to ${SURFACE_NAME[surface]} with ${amr.map(m => FACTOR_LABELS[m as FactorMethod] ?? m).join(' + ')}`,
    metadata: { surface, methods: amr },
    request,
  })
  return res
}

/** After layer 1: a session, the second-factor step (methods in the admin's order) or an enrolment step. */
export async function continueAfterIdentity(
  request: Req,
  admin: Pick<ResolvedAdmin, 'id' | 'role'>,
  o: { identity: IdentityMethod; userVerified?: boolean; certCN?: string; surface: Surface }
): Promise<NextResponse> {
  const [state, policy] = await Promise.all([stateFor(request, admin.id), getAuthPolicy(o.surface)])
  const plan = planSecondFactor({ state, policy, role: admin.role, identity: o.identity, userVerified: o.userVerified, surface: o.surface })
  const base: Progress = { surface: o.surface, identity: o.identity, uv: !!o.userVerified, certCN: o.certCN, amr: [o.identity] }
  if (plan.done) return finish(request, admin.id, base, undefined, state, policy)
  if (plan.methods.length) {
    const ticket = await issueMfaTicket({ adminId: admin.id, purpose: 'verify', ...base })
    return json({ mfa_required: true, ticket, methods: plan.methods, primary: plan.methods[0], hints: hints(state) })
  }
  if (!plan.enroll.length) {
    return json({ error: 'This can’t sign you in on its own. Sign in with your email code, then use your passkey or authenticator app.' }, 401)
  }
  if (o.surface === 'controller') {
    return json({ error: 'Set up a passkey or an authenticator app in the admin panel first, then sign in here.' }, 403)
  }
  const ticket = await issueMfaTicket({ adminId: admin.id, purpose: 'enroll', ...base })
  return json({ enroll_required: true, ticket, enroll: plan.enroll })
}

interface Step {
  t: MfaTicketPayload
  admin: LoginAdmin
  state: AdminFactorState
  policy: AuthPolicy
  methods: FactorMethod[]
}

/** A verify ticket, not locked out, and the methods its sign-in may use now. */
async function openStep(request: Req, ticket: unknown, surface: Surface): Promise<Step | NextResponse> {
  if (typeof ticket !== 'string' || !ticket) return json({ error: 'ticket is required' }, 400)
  const t = await verifyMfaTicket(ticket, 'verify', surface)
  if (!t) return json({ error: 'Invalid or expired ticket' }, 401)
  const locked = await secondFactorLockedFor(t.adminId, surface)
  if (locked) return json({ error: `Too many wrong codes. Try again in ${Math.ceil(locked / 60)} min.`, retryAfter: locked }, 429)
  const admin = await loadLoginAdmin(t.adminId)
  if (!admin) return json({ error: 'Invalid or expired ticket' }, 401)
  const [state, policy] = await Promise.all([stateFor(request, admin.id), getAuthPolicy(surface)])
  const plan = planSecondFactor({ state, policy, role: admin.role, identity: t.identity ?? 'email_otp', userVerified: t.uv, surface })
  return { t, admin, state, policy, methods: plan.methods }
}

async function failed(request: Req, s: Step, method: FactorMethod, surface: Surface): Promise<void> {
  await recordSecondFactorFailure(s.admin.id, surface)
  void auditAuth({ adminId: s.admin.id, action: 'login', summary: `Failed ${FACTOR_LABELS[method]} at sign-in to ${SURFACE_NAME[surface]}`, metadata: { surface, method, outcome: 'failed' }, request })
}

async function consumeRecoveryCode(adminId: string, raw: string): Promise<boolean> {
  const candidate = raw.replace(/\s+/g, '')
  const normalized = candidate.includes('-') ? candidate : candidate.replace(/^([A-Z0-9]{5})([A-Z0-9]{5})$/, '$1-$2')
  const used = await queryOne<{ id: string }>(
    `UPDATE admin_mfa_recovery_codes SET used_at = now()
      WHERE id = (SELECT id FROM admin_mfa_recovery_codes WHERE admin_id = $1 AND code_hash = $2 AND used_at IS NULL LIMIT 1)
        AND used_at IS NULL
      RETURNING id`,
    [adminId, hashRecoveryCode(normalized)]
  )
  return !!used
}

/** Layer 2 by code: authenticator app, recovery code, text/WhatsApp or email. No method = 6 digits are TOTP, else a recovery code. */
export async function verifySecondFactorCode(request: Req, body: { ticket?: unknown; code?: unknown; method?: unknown }, surface: Surface): Promise<NextResponse> {
  const code = String(body.code ?? '').trim().toUpperCase()
  if (!code) return json({ error: 'ticket and code are required' }, 400)
  const s = await openStep(request, body.ticket, surface)
  if (s instanceof NextResponse) return s
  const method = (typeof body.method === 'string' ? body.method : /^\d{6}$/.test(code) ? 'totp' : 'recovery_code') as FactorMethod
  if (method === 'totp' && !s.admin.mfa_enabled && !s.methods.includes('totp')) return json({ error: 'MFA not enrolled' }, 400)
  if (method === 'passkey' || !s.methods.includes(method)) return json({ error: 'That sign-in method is not available here.' }, 400)
  let ok = false
  if (method === 'totp') ok = !!s.admin.mfa_secret_enc && (await verifyTotp(decryptSecret(s.admin.mfa_secret_enc), code))
  else if (method === 'recovery_code') ok = await consumeRecoveryCode(s.admin.id, code)
  else ok = await checkSecondFactorCode(s.admin.id, method, surface, code)
  if (!ok) {
    await failed(request, s, method, surface)
    return json({ error: 'Invalid code' }, 401)
  }
  await clearSecondFactorFailures(s.admin.id, surface)
  if (method === 'recovery_code') {
    void auditAuth({ adminId: s.admin.id, action: 'login', summary: 'Used a recovery code to sign in', metadata: { surface, method }, request })
  }
  const state = method === 'recovery_code' ? { ...s.state, recoveryRemaining: Math.max(0, s.state.recoveryRemaining - 1) } : s.state
  return finish(request, s.admin.id, { ...s.t, amr: [...(s.t.amr ?? [s.t.identity ?? 'email_otp']), method] }, undefined, state, s.policy)
}

/** Sends the code for a text/WhatsApp or email second factor. */
export async function sendSecondFactor(request: Req, body: { ticket?: unknown; method?: unknown }, surface: Surface): Promise<NextResponse> {
  const method = body.method
  if (method !== 'phone' && method !== 'email_otp') return json({ error: 'method must be phone or email_otp' }, 400)
  const s = await openStep(request, body.ticket, surface)
  if (s instanceof NextResponse) return s
  if (!s.methods.includes(method)) return json({ error: 'That sign-in method is not available here.' }, 400)
  const r = await sendSecondFactorCode(s.admin.id, method, surface)
  if (!r.ok) return json({ error: r.error, retryAfter: r.retryAfter }, r.status)
  return json({ sent: true, channel: r.channel, to: r.to, retryAfter: r.retryAfter })
}

/** Layer 2 by passkey: no response = the options; with one = verify and sign in. */
export async function verifySecondFactorPasskey(request: Req, body: { ticket?: unknown; challengeId?: unknown; response?: unknown }, surface: Surface): Promise<NextResponse> {
  const s = await openStep(request, body.ticket, surface)
  if (s instanceof NextResponse) return s
  if (!s.methods.includes('passkey')) return json({ error: 'That sign-in method is not available here.' }, 400)
  const rp = relyingPartyFor(request.headers, await rpName())
  if (!rp) return json({ error: 'Passkeys are not available on this address.' }, 400)
  if (!body.response) {
    const o = await passkeyAuthenticationOptions({ rp, adminId: s.admin.id, userVerification: 'preferred' })
    if (!o) return json({ error: 'No passkey is registered on this address for your account. Try another way.' }, 400)
    return json(o)
  }
  const v = await verifyPasskeyAuthentication({ rp, challengeId: body.challengeId, response: body.response, adminId: s.admin.id })
  if (!v.ok) {
    await failed(request, s, 'passkey', surface)
    return json({ error: v.error }, 401)
  }
  await clearSecondFactorFailures(s.admin.id, surface)
  return finish(request, s.admin.id, { ...s.t, amr: [...(s.t.amr ?? [s.t.identity ?? 'email_otp']), 'passkey'] }, undefined, s.state, s.policy)
}

export type IdentityGate = (admin: ResolvedAdmin) => Promise<{ ok: true; certCN?: string } | { ok: false; status: number; error: string }>

/** Layer 1 by passkey, username-less: no response = the options; with one = who it is, then layer 2. */
export async function passkeyIdentity(request: Req, body: { challengeId?: unknown; response?: unknown }, surface: Surface, gate: IdentityGate): Promise<NextResponse> {
  const rp = relyingPartyFor(request.headers, await rpName())
  if (!rp) return json({ error: 'Passkeys are not available on this address.' }, 400)
  if (!body.response) return json(await passkeyAuthenticationOptions({ rp, userVerification: 'preferred' }))
  const v = await verifyPasskeyAuthentication({ rp, challengeId: body.challengeId, response: body.response })
  if (!v.ok) return json({ error: v.error }, 401)
  const row = await queryOne<{ email: string | null }>(`SELECT u.email FROM admins a JOIN users u ON u.id = a.user_id WHERE a.id = $1`, [v.adminId])
  const admin = row?.email ? await resolveAdminByEmail(row.email) : null
  if (!admin || admin.id !== v.adminId) return json({ error: 'This passkey does not belong to an active admin.' }, 401)
  const g = await gate(admin)
  if (!g.ok) return json({ error: g.error }, g.status)
  return continueAfterIdentity(request, admin, { identity: 'passkey', userVerified: v.userVerified, certCN: g.certCN, surface })
}

async function enrollStep(request: Req, ticket: unknown): Promise<{ t: MfaTicketPayload; admin: LoginAdmin; state: AdminFactorState; policy: AuthPolicy; allowed: string[] } | NextResponse> {
  if (typeof ticket !== 'string' || !ticket) return json({ error: 'Missing ticket' }, 400)
  const t = await verifyMfaTicket(ticket, 'enroll', 'admin')
  if (!t) return json({ error: 'Invalid or expired ticket' }, 401)
  const admin = await loadLoginAdmin(t.adminId)
  if (!admin) return json({ error: 'Admin not found' }, 404)
  const [state, policy] = await Promise.all([stateFor(request, admin.id), getAuthPolicy('admin')])
  const allowed = t.verified
    ? enrollAfterVerify(state, policy, admin.role, t.amr ?? [])
    : planSecondFactor({ state, policy, role: admin.role, identity: t.identity ?? 'email_otp', userVerified: t.uv, surface: 'admin' }).enroll
  return { t, admin, state, policy, allowed }
}

/** Fresh recovery codes when the admin has none left, shown once with the response. */
async function ensureRecoveryCodes(adminId: string, state: AdminFactorState): Promise<string[] | null> {
  if (state.recoveryRemaining > 0) return null
  const codes = generateRecoveryCodes(10)
  await query(`DELETE FROM admin_mfa_recovery_codes WHERE admin_id = $1`, [adminId])
  for (const c of codes) await query(`INSERT INTO admin_mfa_recovery_codes (admin_id, code_hash) VALUES ($1, $2)`, [adminId, c.hash])
  return codes.map(c => c.plain)
}

/** Sign-in enrolment of a passkey: no response = the options; with one = save it, then sign in (or the next step). */
export async function enrollPasskeyAtSignIn(request: Req, body: { ticket?: unknown; challengeId?: unknown; response?: unknown; name?: unknown }): Promise<NextResponse> {
  const e = await enrollStep(request, body.ticket)
  if (e instanceof NextResponse) return e
  if (!e.allowed.includes('passkey')) return json({ error: 'A passkey cannot be set up from this step.' }, 400)
  const rp = relyingPartyFor(request.headers, await rpName())
  if (!rp) return json({ error: 'Passkeys are not available on this address.' }, 400)
  const display = `${e.admin.first_name || ''} ${e.admin.last_name || ''}`.trim() || e.admin.email || 'Admin'
  if (!body.response) return json(await passkeyRegistrationOptions({ adminId: e.admin.id, userName: e.admin.email || e.admin.id, displayName: display, rp }))
  const r = await verifyPasskeyRegistration({ adminId: e.admin.id, challengeId: body.challengeId, response: body.response, name: body.name, rp })
  if (!r.ok) return json({ error: r.error }, 400)
  void auditAuth({ adminId: e.admin.id, action: 'create', summary: `Added passkey "${r.name}" at sign-in`, metadata: { method: 'passkey', passkeyId: r.id }, request })
  const codes = await ensureRecoveryCodes(e.admin.id, e.state)
  const state = await loadFactorState(e.admin.id)
  return finish(request, e.admin.id, { ...e.t, amr: [...(e.t.amr ?? [e.t.identity ?? 'email_otp']), 'passkey'] }, codes ? { recovery_codes: codes } : undefined, state, e.policy)
}

/** Sign-in enrolment of an authenticator app (the secret came from enroll-start). */
export async function enrollTotpAtSignIn(request: Req, body: { ticket?: unknown; secret?: unknown; code?: unknown }): Promise<NextResponse> {
  if (!body.ticket || !body.secret || !body.code) return json({ error: 'ticket, secret and code are required' }, 400)
  if (!(await verifyMfaTicket(String(body.ticket), 'enroll', 'admin'))) return json({ error: 'Invalid or expired ticket' }, 401)
  if (!(await verifyTotp(String(body.secret), String(body.code)))) return json({ error: 'Invalid verification code' }, 401)
  const e = await enrollStep(request, body.ticket)
  if (e instanceof NextResponse) return e
  if (e.admin.mfa_enabled) return json({ error: 'Already enrolled' }, 400)
  if (!e.allowed.includes('totp')) return json({ error: 'An authenticator app cannot be set up from this step.' }, 400)
  const { encryptSecret } = await import('@/lib/auth/mfa')
  await query(`UPDATE admins SET mfa_secret_enc = $1, mfa_enabled = true, mfa_enrolled_at = now() WHERE id = $2`, [encryptSecret(String(body.secret)), e.admin.id])
  void auditAuth({ adminId: e.admin.id, action: 'create', summary: 'Set up an authenticator app at sign-in', metadata: { method: 'totp' }, request })
  const codes = await ensureRecoveryCodes(e.admin.id, { ...e.state, recoveryRemaining: 0 })
  const state = await loadFactorState(e.admin.id)
  return finish(request, e.admin.id, { ...e.t, amr: [...(e.t.amr ?? [e.t.identity ?? 'email_otp']), 'totp'] }, codes ? { recovery_codes: codes } : undefined, state, e.policy)
}
