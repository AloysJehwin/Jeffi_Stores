import 'server-only'
import { NextResponse } from 'next/server'
import QRCode from 'qrcode'
import { query, queryOne } from '@/lib/shared/db'
import { buildOtpauthUrl, decryptSecret, encryptSecret, generateRecoveryCodes, generateTotpSecret, verifyTotp } from '@/lib/auth/mfa'
import { auditAuth, clearSecondFactorFailures, getAuthPolicy, loadFactorState, recordSecondFactorFailure, savePreferences, secondFactorLockedFor, storedAuthPolicyRow, type AdminFactorState } from '@/lib/auth/admin-factors'
import { markStepUp, sessionAuth, sessionAuthAvailable, stepUpFresh } from '@/lib/auth/admin-session-auth'
import { maskMobile } from '@/lib/auth/admin-mobile'
import { revokeAllForPrincipal } from '@/lib/auth/auth-sessions'
import { hasScope } from '@/lib/auth/scopes'
import {
  FACTOR_LABELS,
  normalizePreferences,
  orderedFactors,
  removalBlocked,
  stepUpMethods,
  type SecondFactor,
  type StepUpGroup,
  type Surface,
} from '@/lib/auth/factors'
import {
  countPasskeys,
  deletePasskey,
  listPasskeys,
  passkeyAuthenticationOptions,
  passkeyRegistrationOptions,
  relyingPartyFor,
  renamePasskey,
  verifyPasskeyAuthentication,
  verifyPasskeyRegistration,
} from '@/lib/auth/passkeys'

// A signed-in admin's own sign-in methods (Account security), step-ups for sensitive changes and an owner's reset of
// another admin. The sign-in policy itself is the platform's, set in the controller. Every change is audited.

export interface SecurityAdmin {
  adminId: string
  role: string
  scopes?: string[]
  sessionId?: string
  email?: string
}

type Req = Request
const json = (body: unknown, status = 200) => NextResponse.json(body, { status })

async function rpName(): Promise<string> {
  try {
    const { currentBrandNameAsync } = await import('@/lib/catalog/brand')
    const brand = (await currentBrandNameAsync()).trim()
    return brand ? `${brand} Admin` : 'Admin'
  } catch {
    return 'Admin'
  }
}

/** Factor state for this host: only passkeys made for its relying party count, as at sign-in (a store can have two
 *  admin hosts, and a passkey made on one never signs in on the other). */
export async function factorStateHere(request: Req, adminId: string): Promise<AdminFactorState> {
  const state = await loadFactorState(adminId)
  if (!state.passkeys) return state
  const rp = relyingPartyFor(request.headers)
  if (!rp) return { ...state, passkeys: 0 }
  const here = await countPasskeys(adminId, rp.rpID).catch(() => state.passkeys)
  return { ...state, passkeys: here }
}

// ── Step-up ──

/**
 * null = go ahead. A 403 with step_up_required tells the page to confirm with a passkey or authenticator code and retry.
 * 'security' always needs one; other groups only when the policy switched them on. A token or service account
 * cannot step up, so it is refused for a group that needs one.
 */
export async function requireStepUp(request: Req, admin: Pick<SecurityAdmin, 'adminId' | 'sessionId'>, group: StepUpGroup, surface: Surface = 'admin'): Promise<NextResponse | null> {
  void request
  const policy = await getAuthPolicy(surface)
  if (group !== 'security' && !policy.stepUp.includes(group)) return null
  if (!admin.sessionId) return json({ error: 'This change needs a signed-in browser session.' }, 403)
  const s = await sessionAuth(admin.sessionId)
  if (stepUpFresh(s, policy.stepUpMinutes)) return null
  if (!s && !(await sessionAuthAvailable())) return null
  const state = await loadFactorState(admin.adminId)
  return json({ error: 'Confirm it’s you to continue.', step_up_required: true, methods: stepUpMethods(state, policy) }, 403)
}

