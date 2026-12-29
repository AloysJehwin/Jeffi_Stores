// The saved language of whoever a WhatsApp, SMS or push goes to (infra/docs/plans/I18N.md, "Sending messages").
import { DEFAULT_LOCALE, resolveRecipientLocale, type Locale } from '@jeffi/i18n'
import { queryOne } from '@/lib/shared/db'
import { controlPlanePool } from '@/lib/tenant-registry/shared'
import { getStoreLocales } from '@/lib/i18n/store-locales'
import { INDIA_REGION } from '@/lib/region/store-region'
import { getStoreRegion } from '@/lib/region/store-region-server'
import { storedPhone } from '@/lib/shared/phone'

export type RecipientRef = {
  /** A language chosen for this one send. */
  override?: string | null
  /** Their saved preferred_locale, when the caller already read it (null = never chose). */
  preferred?: string | null
  /** The users row, when known; else the phone finds the account. */
  userId?: string | null
  phone?: string | null
  /** Who the number belongs to: a customer (users), store staff (admins), a store owner (owners). */
  audience?: 'customer' | 'admin' | 'ecom'
  /** A platform message takes no store default. Staff of a store do, whoever is billed. */
  platform?: boolean
}

type Row = { preferred_locale: string | null }

// The ways one number is stored: E.164, bare digits and, for India, the ten digit form. A store abroad saves E.164
// (shared/phone), so a number written without its calling code takes the store's country, never India's.
function phoneForms(phone: string, abroad?: string | null): string[] {
  const digits = phone.replace(/\D/g, '')
  if (digits.length < 8) return []
  const forms = new Set([phone.trim(), digits, `+${digits}`])
  if (abroad) {
    const stored = storedPhone(phone, abroad)
    if (stored) forms.add(stored)
    return [...forms]
  }
  const local = digits.length === 10 ? digits : digits.length === 12 && digits.startsWith('91') ? digits.slice(2) : null
  if (local) for (const form of [local, `91${local}`, `+91${local}`]) forms.add(form)
  return [...forms]
}

// The store's country when it is outside India. Owners (ecom) are the platform's, so their numbers stay Indian.
async function storeAbroad(): Promise<string | null> {
  const region = await getStoreRegion().catch(() => INDIA_REGION)
  return region.isIndia ? null : region.country
}

async function savedLocale({ userId, phone, audience }: RecipientRef): Promise<string | null> {
  if (userId) return (await queryOne<Row>('SELECT preferred_locale FROM users WHERE id = $1', [userId]))?.preferred_locale ?? null
  const forms = phone ? phoneForms(phone, audience === 'ecom' ? null : await storeAbroad()) : []
  if (!forms.length) return null
  if (audience === 'ecom') {
    const { rows } = await controlPlanePool().query('SELECT preferred_locale FROM owners WHERE phone = ANY($1::text[]) LIMIT 1', [forms])
    return rows[0]?.preferred_locale ?? null
  }
  const sql = audience === 'admin'
    ? 'SELECT preferred_locale FROM admins WHERE mobile = ANY($1::text[]) ORDER BY (mobile_verified_at IS NOT NULL) DESC LIMIT 1'
    : 'SELECT preferred_locale FROM users WHERE phone = ANY($1::text[]) ORDER BY phone_verified DESC NULLS LAST LIMIT 1'
  return (await queryOne<Row>(sql, [forms]))?.preferred_locale ?? null
}

/** Never throws: a lookup that fails leaves the message in the store's default or English. */
export async function recipientLocale(ref: RecipientRef): Promise<Locale> {
  try {
    if (ref.override?.trim()) return resolveRecipientLocale({ override: ref.override })
    const preferred = ref.preferred !== undefined ? ref.preferred : await savedLocale(ref).catch(() => null)
    const storeDefault = ref.platform || ref.audience === 'ecom' ? null : (await getStoreLocales()).defaultLocale
    return resolveRecipientLocale({ preferred, storeDefault })
  } catch {
    return DEFAULT_LOCALE
  }
}
