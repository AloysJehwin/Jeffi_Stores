import { query, queryOne } from '@/lib/shared/db'
import { decryptToken, encryptToken } from '@/lib/crypto/token-cipher'
import { refreshAccessToken, revokeToken, CALENDAR_SCOPE, GMAIL_SEND_SCOPE, type CodeExchange } from '@/lib/google/oauth'
import { TeamHubError } from './types'

export interface GoogleStatus {
  connected: boolean
  email: string | null
  calendar: boolean
  gmail: boolean
  connectedAt: string | null
  lastError: string | null
}

export const NOT_CONNECTED: GoogleStatus = { connected: false, email: null, calendar: false, gmail: false, connectedAt: null, lastError: null }

export async function googleStatus(adminId: string): Promise<GoogleStatus> {
  const r = await queryOne<any>(`SELECT google_email, scopes, connected_at, last_error FROM team_google_accounts WHERE admin_id = $1`, [adminId])
  if (!r) return NOT_CONNECTED
  const scopes: string[] = r.scopes ?? []
  return { connected: true, email: r.google_email, calendar: scopes.includes(CALENDAR_SCOPE), gmail: scopes.includes(GMAIL_SEND_SCOPE), connectedAt: r.connected_at, lastError: r.last_error ?? null }
}

export async function saveGoogleAccount(adminId: string, x: CodeExchange): Promise<void> {
  if (!x.email) throw new TeamHubError(400, 'Google did not share an email address')
  if (!x.scopes.includes(CALENDAR_SCOPE) && !x.scopes.includes(GMAIL_SEND_SCOPE)) throw new TeamHubError(400, 'Allow calendar or email access to connect Google')
  await query(
    `INSERT INTO team_google_accounts (admin_id, google_email, refresh_token_enc, scopes, connected_at, last_error)
     VALUES ($1, $2, $3, $4::text[], now(), NULL)
     ON CONFLICT (admin_id) DO UPDATE SET google_email = EXCLUDED.google_email, refresh_token_enc = EXCLUDED.refresh_token_enc,
       scopes = EXCLUDED.scopes, connected_at = now(), last_error = NULL`,
    [adminId, x.email, encryptToken(x.refreshToken), x.scopes]
  )
}

export async function disconnectGoogle(adminId: string): Promise<{ revoked: boolean }> {
  const r = await queryOne<{ refresh_token_enc: string }>(`SELECT refresh_token_enc FROM team_google_accounts WHERE admin_id = $1`, [adminId])
  let revoked = false
  if (r) {
    try {
      revoked = await revokeToken(decryptToken(r.refresh_token_enc))
    } catch {
      /* unreadable token: forget it anyway */
    }
  }
  await query(`DELETE FROM team_google_accounts WHERE admin_id = $1`, [adminId])
  return { revoked }
}

/** A fresh access token for the member's Google, or null when they have not connected. A revoked grant is recorded and thrown. */
export async function accessTokenFor(adminId: string, scope?: string): Promise<{ token: string; email: string } | null> {
  const r = await queryOne<any>(`SELECT google_email, refresh_token_enc, scopes FROM team_google_accounts WHERE admin_id = $1`, [adminId])
  if (!r) return null
  if (scope && !(r.scopes ?? []).includes(scope)) throw new TeamHubError(409, 'Reconnect Google and allow this permission')
  try {
    const { accessToken } = await refreshAccessToken(decryptToken(r.refresh_token_enc))
    return { token: accessToken, email: r.google_email }
  } catch (err: any) {
    await query(`UPDATE team_google_accounts SET last_error = $2 WHERE admin_id = $1`, [adminId, String(err?.message ?? 'refresh failed').slice(0, 300)])
    throw new TeamHubError(409, 'Google access expired. Reconnect Google.')
  }
}
