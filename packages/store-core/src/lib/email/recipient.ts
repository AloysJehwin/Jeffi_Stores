// The language a mail goes out in (docs/plans/I18N.md, Sending messages): the recipient's saved language, else the
// store's default, else English. Platform mails (owner, controller staff) have no store default. A lookup that fails
// never stops a mail. Callers ask for keys through `m.t`: i18n-keys: email.*
import 'server-only'
import {
  DEFAULT_LOCALE,
  localizeHref,
  resolveRecipientLocale,
  type CopyRegion,
  type Formatters,
  type Locale,
  type Translate,
} from '@jeffi/i18n'
import { getTranslator } from '@jeffi/i18n/load'
import { queryMany, queryOne } from '@/lib/shared/db'
import { getStoreLocales } from '@/lib/i18n/store-locales'
import { getAppRegion, regionFormatters } from '@/lib/i18n/store-formatters'
import { INDIA_REGION, type StoreRegion } from '@/lib/region/store-region'

export type MailRecipient = {
  /** customer: users; staff: admins; controller: controller_users; owner: owners; address: no account;
   *  account: whichever of owner, controller or staff chose a language (the certificate portal). */
  kind: 'customer' | 'staff' | 'controller' | 'owner' | 'address' | 'account'
  userId?: string | null
  email?: string | null
  /** The saved language when the caller has already read it (null: never chose). Left out: looked up. */
  preferred?: string | null
  /** The language of the page they asked from (pageLocale), for whoever has none saved: no account yet, never chose. */
  page?: string | null
  /** Chosen for this one send. */
  override?: string | null
}

export type MailLocale = {
  locale: Locale
  /** The store's default language: its storefront links carry no prefix. */
  defaultLocale: Locale
  /** The currency and time zone it formats in: null for a platform mail (India's); left out, this app's region. */
  region?: Pick<StoreRegion, 'currency' | 'timeZone'> | null
}

export type Mail = MailLocale & {
  /** The mail's own namespace, e.g. email.orderStatus. */
  t: Translate
  f: Formatters
  /** Spread into mailShell. */
  frame: { lang: Locale; replyHintText: string }
  /** A storefront path in this language. */
  href(path: string): string
  /** A full URL in this language when it is a page of this store's storefront, else unchanged. */
  url(full: string): Promise<string>
}

type Row = { preferred_locale?: string | null }

async function savedLocale(r: MailRecipient): Promise<string | null> {
  const email = r.email?.trim()
  if (r.kind === 'account') {
    for (const kind of ['owner', 'controller', 'staff'] as const) {
      const saved = await savedLocale({ ...r, kind })
      if (saved) return saved
    }
    return null
  }
  try {
    if (r.kind === 'customer' && r.userId) {
      return (await queryOne<Row>(`SELECT preferred_locale FROM users WHERE id = $1`, [r.userId]))?.preferred_locale ?? null
    }
    if (!email || r.kind === 'address') return null
    if (r.kind === 'customer') {
      const sql = `SELECT preferred_locale FROM users WHERE LOWER(email) = LOWER($1) ORDER BY preferred_locale IS NULL LIMIT 1`
      return (await queryOne<Row>(sql, [email]))?.preferred_locale ?? null
    }
    if (r.kind === 'staff') {
      const sql = `SELECT a.preferred_locale FROM admins a JOIN users u ON u.id = a.user_id
        WHERE LOWER(u.email) = LOWER($1) AND a.is_active = TRUE LIMIT 1`
      return (await queryOne<Row>(sql, [email]))?.preferred_locale ?? null
    }
    if (r.kind === 'controller') {
      const sql = `SELECT preferred_locale FROM controller_users WHERE LOWER(email) = LOWER($1) LIMIT 1`
      return (await queryOne<Row>(sql, [email]))?.preferred_locale ?? null
    }
    const { controlPlanePool } = await import('@/lib/tenant-registry/shared')
    const res = await controlPlanePool().query<Row>(`SELECT preferred_locale FROM owners WHERE LOWER(email) = LOWER($1) LIMIT 1`, [email])
    return res.rows[0]?.preferred_locale ?? null
  } catch {
    return null
  }
}

