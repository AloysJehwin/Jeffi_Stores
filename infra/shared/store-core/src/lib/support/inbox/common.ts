import 'server-only'
import { INDIA_REGION } from '@jeffi/i18n'
import { queryOne } from '@/lib/shared/db'
import { getStoreRegion } from '@/lib/region/store-region-server'
import { getWhatsAppProvider } from '@/lib/shared/messaging'
import { chatAudience } from '@/lib/whatsapp/scope'
import type { SessionRow } from '../sessions'

export type WaProviderName = 'twilio' | 'aws' | 'meta'

export const inr = (n: number | string | null | undefined) => `₹${Number(n ?? 0).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`

/** A region that can't be read counts as India, as everywhere else. */
export const inIndia = async () => (await getStoreRegion().catch(() => INDIA_REGION)).isIndia

/** What a parcel's number is called there. */
export const parcelWord = (india: boolean) => (india ? 'AWB' : 'Tracking number')

/** The number the chat talks to: the WhatsApp contact, else the signed-in customer's phone. */
export async function chatPhone(s: Pick<SessionRow, 'contact_phone' | 'user_id'>): Promise<string | null> {
  if (s.contact_phone) return s.contact_phone
  if (!s.user_id) return null
  const u = await queryOne<{ phone: string | null }>(`SELECT phone FROM users WHERE id = $1`, [s.user_id])
  return u?.phone ?? null
}

/** Free-form WhatsApp messages are allowed until the customer's 24 h window runs out. */
export function windowOf(s: Pick<SessionRow, 'wa_window_expires_at'>): { open: boolean; expiresAt: string | null } {
  const at = s.wa_window_expires_at ? new Date(s.wa_window_expires_at) : null
  return { open: !!at && at.getTime() > Date.now(), expiresAt: at ? at.toISOString() : null }
}

export const isWhatsAppChat = (s: Pick<SessionRow, 'channel'>) => s.channel === 'whatsapp'

/** The provider this chat's number sits on: the one it came in on, else the store's current one. */
export async function chatProvider(s: Pick<SessionRow, 'channel' | 'wa_provider' | 'wa_audience'>): Promise<WaProviderName | null> {
  if (!isWhatsAppChat(s)) return null
  if (s.wa_provider) return s.wa_provider
  return (await getWhatsAppProvider(chatAudience(s)).catch(() => null))?.name ?? null
}