/** The step-up choices, with passkey options ready when the admin has one here. */
export async function stepUpChallenge(request: Req, admin: SecurityAdmin, surface: Surface = 'admin'): Promise<NextResponse> {
  const [state, policy] = await Promise.all([loadFactorState(admin.adminId), getAuthPolicy(surface)])
  const methods = stepUpMethods(state, policy)
  let passkey: Awaited<ReturnType<typeof passkeyAuthenticationOptions>> = null
  if (methods.includes('passkey')) {
    const rp = relyingPartyFor(request.headers, await rpName())
    if (rp) passkey = await passkeyAuthenticationOptions({ rp, adminId: admin.adminId, userVerification: 'preferred' })
  }
  return json({ methods: passkey ? methods : methods.filter(m => m !== 'passkey'), passkey })
}

export async function stepUpVerify(request: Req, admin: SecurityAdmin, body: { method?: unknown; code?: unknown; challengeId?: unknown; response?: unknown }, surface: Surface = 'admin'): Promise<NextResponse> {
  if (!admin.sessionId) return json({ error: 'This change needs a signed-in browser session.' }, 403)
  const locked = await secondFactorLockedFor(admin.adminId, surface)
  if (locked) return json({ error: `Too many wrong codes. Try again in ${Math.ceil(locked / 60)} min.`, retryAfter: locked }, 429)
  const [state, policy] = await Promise.all([loadFactorState(admin.adminId), getAuthPolicy(surface)])
  const method = body.method as SecondFactor
  if (!stepUpMethods(state, policy).includes(method)) return json({ error: 'That method is not available.' }, 400)
  let ok = false
  if (method === 'totp') {
    const row = await queryOne<{ mfa_secret_enc: string | null }>(`SELECT mfa_secret_enc FROM admins WHERE id = $1`, [admin.adminId])
    ok = !!row?.mfa_secret_enc && (await verifyTotp(decryptSecret(row.mfa_secret_enc), String(body.code ?? '')))
  } else if (method === 'passkey') {
    const rp = relyingPartyFor(request.headers, await rpName())
    ok = !!rp && (await verifyPasskeyAuthentication({ rp, challengeId: body.challengeId, response: body.response, adminId: admin.adminId })).ok
  }
  if (!ok) {
    await recordSecondFactorFailure(admin.adminId, surface)
    void auditAuth({ adminId: admin.adminId, action: 'login', summary: `Failed ${FACTOR_LABELS[method]} step-up`, i18n: { key: 'signIn.stepUpFailed', params: { factor: method } }, metadata: { surface, method, outcome: 'failed', step_up: true }, request })
    return json({ error: method === 'totp' ? 'Invalid code' : 'That passkey could not be verified.' }, 401)
  }
  await clearSecondFactorFailures(admin.adminId, surface)
  await markStepUp(admin.sessionId, admin.adminId, method)
  void auditAuth({ adminId: admin.adminId, action: 'login', summary: `Confirmed with ${FACTOR_LABELS[method]} (step-up)`, i18n: { key: 'signIn.stepUp', params: { factor: method } }, metadata: { surface, method, step_up: true }, request })
  return json({ ok: true })
}

// ── Overview ──

export async function securityOverview(request: Req, admin: SecurityAdmin, surface: Surface = 'admin') {
  const [state, policy, stored, passkeys, session] = await Promise.all([
    factorStateHere(request, admin.adminId),
    getAuthPolicy(surface),
    storedAuthPolicyRow(surface),
    listPasskeys(admin.adminId),
    sessionAuth(admin.sessionId),
  ])
  const rp = relyingPartyFor(request.headers)
  return {
    methods: {
      passkey: { passkeys: passkeys.map(p => ({ ...p, usableHere: !!rp && p.rp_id === rp.rpID })) },
      totp: { enabled: state.totp, enrolledAt: state.totpEnrolledAt },
      phone: { verified: !!state.mobile, number: state.mobile ? maskMobile(state.mobile) : null, on: state.preferred.includes('phone') },
      email_otp: { address: state.email, on: state.preferred.includes('email_otp') },
      recovery_code: { remaining: state.recoveryRemaining },
    },
    // What sign-in on this address will ask, in order: a passkey made on another address is left out.
    order: orderedFactors(state, policy),
    policy,
    policyCustomised: !!stored,
    policyUpdatedAt: stored?.updatedAt ?? null,
    passkeysHere: !!rp,
    session: session ? { methods: session.methods, stepUpAt: session.step_up_at, signedInAt: session.created_at } : null,
  }
}

