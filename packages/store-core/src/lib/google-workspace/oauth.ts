import 'server-only'
import crypto from 'crypto'
import type { NextRequest, NextResponse } from 'next/server'
import { platformOAuthBaseUrl } from '@/lib/catalog/brand'
import { saveIntegrationCredential, getIntegrationCredential, deleteIntegrationCredential } from '@/lib/tenant-registry'
import { encryptToken, decryptToken } from '@/lib/crypto/token-cipher'
import { signAdminState, returnToAdmin, type AdminOAuthState } from '@/lib/shared/oauth-state'
import { adminReturnBase, tenantAdminBase } from '@/lib/integrations/oauth'
import { credentialOwnerId } from '@/lib/integrations/owner'
import { REVIEW_PROVIDER, providers, readConnection, workspaceConfigured } from './connection'
import { WorkspaceError } from './errors'
import { DRIVE_FILE_SCOPE, DRIVE_SCOPE, FEATURE_SCOPES, type WorkspaceFeature } from './types'
import { resilientFetch } from '@jeffi/resilience'

const WORKSPACE_SCOPES = new Set(Object.values(FEATURE_SCOPES).flat())

// Connect / disconnect. The callback is unauthenticated and cross-site, so it only parks the token
// under a one-time ticket; the admin who started the sign-in finishes it from their own session.
// That way a consent link sent to someone else can never attach their Google account to this store.

const PENDING_MS = 10 * 60_000

// The data-source callback is already registered with Google; it dispatches here on state.provider.
export const workspaceRedirectUri = () => `${platformOAuthBaseUrl()}/api/admin/data-source/google/callback`

const sha = (v: string) => crypto.createHash('sha256').update(v).digest()

export async function consentUrl(request: NextRequest, adminId: string, feature: WorkspaceFeature, review = false): Promise<string> {
  if (!workspaceConfigured()) throw new WorkspaceError('not_configured')
  const tenantId = await credentialOwnerId()
  const current = await readConnection(tenantId, review)
  const url = new URL('https://accounts.google.com/o/oauth2/v2/auth')
  url.searchParams.set('client_id', process.env.GOOGLE_OAUTH_CLIENT_ID!)
  url.searchParams.set('redirect_uri', workspaceRedirectUri())
  url.searchParams.set('response_type', 'code')
  // Keeps the features already connected by asking for their scopes again, not via include_granted_scopes:
  // that merges every earlier grant to this client (e.g. YouTube) and Google refuses the mix (invalid_request).
  const kept = (current?.scopes ?? []).filter(x => WORKSPACE_SCOPES.has(x))
  url.searchParams.set('scope', [...new Set([...FEATURE_SCOPES[feature], ...kept])].join(' '))
  url.searchParams.set('access_type', 'offline')
  url.searchParams.set('prompt', current ? 'consent' : 'select_account consent')
  if (current?.email) url.searchParams.set('login_hint', current.email)
  url.searchParams.set(
    'state',
    signAdminState({
      tenantId,
      provider: providers(review).linked,
      nonce: crypto.randomBytes(8).toString('hex'),
      returnBase: await adminReturnBase(request),
      feature,
      adminId,
    })
  )
  return url.toString()
}

async function accountEmail(accessToken: string): Promise<string | null> {
  try {
    const res = await resilientFetch('google:oauth', 'https://www.googleapis.com/drive/v3/about?fields=user(emailAddress)', {
      headers: { Authorization: `Bearer ${accessToken}` },
      signal: AbortSignal.timeout(5000),
    })
    if (!res.ok) return null
    const body = await res.json().catch(() => null)
    return typeof body?.user?.emailAddress === 'string' ? body.user.emailAddress : null
  } catch {
    return null
  }
}

