import 'server-only'
import { createFormatters } from '@jeffi/i18n'
import { queryMany } from '@/lib/shared/db'
import { INDIA_REGION } from '@/lib/region/store-region'
import { getStoreRegion } from '@/lib/region/store-region-server'
import { createAdminNotification } from '@/lib/shared/admin-notify'
import { billingTenantId } from '@/lib/tenancy/tenant-context'
import { MetaGraphError } from './meta-graph'
import { getTenantSender, updateSenderMeta } from './tenant-senders'

// The store's WhatsApp business token comes from Embedded Signup. The platform's configuration (Meta's "60-day expiry
// token" template) gives a system-user token that expires after 60 days, so the app owns the refresh: the expiry is
// kept on the sender row, the owners get a bell 7 days before and once it has lapsed, a Graph 190 marks the link for
// reconnecting, and Embedded Signup again for the same number replaces the token in place (meta-connect.ts).

export const TOKEN_DAYS = 60
export const WARN_DAYS = 7
const DAY = 86_400_000

export interface TokenState {
  expiresAt: string | null
  /** Meta rejected the token (190), or it is past its expiry. */
  needsReconnect: boolean
  /** Within WARN_DAYS of the expiry. */
  expiringSoon: boolean
  reason: string | null
}

export function tokenState(meta: Record<string, unknown>, now = Date.now()): TokenState {
  const expiresAt = typeof meta.token_expires_at === 'string' && meta.token_expires_at ? meta.token_expires_at : null
  const t = expiresAt ? Date.parse(expiresAt) : NaN
  const expired = Number.isFinite(t) && t <= now
  const flagged = meta.needs_reconnect === true
  return {
    expiresAt,
    needsReconnect: flagged || expired,
    expiringSoon: !flagged && !expired && Number.isFinite(t) && t - now <= WARN_DAYS * DAY,
    reason: flagged ? (typeof meta.reconnect_reason === 'string' && meta.reconnect_reason) || 'Meta no longer accepts the link' : expired ? 'The link expired' : null,
  }
}

/** debug_token's expires_at (seconds; 0 = never) as an ISO instant; unknown → now + 60 days. */
export function expiryFrom(expiresAtSec: number | null | undefined, now = Date.now()): string | null {
  if (expiresAtSec === 0) return null
  if (typeof expiresAtSec === 'number' && expiresAtSec > 0) return new Date(expiresAtSec * 1000).toISOString()
  return new Date(now + TOKEN_DAYS * DAY).toISOString()
}

/** Graph's OAuthException: the token is invalid, expired or revoked. */
export const isMetaAuthError = (e: unknown): boolean => e instanceof MetaGraphError && e.code === 190

const tenantOf = (): Promise<string> => billingTenantId()

// The expiry day as the store's owners read it: in its own time zone.
async function day(iso: string): Promise<string> {
  const { timeZone } = await getStoreRegion().catch(() => INDIA_REGION)
  return createFormatters('en', { timeZone }).date(iso, { day: 'numeric', month: 'short', year: 'numeric' })
}

async function notifyOwners(kind: 'soon' | 'expired', message: string): Promise<void> {
  const owners = await queryMany<{ id: string }>(`SELECT id::text FROM admins WHERE role = 'super_admin' AND is_active IS NOT FALSE`).catch(() => [])
  for (const o of owners) {
    await createAdminNotification({
      type: kind === 'soon' ? 'wa_token_expiring' : 'wa_token_expired',
      category: 'support',
      title: kind === 'soon' ? 'Reconnect WhatsApp this week' : 'Reconnect WhatsApp',
      message,
      link: '/admin/whatsapp',
      severity: kind === 'soon' ? 'warning' : 'critical',
      recipientAdminId: o.id,
    })
  }
}

const EXPIRED_TEXT = 'Meta stopped accepting your WhatsApp link, so messages can no longer be sent or received here. Open WhatsApp and press Reconnect: your chats, number and templates stay as they are.'

/** A Graph call with the store's own token failed: on a 190 the link is marked for reconnecting (once) and the owners are told. Never throws. */
export async function reportMetaAuthError(err: unknown): Promise<void> {
  if (!isMetaAuthError(err)) return
  try {
    const tenantId = await tenantOf()
    const row = await getTenantSender(tenantId, 'whatsapp', 'inbox')
    if (row?.provider !== 'meta' || row.meta?.needs_reconnect === true) return
    const now = new Date().toISOString()
    await updateSenderMeta(tenantId, 'whatsapp', 'inbox', {
      needs_reconnect: true,
      reconnect_reason: (err as Error).message.slice(0, 300),
      reconnect_flagged_at: now,
      token_alert_expired: now,
    })
    await notifyOwners('expired', EXPIRED_TEXT)
  } catch (e) {
    console.error('[meta-token] could not flag the link', e instanceof Error ? e.message : e)
  }
}

/** Per store, from the every-minute sweep: one bell WARN_DAYS before the expiry and one once it has lapsed. */
export async function sweepTokenExpiry(now = Date.now()): Promise<'none' | 'soon' | 'expired'> {
  const tenantId = await tenantOf()
  const row = await getTenantSender(tenantId, 'whatsapp', 'inbox').catch(() => null)
  if (row?.provider !== 'meta') return 'none'
  const meta = row.meta ?? {}
  const s = tokenState(meta, now)
  const stamp = new Date(now).toISOString()
  if (s.needsReconnect && !meta.token_alert_expired) {
    await updateSenderMeta(tenantId, 'whatsapp', 'inbox', { token_alert_expired: stamp })
    await notifyOwners('expired', EXPIRED_TEXT)
    return 'expired'
  }
  if (s.expiringSoon && !meta.token_alert_soon && s.expiresAt) {
    await updateSenderMeta(tenantId, 'whatsapp', 'inbox', { token_alert_soon: stamp })
    await notifyOwners('soon', `Your WhatsApp link expires on ${await day(s.expiresAt)} (Meta renews it every ${TOKEN_DAYS} days). Open WhatsApp and press Reconnect before then so messages keep flowing.`)
    return 'soon'
  }
  return 'none'
}
