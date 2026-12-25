import 'server-only'
import { queryOne } from '@/lib/shared/db'
import { getStoreRegion } from '@/lib/region/store-region-server'
import { optOutFragments } from '@/lib/auth/marketing-opt-out'
import { phone10 } from '@/lib/orders/by-phone'
import { normalizeWhatsAppPhone } from '@/lib/shared/whatsapp'
import { updateSession, type SessionRow } from '../sessions'
import { chatPhone } from './common'
import { findUserByPhone } from './context'
import { InboxError } from './errors'

/**
 * Tie the chat to a customer account by its phone: an account that already has the number is linked, else one is
 * created (no password, never a guest; its e-mail is the given one or a non-deliverable placeholder).
 */
export async function linkOrCreateCustomer(s: SessionRow, input: { name: string; email?: string | null }): Promise<string> {
  const phone = await chatPhone(s)
  const p10 = phone10(phone)
  if (p10.length < 10) throw new InboxError('This chat has no phone number to match a customer on', 422)
  let userId = s.user_id ?? (await findUserByPhone(p10))
  if (!userId) {
    const region = await getStoreRegion()
    // India's code is only India's fallback; abroad a number that can't be read is refused.
    const e164 = normalizeWhatsAppPhone(phone, region.country) ?? (region.isIndia ? `+91${p10}` : null)
    if (!e164) throw new InboxError("This chat's phone number can't be read", 422)
    const email = input.email?.trim().toLowerCase() || `wa-${e164.replace(/\D/g, '')}@customers.invalid`
    const [first, ...rest] = input.name.trim().split(/\s+/)
    const taken = await queryOne<{ id: string }>(`SELECT id FROM users WHERE lower(email) = $1 AND user_type = 'customer'`, [email])
    if (taken) {
      if (input.email) throw new InboxError('Another customer already uses that e-mail address', 409)
      userId = taken.id
    } else {
      const optOut = optOutFragments(region.country)
      const row = await queryOne<{ id: string }>(
        `INSERT INTO users (email, phone, first_name, last_name, is_guest, auth_provider, user_type${optOut.column})
         VALUES ($1, $2, $3, $4, false, 'email', 'customer'${optOut.value}) RETURNING id`,
        [email, e164, first || null, rest.join(' ') || null]
      )
      userId = row!.id
    }
  }
  if (s.user_id !== userId) await updateSession(s.id, { user_id: userId })
  return userId
}
