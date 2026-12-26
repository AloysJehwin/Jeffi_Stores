'use client'

import { useTranslations } from 'next-intl'
import { useStoreIsIndia } from '@/hooks/useStoreIsIndia'
import { LoadingChart, LoadingKpis, LoadingSection, LoadingToolbar } from '@/components/admin/kit/skeleton'
import { LoadingAttention, LoadingTableCard } from '../../../products/_components/loading-parts'
import { SplitRow } from '@/components/admin/kit'

/** MessagingOverview's body while its data loads. */
export function MessagingOverviewLoading() {
  const t = useTranslations('admin.marketing')
  const india = useStoreIsIndia()
  const [channel, template, sent, messages, failed, spend] = [
    t('messaging.columns.channel'),
    t('messaging.columns.template'),
    t('messaging.columns.sent'),
    t('messaging.columns.messages'),
    t('messaging.columns.failed'),
    t('messaging.columns.spend'),
  ]
  const total = t('messaging.columns.total')
  const delivered = t('messaging.columns.delivered')
  return (
    <div className="space-y-4">
      <LoadingKpis labels={india ? [messages, t('messaging.channels.email'), t('messaging.channels.whatsapp'), failed, t('messaging.overview.marketingCap'), spend] : [messages, t('messaging.channels.email'), failed]} />
      <LoadingAttention />
      <SplitRow
        scroll="narrow"
        wide={
          <LoadingChart title={t('messaging.overview.byChannel')} />
        }
        narrow={
          <LoadingSection title={t('messaging.overview.failureReasons')} />
        }
      />
      <LoadingTableCard title={t('messaging.overview.byChannelStatus')} columns={[channel, total, sent, delivered, failed, ...(india ? [spend] : [])]} numeric={[total, sent, delivered, failed, spend]} section rows={4} />
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <LoadingTableCard title={t('messaging.overview.broadcastsSent')} columns={[t('messaging.columns.title'), template, sent, messages, failed]} numeric={[messages, failed]} section />
        {india && <LoadingTableCard title={t('messaging.overview.templatesUsed')} columns={[template, channel, sent, failed, spend]} numeric={[sent, failed, spend]} section />}
      </div>
    </div>
  )
}

/** The whole Overview tab: period bar, filters, body. */
export function MessagingOverviewTabLoading() {
  return (
    <div className="space-y-4">
      <LoadingToolbar filters={1} />
      <MessagingOverviewLoading />
    </div>
  )
}
