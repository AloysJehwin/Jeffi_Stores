import 'server-only'
import { messagingTenant, serviceToken } from '@/lib/messaging/library'
import { smsLinkUrl } from '@/lib/shared/sms-links'
import { resilientFetch } from '@jeffi/resilience'

// First-party short links. messaging-service writes the row (main DB); img.<root> redirects it.

const MESSAGING_URL = (process.env.MESSAGING_URL || 'http://localhost:3101').replace(/\/$/, '')
const SHORT_LINK_BASE = () => process.env.SHORT_LINK_BASE || `https://img.${process.env.PLATFORM_ROOT_DOMAIN || 'jeffistores.in'}`

/** A short-link code for the destination, or null when messaging-service can't make one. */
export async function createShortLinkCode(destination: string, kind = 'page'): Promise<string | null> {
  const { tenantId, slug } = await messagingTenant()
  const r = await resilientFetch('messaging', `${MESSAGING_URL}/short-links`, {
    method: 'POST',
    headers: { authorization: `Bearer ${serviceToken(tenantId, slug)}`, 'content-type': 'application/json' },
    body: JSON.stringify({ destination_url: destination, kind }),
  }).catch(() => null)
  return r?.ok ? ((await r.json().catch(() => null))?.code ?? null) : null
}

/** The SMS form of a link, https://img.<root>/JEFFIS/<code>; the destination itself when no code can be made. */
export async function smsShortUrl(destination: string): Promise<string> {
  const code = await createShortLinkCode(destination).catch(() => null)
  return code ? smsLinkUrl(SHORT_LINK_BASE(), code) : destination
}