// ── Changes to one's own methods (each needs a fresh step-up) ──

export async function savePreferredOrder(request: Req, admin: SecurityAdmin, raw: unknown): Promise<NextResponse> {
  const methods = normalizePreferences(raw)
  const [state, policy] = await Promise.all([factorStateHere(request, admin.adminId), getAuthPolicy('admin')])
  // No passkey on this address, so the page didn't list it: keep its place for the address it was made on.
  const kept = state.preferred.indexOf('passkey')
  if (!state.passkeys && kept >= 0 && !methods.includes('passkey') && policy.allowedMethods.includes('passkey')) methods.splice(Math.min(kept, methods.length), 0, 'passkey')
  if (methods.includes('phone') && !state.phone) return json({ error: 'Verify a mobile number before using text or WhatsApp codes.' }, 400)
  const disallowed = methods.find(m => !policy.allowedMethods.includes(m))
  if (disallowed) return json({ error: `${FACTOR_LABELS[disallowed]} is switched off by the platform’s sign-in policy.` }, 400)
  for (const m of ['phone', 'email_otp'] as const) {
    if (state.preferred.includes(m) && !methods.includes(m)) {
      const blocked = removalBlocked(state, policy, admin.role, m)
      if (blocked) return json({ error: blocked }, 409)
    }
  }
  await savePreferences(admin.adminId, methods)
  void auditAuth({ adminId: admin.adminId, action: 'update', summary: `Sign-in order: ${methods.map(m => FACTOR_LABELS[m]).join(', ') || 'default'}`, i18n: { key: methods.length ? 'signIn.order' : 'signIn.orderDefault', params: { order: methods.join(',') } }, metadata: { methods }, request })
  return json({ ok: true, order: orderedFactors({ ...state, preferred: methods }, policy) })
}

export async function addPasskey(request: Req, admin: SecurityAdmin, body: { challengeId?: unknown; response?: unknown; name?: unknown }): Promise<NextResponse> {
  const policy = await getAuthPolicy('admin')
  if (!policy.allowedMethods.includes('passkey')) return json({ error: 'Passkeys are switched off by the platform’s sign-in policy.' }, 400)
  const rp = relyingPartyFor(request.headers, await rpName())
  if (!rp) return json({ error: 'Passkeys are not available on this address.' }, 400)
  if (!body.response) {
    const row = await queryOne<{ email: string | null; first_name: string | null; last_name: string | null }>(
      `SELECT u.email, u.first_name, u.last_name FROM admins a LEFT JOIN users u ON u.id = a.user_id WHERE a.id = $1`,
      [admin.adminId]
    )
    const display = `${row?.first_name || ''} ${row?.last_name || ''}`.trim() || row?.email || 'Admin'
    return json(await passkeyRegistrationOptions({ adminId: admin.adminId, userName: row?.email || admin.adminId, displayName: display, rp }))
  }
  const r = await verifyPasskeyRegistration({ adminId: admin.adminId, challengeId: body.challengeId, response: body.response, name: body.name, rp })
  if (!r.ok) return json({ error: r.error }, 400)
  void auditAuth({ adminId: admin.adminId, action: 'create', summary: `Added passkey "${r.name}"`, i18n: { key: 'signIn.passkeyAdded', params: { name: r.name } }, metadata: { method: 'passkey', passkeyId: r.id }, request })
  return json({ ok: true, id: r.id, name: r.name })
}

