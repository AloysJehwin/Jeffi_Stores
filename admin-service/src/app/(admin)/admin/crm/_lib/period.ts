import { formatDate } from '@jeffi/i18n'
import type { useTranslations } from 'next-intl'
import type { Period } from '@/lib/crm/period'

export * from '@/lib/crm/period'

/** periodLabel in the reader's language. */
export function periodText(p: Period, locale: string, t: ReturnType<typeof useTranslations<'admin.customers'>>): string {
  const f = (iso: string) => formatDate(`${iso}T00:00:00Z`, locale, { day: 'numeric', month: 'short', year: 'numeric' }, 'UTC')
  return p.from === p.to ? f(p.from) : t('crm.period.range', { from: f(p.from), to: f(p.to) })
}
