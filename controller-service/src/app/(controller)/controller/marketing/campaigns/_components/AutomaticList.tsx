'use client'

import Link from 'next/link'
import { Card, StatusBadge, Table, count, type Col, type StatusMap } from '@/components/admin/kit'
import type { ReminderCounts } from '@controller/lib/onboarding-reminders/stats'
import { API, HOME, rate, useLoad, useT } from './shared'

export const REMINDERS_HREF = `${HOME}/automatic/onboarding-reminders`
export const REMINDERS_API = `${API}/automatic/onboarding-reminders`

interface Summary {
  enabled: boolean
  last30: ReminderCounts
  total: ReminderCounts
}
interface Row extends ReminderCounts {
  id: string
  name: string
  href: string
  enabled: boolean
}

// i18n-keys: controller.marketing.campaigns.automatic.*
/** The platform's own automatic campaigns, above the hand-made ones. Quiet while loading or if it cannot load. */
export default function AutomaticList() {
  const t = useT()
  const { data } = useLoad<Summary>(REMINDERS_API)
  if (!data || typeof data.enabled !== 'boolean' || !data.last30) return null
  const rows: Row[] = [{ id: 'onboarding-reminders', name: t('campaigns.automatic.onboardingReminders.name'), href: REMINDERS_HREF, enabled: data.enabled, ...data.last30 }]
  const map: StatusMap = {
    on: { label: t('campaigns.automatic.running'), tone: 'green' },
    off: { label: t('campaigns.automatic.paused'), tone: 'amber' },
  }
  const cols: Col<Row>[] = [
    { key: 'name', label: t('campaigns.automatic.name'), render: r => <Link href={r.href} className="font-medium text-foreground hover:text-accent-600">{r.name}</Link>, wrap: true },
    { key: 'status', label: t('campaigns.automatic.status'), render: r => <StatusBadge status={r.enabled ? 'on' : 'off'} map={map} /> },
    { key: 'sent', label: t('campaigns.automatic.sent'), render: r => count(r.sent), num: true },
    { key: 'opened', label: t('campaigns.automatic.opened'), render: r => `${count(r.opened)} · ${rate(r.opened, r.sent)}`, num: true, hideUnder: 'sm' },
    { key: 'clicked', label: t('campaigns.automatic.clicked'), render: r => `${count(r.clicked)} · ${rate(r.clicked, r.sent)}`, num: true, hideUnder: 'sm' },
    { key: 'finished', label: t('campaigns.automatic.finished'), render: r => count(r.finished), num: true, hideUnder: 'md' },
    { key: 'unsub', label: t('campaigns.automatic.unsubscribed'), render: r => count(r.unsubscribed), num: true, hideUnder: 'md' },
  ]
  return (
    <Card title={t('campaigns.automatic.title')} hint={t('campaigns.automatic.hint')} flush>
      <Table rows={rows} cols={cols} rowKey={r => r.id} noun={t('campaigns.automatic.noun')} />
    </Card>
  )
}