async function storeDefaultLocale(): Promise<Locale> {
  try {
    return (await getStoreLocales()).defaultLocale
  } catch {
    return DEFAULT_LOCALE
  }
}

export async function recipientLocale(r: MailRecipient): Promise<MailLocale> {
  const platform = r.kind === 'owner' || r.kind === 'controller' || r.kind === 'account'
  const [preferred, defaultLocale] = await Promise.all([
    r.preferred !== undefined ? r.preferred : savedLocale(r),
    platform ? DEFAULT_LOCALE : storeDefaultLocale(),
  ])
  return {
    locale: resolveRecipientLocale({ override: r.override, preferred: preferred || r.page, storeDefault: platform ? null : defaultLocale }),
    defaultLocale,
    ...(platform ? { region: null } : {}),
  }
}

/** The words and formats for one language. */
export async function writeMail(namespace: string, { locale, defaultLocale, region }: MailLocale): Promise<Mail> {
  const formatsIn = region !== undefined ? region : await getAppRegion().catch(() => INDIA_REGION)
  // A store abroad words its mails neutrally (the overlay); a platform mail (null) and an Indian store read India's.
  const copy = formatsIn && 'isIndia' in formatsIn ? (formatsIn as CopyRegion) : null
  const [t, shell] = await Promise.all([getTranslator(locale, namespace, copy), getTranslator(locale, 'email.shell', copy)])
  const href = (path: string) => localizeHref(path, locale, defaultLocale)
  return {
    locale,
    defaultLocale,
    region: formatsIn,
    t,
    f: regionFormatters(locale, formatsIn),
    frame: { lang: locale, replyHintText: shell('replyHint') },
    href,
    async url(full: string) {
      if (locale === defaultLocale) return full
      const { storeBaseUrlAsync } = await import('@/lib/catalog/brand')
      const base = await storeBaseUrlAsync()
      return full.startsWith(`${base}/`) ? base + href(full.slice(base.length)) : full
    },
  }
}

export async function mailFor(namespace: string, recipient: MailRecipient): Promise<Mail> {
  return writeMail(namespace, await recipientLocale(recipient))
}

/** A comma separated staff list as one send per address, each in its holder's language, in the list's order: the
 *  message service takes a single address, so a joined `to` was refused for a store with two or more staff. */
export async function staffByLocale(list: string): Promise<{ to: string; lang: MailLocale }[]> {
  const listed = list.split(',').map(a => a.trim()).filter(Boolean)
  const addresses = listed.filter((a, i) => listed.findIndex(b => b.toLowerCase() === a.toLowerCase()) === i)
  const saved = new Map<string, string | null>()
  try {
    const rows = await queryMany<{ email: string; preferred_locale: string | null }>(
      `SELECT u.email, a.preferred_locale FROM admins a JOIN users u ON u.id = a.user_id
        WHERE a.is_active = TRUE AND LOWER(u.email) = ANY($1::text[])`,
      [addresses.map(a => a.toLowerCase())]
    )
    for (const row of rows) if (row.email) saved.set(row.email.toLowerCase(), row.preferred_locale)
  } catch {
    // Everyone gets the store's default.
  }
  const defaultLocale = await storeDefaultLocale()
  if (!addresses.length) return [{ to: list, lang: { locale: defaultLocale, defaultLocale } }]
  return addresses.map(to => ({
    to,
    lang: { locale: resolveRecipientLocale({ preferred: saved.get(to.toLowerCase()), storeDefault: defaultLocale }), defaultLocale },
  }))
}

/** One send per address of a staff list, in its holder's language. Every address is tried; the first failure is thrown after. */
export async function sendStaffMail(
  list: string,
  namespace: string,
  send: (to: string, m: Mail) => Promise<{ messageId?: string } | void>
): Promise<{ messageId?: string }> {
  let sent: { messageId?: string } | undefined
  let failed: { error: unknown } | undefined
  for (const group of await staffByLocale(list)) {
    try {
      const info = await send(group.to, await writeMail(namespace, group.lang))
      sent ??= info || {}
    } catch (error) {
      failed ??= { error }
    }
  }
  if (failed) throw failed.error
  return sent ?? {}
}