/** Google's return. `state` is already verified and its provider is google_workspace or the review slot. */
export async function workspaceCallback(params: URLSearchParams, state: AdminOAuthState): Promise<NextResponse> {
  const back = `${await tenantAdminBase(state)}/drive`
  const go = (hash: string) => returnToAdmin(`${back}#${hash}`)
  const fail = (code: string) => go(`google_error=${encodeURIComponent(code.slice(0, 60))}`)

  const denied = params.get('error')
  if (denied) return fail(denied)
  const code = params.get('code')
  if (!code || !state.adminId) return fail('missing_params')
  if (!workspaceConfigured()) return fail('not_configured')

  try {
    const res = await resilientFetch('google:oauth', 'https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        code,
        client_id: process.env.GOOGLE_OAUTH_CLIENT_ID!,
        client_secret: process.env.GOOGLE_OAUTH_CLIENT_SECRET!,
        redirect_uri: workspaceRedirectUri(),
        grant_type: 'authorization_code',
      }),
    })
    const data = await res.json().catch(() => null)
    if (!res.ok || !data?.refresh_token) {
      console.error('[google-workspace] token exchange failed', { status: res.status, error: data?.error })
      return fail('exchange_failed')
    }
    const scopes = typeof data.scope === 'string' ? data.scope.split(/\s+/).filter(Boolean) : []
    // Granular consent lets the user untick a box: nothing works without at least one Drive scope.
    if (!scopes.includes(DRIVE_FILE_SCOPE) && !scopes.includes(DRIVE_SCOPE)) return fail('scope_denied')

    const ticket = crypto.randomBytes(32).toString('base64url')
    const expires = Date.now() + PENDING_MS
    await saveIntegrationCredential({
      tenantId: state.tenantId,
      provider: providers(state.provider === REVIEW_PROVIDER).pending,
      label: 'Google Workspace (waiting to finish)',
      configEnc: encryptToken(
        JSON.stringify({
          oauth_refresh_token: data.refresh_token,
          scopes,
          email: await accountEmail(String(data.access_token || '')),
          ticket: sha(ticket).toString('hex'),
          admin_id: state.adminId,
          expires,
        })
      ),
      expiresAt: new Date(expires),
    })
    // In the fragment: it never reaches a server log or a Referer header.
    return go(`google=${ticket}`)
  } catch (err) {
    console.error('[google-workspace] callback failed', (err as Error).message)
    return fail('save_failed')
  }
}

export async function finishConnect(adminId: string, ticket: string, review = false): Promise<{ email: string | null }> {
  const expired = () => new WorkspaceError('invalid', 'This Google sign-in has expired. Connect again.')
  const tenantId = await credentialOwnerId()
  const slot = providers(review)
  const row = await getIntegrationCredential(tenantId, slot.pending)
  if (!row) throw expired()
  let pending: { oauth_refresh_token?: string; scopes?: string[]; email?: string | null; ticket?: string; admin_id?: string; expires?: number }
  try {
    pending = JSON.parse(decryptToken(row.config_enc))
  } catch {
    throw expired()
  }
  const want = Buffer.from(String(pending.ticket || ''), 'hex')
  const got = sha(ticket)
  if (want.length !== got.length || !crypto.timingSafeEqual(want, got)) throw expired()
  if (pending.admin_id !== adminId || !pending.oauth_refresh_token || !(Number(pending.expires) > Date.now())) throw expired()

  const current = await readConnection(tenantId, review)
  // The review slot is whichever reviewer signs in now.
  if (!review && current?.email && pending.email && current.email.toLowerCase() !== pending.email.toLowerCase()) {
    await deleteIntegrationCredential(tenantId, slot.pending)
    throw new WorkspaceError('invalid', 'A different Google account is already linked. Disconnect it before linking another one.')
  }
  const email = pending.email ?? (review ? null : current?.email) ?? null
  await saveIntegrationCredential({
    tenantId,
    provider: slot.linked,
    label: review ? 'Google Workspace (app review)' : 'Google Workspace',
    configEnc: encryptToken(JSON.stringify({ oauth_refresh_token: pending.oauth_refresh_token })),
    meta: { connected_via: 'oauth', connected_by: adminId, scopes: pending.scopes ?? [], ...(email ? { account_email: email } : {}) },
  })
  await deleteIntegrationCredential(tenantId, slot.pending)
  return { email }
}

/** Revoke at Google, then forget. Google revokes the account's whole grant to this app. */
export async function disconnectWorkspace(review = false): Promise<{ revoked: boolean }> {
  const tenantId = await credentialOwnerId()
  const slot = providers(review)
  const current = await readConnection(tenantId, review)
  let revoked = false
  if (current) {
    revoked = await resilientFetch('google:oauth', 'https://oauth2.googleapis.com/revoke', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ token: current.refreshToken }),
      signal: AbortSignal.timeout(10_000),
    })
      .then(r => r.ok)
      .catch(() => false)
  }
  await deleteIntegrationCredential(tenantId, slot.linked)
  await deleteIntegrationCredential(tenantId, slot.pending)
  return { revoked }
}