export async function renameOwnPasskey(request: Req, admin: SecurityAdmin, id: string, name: unknown): Promise<NextResponse> {
  if (!(await renamePasskey(admin.adminId, id, name))) return json({ error: 'Passkey not found' }, 404)
  void auditAuth({ adminId: admin.adminId, action: 'update', summary: 'Renamed a passkey', i18n: { key: 'signIn.passkeyRenamed' }, metadata: { method: 'passkey', passkeyId: id }, request })
  return json({ ok: true })
}

export async function removeOwnPasskey(request: Req, admin: SecurityAdmin, id: string): Promise<NextResponse> {
  // Counted per relying party: a passkey made for another host of the store doesn't sign in here.
  const rp = relyingPartyFor(request.headers)
  const [state, policy, n, target] = await Promise.all([
    loadFactorState(admin.adminId),
    getAuthPolicy('admin'),
    countPasskeys(admin.adminId, rp?.rpID),
    queryOne<{ rp_id: string }>(`SELECT rp_id FROM admin_passkeys WHERE id = $1 AND admin_id = $2`, [id, admin.adminId]),
  ])
  if (!target) return json({ error: 'Passkey not found' }, 404)
  const blocked = removalBlocked({ ...state, passkeys: n }, policy, admin.role, 'passkey', target.rp_id === rp?.rpID ? Math.max(0, n - 1) : n)
  if (blocked) return json({ error: blocked }, 409)
  const gone = await deletePasskey(admin.adminId, id)
  if (!gone) return json({ error: 'Passkey not found' }, 404)
  void auditAuth({ adminId: admin.adminId, action: 'delete', summary: `Removed passkey "${gone.name}"`, i18n: { key: 'signIn.passkeyRemoved', params: { name: gone.name } }, metadata: { method: 'passkey', passkeyId: id }, request })
  return json({ ok: true })
}

/** A new authenticator secret to scan; nothing is saved until confirmTotp. */
export async function startTotp(admin: SecurityAdmin): Promise<NextResponse> {
  const policy = await getAuthPolicy('admin')
  if (!policy.allowedMethods.includes('totp')) return json({ error: 'Authenticator apps are switched off by the platform’s sign-in policy.' }, 400)
  const row = await queryOne<{ email: string | null }>(`SELECT u.email FROM admins a LEFT JOIN users u ON u.id = a.user_id WHERE a.id = $1`, [admin.adminId])
  const secret = await generateTotpSecret()
  const otpauthUrl = await buildOtpauthUrl(row?.email || admin.adminId, secret)
  return json({ secret, otpauth_url: otpauthUrl, qr_data_url: await QRCode.toDataURL(otpauthUrl, { width: 240 }) })
}

/** Sets up (or replaces) the authenticator app once a code from it checks out. */
export async function confirmTotp(request: Req, admin: SecurityAdmin, secret: unknown, code: unknown): Promise<NextResponse> {
  if (typeof secret !== 'string' || !secret || typeof code !== 'string') return json({ error: 'secret and code are required' }, 400)
  if (!(await verifyTotp(secret, code))) return json({ error: 'Invalid verification code' }, 401)
  const had = await queryOne<{ mfa_enabled: boolean }>(`SELECT mfa_enabled FROM admins WHERE id = $1`, [admin.adminId])
  await query(`UPDATE admins SET mfa_secret_enc = $1, mfa_enabled = true, mfa_enrolled_at = now() WHERE id = $2`, [encryptSecret(secret), admin.adminId])
  void auditAuth({ adminId: admin.adminId, action: had?.mfa_enabled ? 'update' : 'create', summary: had?.mfa_enabled ? 'Replaced the authenticator app' : 'Set up an authenticator app', i18n: { key: had?.mfa_enabled ? 'signIn.totpReplaced' : 'signIn.totpSetUp' }, metadata: { method: 'totp' }, request })
  const state = await loadFactorState(admin.adminId)
  const recovery_codes = state.recoveryRemaining ? undefined : await writeRecoveryCodes(admin.adminId)
  return json({ ok: true, recovery_codes })
}

