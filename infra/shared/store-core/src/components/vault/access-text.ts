import { formatDate } from '@jeffi/i18n'

type AccountT = (key: string, values?: Record<string, string>) => string

/** accessLabel() of lib/vault/library-filter, in the visitor's language. `t` is the `account` translator; `timeZone` the store's, India's when left out. */
export function accessText(t: AccountT, locale: string, expiresAt: string | null, timeZone?: string, now = Date.now()): string {
  if (!expiresAt) return t('vault.access.lifetime')
  const expiry = new Date(expiresAt)
  if (!(expiry.getTime() > now)) return t('vault.access.expired')
  return t('vault.access.until', { date: formatDate(expiry, locale, { day: 'numeric', month: 'short', year: 'numeric' }, timeZone) })
}
