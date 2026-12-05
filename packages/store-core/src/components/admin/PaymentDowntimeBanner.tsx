import { getLocale, getTranslations } from 'next-intl/server'
import { formatDate } from '@jeffi/i18n'
import { AlertTriangle } from 'lucide-react'
import { activeDowntimes, downtimeLabel } from '@/lib/payments/rzp-downtime'

// IST, formatDate's default time zone.
const fmt = (iso: string | null, locale: string) =>
  iso ? formatDate(iso, locale, { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }) : ''

/** Razorpay's current payment-method outages, above every admin page. */
export default async function PaymentDowntimeBanner() {
  const rows = await activeDowntimes()
  if (!rows.length) return null
  const t = await getTranslations('admin.core')
  const locale = await getLocale()
  const what = (d: (typeof rows)[number]) => {
    if (d.status === 'started') {
      return d.begin_at ? t('shell.downtime.failingSince', { date: fmt(d.begin_at, locale) }) : t('shell.downtime.failing')
    }
    const from = fmt(d.begin_at, locale)
    return d.end_at ? t('shell.downtime.scheduledFromTo', { from, to: fmt(d.end_at, locale) }) : t('shell.downtime.scheduledFrom', { from })
  }
  return (
    <div className="mx-4 mt-4 sm:mx-6 sm:mt-6 rounded-lg border border-amber-500/40 bg-amber-500/10 px-4 py-2.5 text-sm text-amber-800 dark:text-amber-300">
      {rows.map(d => (
        <div key={d.id} className="flex items-start gap-2">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
          <span>
            <strong>{downtimeLabel(d)}</strong>{' '}
            {d.severity === 'high'
              ? t('shell.downtime.stillWorkSevere', { what: what(d) })
              : t('shell.downtime.stillWork', { what: what(d) })}
          </span>
        </div>
      ))}
    </div>
  )
}
