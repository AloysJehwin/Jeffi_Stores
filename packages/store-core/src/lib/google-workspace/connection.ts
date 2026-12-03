import 'server-only'
import { getIntegrationCredential } from '@/lib/tenant-registry'
import { decryptToken } from '@/lib/crypto/token-cipher'
import { credentialOwnerId } from '@/lib/integrations/owner'
import { googleOAuthAccessToken } from '@/lib/integrations/resolve'
import { WorkspaceError } from './errors'
import { hasFeature, type WorkspaceFeature, type WorkspaceStatus } from './types'

// The store's linked Google account. Its own provider row, so it never replaces the Merchant, Ads or
// sheet-sync tokens.

export const WORKSPACE_PROVIDER = 'google_workspace'
export const PENDING_PROVIDER = 'google_workspace_pending'

export interface WorkspaceConnection {
  tenantId: string
  refreshToken: string
  email: string | null
  scopes: string[]
}

export const workspaceConfigured = () => !!(process.env.GOOGLE_OAUTH_CLIENT_ID && process.env.GOOGLE_OAUTH_CLIENT_SECRET)

export async function readConnection(tenantId?: string): Promise<WorkspaceConnection | null> {
  const id = tenantId ?? (await credentialOwnerId())
  const row = await getIntegrationCredential(id, WORKSPACE_PROVIDER)
  if (!row) return null
  try {
    const config = JSON.parse(decryptToken(row.config_enc))
    if (!config?.oauth_refresh_token) return null
    return {
      tenantId: id,
      refreshToken: String(config.oauth_refresh_token),
      email: typeof row.meta?.account_email === 'string' ? row.meta.account_email : null,
      scopes: Array.isArray(row.meta?.scopes) ? row.meta.scopes.map(String) : [],
    }
  } catch (err) {
    console.error('[google-workspace] stored credential unreadable', (err as Error).message)
    return null
  }
}

export async function workspaceStatus(canManage: boolean): Promise<WorkspaceStatus> {
  const c = await readConnection()
  const on = (f: WorkspaceFeature) => !!c && hasFeature(c.scopes, f)
  return {
    configured: workspaceConfigured(),
    connected: !!c,
    // The linked address only for who may manage the link.
    email: canManage ? (c?.email ?? null) : null,
    features: { sheets: on('base'), drive: on('drive'), docs: on('docs') },
    canManage,
  }
}

/** A fresh access token for one feature, or a WorkspaceError telling the UI what to ask for. */
export async function workspaceToken(feature: WorkspaceFeature): Promise<string> {
  if (!workspaceConfigured()) throw new WorkspaceError('not_configured')
  const c = await readConnection()
  if (!c) throw new WorkspaceError('not_connected', undefined, feature)
  if (!hasFeature(c.scopes, feature)) throw new WorkspaceError('scope_missing', undefined, feature)
  try {
    return (await googleOAuthAccessToken(c.refreshToken, 'Google Workspace')).token
  } catch (err) {
    if (/invalid_grant|expired|revoked/i.test((err as Error).message)) throw new WorkspaceError('reconnect', undefined, feature)
    throw new WorkspaceError('google')
  }
}
