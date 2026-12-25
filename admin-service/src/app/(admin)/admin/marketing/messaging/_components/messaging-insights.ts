import type { useTranslations } from 'next-intl'
import { insightsLoader, weekdaySection, type InsightsConfig } from '@/components/admin/insights'
import { totalVsPartSection } from '@/components/admin/insights-pages/sections'
import { partStats } from '@/components/admin/insights-pages/stats'

// Failed is the last series on every channel: email has sent + failed, WhatsApp and SMS delivered + awaiting + failed.
export function messagingInsights(t: ReturnType<typeof useTranslations>, india = true): InsightsConfig {
  const totalLabel = t('messaging.columns.messages')
  const partLabel = t('messaging.columns.failed')
  return {
    title: t('messaging.insights.title'),
    copy: { subject: t('messaging.insights.subject'), unit: t('messaging.insights.unit'), noun: t('messaging.insights.noun'), empty: t('messaging.insights.empty') },
    load: insightsLoader('/api/admin/marketing/messaging/insights'),
    filter: {
      label: t('messaging.columns.channel'),
      options: [
        ...(india ? [{ value: 'whatsapp', label: t('messaging.channels.whatsapp') }, { value: 'sms', label: t('messaging.channels.sms') }] : []),
        { value: 'email', label: t('messaging.insights.emailBroadcasts') },
      ],
    },
    stats: s => partStats(s, { totalLabel, partIndex: s.series.length - 1, partLabel, rateLabel: t('messaging.insights.failureRate') }),
    sections: [weekdaySection({ title: t('messaging.insights.byWeekday') }), totalVsPartSection({ title: t('messaging.insights.vsFailures'), totalLabel, partLabel, partIndex: -1, half: true })],
  }
}