export async function removeTotp(request: Req, admin: SecurityAdmin): Promise<NextResponse> {
  const [state, policy] = await Promise.all([loadFactorState(admin.adminId), getAuthPolicy('admin')])
  if (!state.totp) return json({ error: 'No authenticator app is set up.' }, 400)
  const blocked = removalBlocked(state, policy, admin.role, 'totp')
  if (blocked) return json({ error: blocked }, 409)
  await query(`UPDATE admins SET mfa_secret_enc = NULL, mfa_enabled = false, mfa_enrolled_at = NULL WHERE id = $1`, [admin.adminId])
  void auditAuth({ adminId: admin.adminId, action: 'delete', summary: 'Removed the authenticator app', i18n: { key: 'signIn.totpRemoved' }, metadata: { method: 'totp' }, request })
  return json({ ok: true })
}

async function writeRecoveryCodes(adminId: string): Promise<string[]> {
  const codes = generateRecoveryCodes(10)
  await query(`DELETE FROM admin_mfa_recovery_codes WHERE admin_id = $1`, [adminId])
  for (const c of codes) await query(`INSERT INTO admin_mfa_recovery_codes (admin_id, code_hash) VALUES ($1, $2)`, [adminId, c.hash])
  return codes.map(c => c.plain)
}

/** New recovery codes (the old ones stop working); shown once. */
export async function regenerateRecoveryCodes(request: Req, admin: SecurityAdmin): Promise<NextResponse> {
  const state = await loadFactorState(admin.adminId)
  if (!state.totp && state.passkeys === 0) return json({ error: 'Set up a passkey or an authenticator app first.' }, 400)
  const codes = await writeRecoveryCodes(admin.adminId)
  void auditAuth({ adminId: admin.adminId, action: 'update', summary: 'Generated new recovery codes', i18n: { key: 'signIn.recoveryCodes' }, metadata: { method: 'recovery_code' }, request })
  return json({ recovery_codes: codes })
}

// ── Owner: resetting another admin ──

/** An owner resets another admin who lost their factors: passkeys, authenticator, recovery codes and sessions go. */
export async function resetAdminFactors(request: Req, actor: SecurityAdmin, targetId: string): Promise<NextResponse> {
  if (!hasScope(actor.role, actor.scopes ?? [], 'team:write')) return json({ error: 'Unauthorized' }, 403)
  if (targetId === actor.adminId) return json({ error: 'Cannot reset your own MFA' }, 400)
  const target = await queryOne<{ id: string; role: string; email: string | null }>(
    `SELECT a.id, a.role, u.email FROM admins a LEFT JOIN users u ON u.id = a.user_id WHERE a.id = $1 AND a.is_active = true`,
    [targetId]
  )
  if (!target) return json({ error: 'Admin not found' }, 404)
  await query(`UPDATE admins SET mfa_secret_enc = NULL, mfa_enabled = false, mfa_enrolled_at = NULL WHERE id = $1`, [targetId])
  await query(`DELETE FROM admin_mfa_recovery_codes WHERE admin_id = $1`, [targetId])
  await query(`DELETE FROM admin_passkeys WHERE admin_id = $1`, [targetId]).catch(() => {})
  await query(`DELETE FROM admin_mfa_preferences WHERE admin_id = $1`, [targetId]).catch(() => {})
  const revoked = await revokeAllForPrincipal('admin', targetId).catch(() => 0)
  void auditAuth({
    adminId: targetId,
    actorId: actor.adminId,
    action: 'update',
    summary: `Reset the sign-in methods of ${target.email || targetId}`,
    i18n: { key: 'signIn.reset', params: { target: target.email || targetId } },
    metadata: { reset: true, sessionsRevoked: revoked },
    request,
  })
  return json({ success: true })
}

