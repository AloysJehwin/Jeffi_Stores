import type { useTranslations } from 'next-intl'
import { insightsLoader, weekdaySection, type InsightsConfig } from '@/components/admin/insights'
import { totalVsPartSection } from '@/components/admin/insights-pages/sections'
import { partStats } from '@/components/admin/insights-pages/stats'

type T = ReturnType<typeof useTranslations<'admin.customers'>>

export function campaignsInsights(t: T): InsightsConfig {
  const title = t('campaigns.insights.title')
  const unit = t('campaigns.insights.unit')
  const sends = t('campaigns.overview.cols.sends')
  const conversions = t('campaigns.overview.kpi.conversions')
  return {
    title,
    // The exported file and report keep the English name: file names are reduced to ASCII.
    exportName: 'Campaign sends',
    copy: { subject: title, unit, noun: unit, empty: t('campaigns.insights.empty') },
    load: insightsLoader('/api/admin/campaigns/insights'),
    filter: {
      label: t('campaigns.overview.cols.channel'),
      options: [
        { value: 'all', label: t('campaigns.insights.allChannels') },
        { value: 'email', label: t('campaigns.channel.email') },
        { value: 'whatsapp', label: 'WhatsApp' },
        { value: 'sms', label: 'SMS' },
        { value: 'push', label: t('campaigns.channel.push') },
      ],
    },
    stats: s => partStats(s, { totalLabel: sends, partIndex: 1, partLabel: conversions, rateLabel: t('campaigns.insights.conversionRate') }),
    sections: [weekdaySection({ title: t('campaigns.insights.byWeekday') }), totalVsPartSection({ title: t('campaigns.insights.vsWeekly'), totalLabel: sends, partLabel: conversions, partIndex: 1, half: true })],
  }
}