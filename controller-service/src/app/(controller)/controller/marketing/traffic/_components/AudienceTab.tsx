'use client'

import { useLocale, useTranslations } from 'next-intl'
import { Empty } from '@/components/admin/channels/ui'
import { chartColor } from '@/components/admin/traffic/charts'
import type { EcomAudience } from '@controller/lib/marketing/ecom-traffic/types'
import { Note, ShareCard, countryName, serverLabel } from './shared'

const DEVICE_COLORS: Record<string, string> = { Mobile: chartColor(1), Tablet: chartColor(3), Desktop: chartColor(2) }

export default function AudienceTab({ data }: { data: EcomAudience }) {
  const t = useTranslations('controller.marketing')
  const locale = useLocale()
  const visits = data.devices.reduce((s, r) => s + r.sessions, 0)
  if (!visits) return <Empty msg={t('traffic.noVisitsPeriod')} />

  const label = (k: string) => serverLabel(t, k)
  const networks: Record<string, string> = { '4g': t('traffic.audience.fourG'), '3g': '3G', '2g': '2G', 'slow-2g': t('traffic.audience.slow2g') }
  return (
    <div className="space-y-5 max-md:space-y-4">
      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-5 max-md:gap-4">
        <ShareCard title={t('traffic.cols.device')} rows={data.devices} colors={DEVICE_COLORS} label={label} />
        <ShareCard title={t('traffic.audience.browser')} rows={data.browsers} label={label} />
        <ShareCard title={t('traffic.audience.os')} rows={data.os} label={label} />
        <ShareCard title={t('traffic.audience.newVsReturning')} rows={data.newReturning} colors={{ New: chartColor(2), Returning: chartColor(1) }} label={label} />
        <ShareCard title={t('traffic.audience.country')} rows={data.countries} label={k => countryName(t, locale, k)} />
        <ShareCard title={t('traffic.audience.language')} rows={data.languages} />
        <ShareCard title={t('traffic.audience.timeZone')} rows={data.timezones} />
        <ShareCard title={t('traffic.audience.screen')} rows={data.screens} />
        <ShareCard title={t('traffic.audience.connection')} rows={data.networks} label={k => networks[k] ?? k} />
        {data.regions.length > 0 && <ShareCard title={t('traffic.audience.region')} rows={data.regions} />}
        {data.cities.length > 0 && <ShareCard title={t('traffic.audience.city')} rows={data.cities} />}
      </div>

      <Note>{t('traffic.audience.note')}</Note>
    </div>
  )
}
