'use client'

import { useLocale, useTranslations } from 'next-intl'
import { hoursRows } from '@controller/lib/outreach/shops/hours'

/** A shop's opening hours, one line per run of days. What can't be read stays as it stands on the map. */
export default function ShopHours({ text }: { text: string }) {
  const t = useTranslations('controller.console')
  const locale = useLocale()
  const rows = hoursRows(text, { locale, closed: t('outreach.shops.closed'), always: t('outreach.shops.always') })
  if (!rows) return <span className="[overflow-wrap:anywhere]">{text}</span>
  return (
    <span className="flex flex-col">
      {rows.map(r => <span key={r.days}>{`${r.days}: ${r.hours}`}</span>)}
    </span>
  )
}
