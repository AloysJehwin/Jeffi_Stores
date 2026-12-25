'use client'

import { useLocale, useTranslations } from 'next-intl'
import { Empty } from '@/components/admin/channels/ui'
import type { ShowcaseAudience } from '@/lib/traffic/showcase-types'
import { Note, ShareCard, countryName, serverLabel } from './shared'
import { chartColor } from '@/components/admin/traffic/charts'

const DEVICE_COLORS: Record<string, string> = { Mobile: chartColor(1), Tablet: chartColor(3), Desktop: chartColor(2) }
export default function AudienceTab({ data }: { data: ShowcaseAudience }) {
  const t = useTranslations('controller.ecom')
  const locale = useLocale()
  const visits = data.devices.reduce((s, r) => s + r.sessions, 0)
  if (!visits) return <Empty msg={t('showcase.analytics.noVisitsPeriod')} />

  const label = (k: string) => serverLabel(t, k)
  const networks: Record<string, string> = { '4g': t('showcase.analytics.audience.fourG'), '3g': '3G', '2g': '2G', 'slow-2g': t('showcase.analytics.audience.slow2g') }
  return (
    <div className="space-y-5 max-md:space-y-4">
      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-5 max-md:gap-4">
        <ShareCard title={t('showcase.analytics.cols.device')} rows={data.devices} colors={DEVICE_COLORS} label={label} />
        <ShareCard title={t('showcase.analytics.audience.browser')} rows={data.browsers} label={label} />
        <ShareCard title={t('showcase.analytics.audience.os')} rows={data.os} label={label} />
        <ShareCard title={t('showcase.analytics.audience.newVsReturning')} rows={data.newReturning} colors={{ New: chartColor(2), Returning: chartColor(1) }} label={label} />
        <ShareCard title={t('showcase.analytics.audience.country')} rows={data.countries} label={k => countryName(t, locale, k)} />
        <ShareCard title={t('showcase.analytics.audience.language')} rows={data.languages} />
        <ShareCard title={t('showcase.analytics.audience.timeZone')} rows={data.timezones} />
        <ShareCard title={t('showcase.analytics.audience.screen')} rows={data.screens} />
        <ShareCard title={t('showcase.analytics.audience.connection')} rows={data.networks} label={k => networks[k] ?? k} />
        {data.regions.length > 0 && <ShareCard title={t('showcase.analytics.audience.region')} rows={data.regions} />}
        {data.cities.length > 0 && <ShareCard title={t('showcase.analytics.audience.city')} rows={data.cities} />}
      </div>

      <Note>{t('showcase.analytics.audience.note')}</Note>
    </div>
  )
}
