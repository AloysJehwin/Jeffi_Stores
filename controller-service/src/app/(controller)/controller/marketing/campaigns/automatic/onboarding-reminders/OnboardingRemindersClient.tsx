'use client'

import { useState } from 'react'
import { useTranslations } from 'next-intl'
import { Pause, Play } from 'lucide-react'
import { LOCALE_INFO, offeredLocales, type Locale } from '@jeffi/i18n'
import AdminSelect from '@/components/admin/AdminSelect'
import { useToast } from '@/contexts/ToastContext'
import { useCanWrite } from '@/contexts/AdminScopesContext'
import { Card, ErrorState, FormButton, FormField, FormSkeleton, Kpi, StatusBadge, Table, TableSkeleton, Tabs, TextInput, api, count, when, type Col } from '@/components/admin/kit'
import { WidgetArea } from '@/components/admin/widgets/WidgetArea'
import type { ReminderCounts, ReminderRecipient } from '@controller/lib/onboarding-reminders/stats'
import { REMINDERS_API } from '../../_components/AutomaticList'
import { rate, useLoad } from '../../_components/shared'
import Ltr from '@/components/ui/Ltr'

export interface Schedule {
  first: number
  second: number
  gap: number
  cap: number
  days: number
}
interface Summary {
  enabled: boolean
  last30: ReminderCounts
  total: ReminderCounts
}

const PAGE = 50
const Yes = ({ at, label }: { at: string | null; label: string }) => (at ? <span title={when(at)}>{label}</span> : <>-</>)

// i18n-keys: controller.marketing.campaigns.automatic.onboardingReminders.*
export default function OnboardingRemindersClient({ schedule }: { schedule: Schedule }) {
  const t = useTranslations('controller.marketing')
  const { showToast, showConfirm } = useToast()
  const canWrite = useCanWrite('marketing')
  const [tab, setTab] = useState<'overview' | 'emails' | 'recipients'>('overview')
  const [refresh, setRefresh] = useState(0)
  const [busy, setBusy] = useState(false)
  const { data, error } = useLoad<Summary>(`${REMINDERS_API}?r=${refresh}`)
  const p = (k: string, v?: Record<string, string | number>) => t(`campaigns.automatic.onboardingReminders.${k}`, v)

  if (error) return <ErrorState body={error} />
  if (!data || typeof data.enabled !== 'boolean') return <FormSkeleton sections={2} />

  async function toggle() {
    const next = !data!.enabled
    if (!next) {
      const ok = await showConfirm({ title: p('pauseTitle'), message: p('pauseBody'), confirmText: p('pause'), type: 'warning' })
      if (!ok) return
    }
    setBusy(true)
    const r = await api(REMINDERS_API, { method: 'POST', json: { enabled: next } })
    setBusy(false)
    if (!r.ok) return showToast(r.data.error || p('failed'), 'error')
    showToast(p(next ? 'resumedDone' : 'pausedDone'), 'success')
    setRefresh(n => n + 1)
  }

  const map = { on: { label: t('campaigns.automatic.running'), tone: 'green' as const }, off: { label: t('campaigns.automatic.paused'), tone: 'amber' as const } }
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <StatusBadge status={data.enabled ? 'on' : 'off'} map={map} />
        {canWrite && (
          <FormButton type="button" variant={data.enabled ? 'secondary' : 'primary'} icon={data.enabled ? Pause : Play} pending={busy} onClick={toggle}>
            {p(data.enabled ? 'pause' : 'resume')}
          </FormButton>
        )}
      </div>
      <Tabs
        value={tab}
        onChange={v => setTab(v as typeof tab)}
        tabs={[
          { id: 'overview', label: p('tabs.overview') },
          { id: 'emails', label: p('tabs.emails') },
          { id: 'recipients', label: p('tabs.recipients') },
        ]}
      />
      {tab === 'overview' && (
        <div className="space-y-4">
          <CountsCard area="console.marketing.campaigns.reminders.last30" title={p('last30')} c={data.last30} />
          <CountsCard area="console.marketing.campaigns.reminders.total" title={p('total')} c={data.total} />
          <Card title={p('schedule.title')}>
            <ul className="list-disc space-y-1.5 ps-5 text-sm text-foreground">
              <li>{p('schedule.who')}</li>
              <li>{p('schedule.first', { hours: schedule.first })}</li>
              <li>{p('schedule.second', { hours: schedule.second })}</li>
              <li>{p('schedule.gap', { hours: schedule.gap })}</li>
              <li>{p('schedule.quiet')}</li>
              <li>{p('schedule.cap', { n: schedule.cap })}</li>
              <li>{p('schedule.stop', { days: schedule.days })}</li>
              <li>{p('schedule.language')}</li>
            </ul>
          </Card>
        </div>
      )}
      {tab === 'emails' && <Emails />}
      {tab === 'recipients' && <Recipients refresh={refresh} />}
    </div>
  )
}

function CountsCard({ area, title, c }: { area: string; title: string; c: ReminderCounts }) {
  const t = useTranslations('controller.marketing')
  const p = (k: string, v?: Record<string, string | number>) => t(`campaigns.automatic.onboardingReminders.kpi.${k}`, v)
  return (
    <Card title={title}>
      <WidgetArea area={area} title={title}>
        <Kpi key="sent" label={p('sent')} value={count(c.sent)} sub={p('owners', { n: c.owners })} />
        <Kpi key="open_rate" label={p('openRate')} value={rate(c.opened, c.sent)} sub={p('opens', { n: c.opened })} />
        <Kpi key="click_rate" label={p('clickRate')} value={rate(c.clicked, c.sent)} sub={p('clicks', { n: c.clicked })} />
        <Kpi key="finished_rate" label={p('finishedRate')} value={rate(c.finished, c.owners)} sub={p('finishedSub', { n: c.finished })} />
        <Kpi key="unsubscribed" label={p('unsubscribed')} value={count(c.unsubscribed)} sub={rate(c.unsubscribed, c.sent)} />
      </WidgetArea>
    </Card>
  )
}

// The two emails as an owner would get them, in the chosen language; the server renders them with sample data.
function Emails() {
  const t = useTranslations('controller.marketing')
  const [locale, setLocale] = useState<Locale>('en')
  const e = (k: string, v?: Record<string, string | number>) => t(`campaigns.automatic.onboardingReminders.emails.${k}`, v)
  return (
    <div className="space-y-4">
      <div className="max-w-xs">
        <FormField label={e('language')} hint={e('hint')}>
          <AdminSelect value={locale} onChange={v => setLocale(v as Locale)} options={offeredLocales().map(l => ({ value: l, label: `${LOCALE_INFO[l].english} · ${LOCALE_INFO[l].label}` }))} />
        </FormField>
      </div>
      <div className="grid gap-4 xl:grid-cols-2">
        <EmailPreview number={1} locale={locale} />
        <EmailPreview number={2} locale={locale} />
      </div>
    </div>
  )
}

function EmailPreview({ number, locale }: { number: 1 | 2; locale: Locale }) {
  const t = useTranslations('controller.marketing')
  const { data, error } = useLoad<{ subject: string; html: string }>(`${REMINDERS_API}/preview?number=${number}&locale=${locale}`)
  return (
    <Card title={t('campaigns.automatic.onboardingReminders.emails.number', { n: number })} hint={data ? `${t('campaigns.automatic.onboardingReminders.emails.subject')}: ${data.subject}` : undefined}>
      {error ? <ErrorState body={error} bare /> : !data ? <FormSkeleton sections={1} /> : <iframe title={`${number}-${locale}`} sandbox="" srcDoc={data.html} className="h-[34rem] w-full rounded-lg border border-border-default bg-white" />}
    </Card>
  )
}

function Recipients({ refresh }: { refresh: number }) {
  const t = useTranslations('controller.marketing')
  const r = (k: string) => t(`campaigns.automatic.onboardingReminders.recipients.${k}`)
  const [q, setQ] = useState('')
  const [offset, setOffset] = useState(0)
  const qs = new URLSearchParams({ q, limit: String(PAGE), offset: String(offset), r: String(refresh) })
  const { data, error, loading } = useLoad<{ rows: ReminderRecipient[]; total: number }>(`${REMINDERS_API}/recipients?${qs}`)
  const yes = r('yes')
  const cols: Col<ReminderRecipient>[] = [
    { key: 'owner', label: r('owner'), render: x => (
      <span>
        <span className="block font-mono text-xs text-foreground"><Ltr>{x.email}</Ltr></span>
        {x.name && <span className="block text-xs text-foreground-muted">{x.name}</span>}
      </span>
    ) },
    { key: 'number', label: r('number'), render: x => x.reminder_number, num: true },
    { key: 'sent', label: r('sentAt'), render: x => when(x.sent_at), hideUnder: 'md' },
    { key: 'opened', label: r('opened'), render: x => <Yes at={x.opened_at} label={yes} />, hideUnder: 'sm' },
    { key: 'clicked', label: r('clicked'), render: x => <Yes at={x.clicked_at} label={yes} />, hideUnder: 'sm' },
    { key: 'finished', label: r('finished'), render: x => (x.finished ? yes : '-') },
    { key: 'unsub', label: r('unsubscribed'), render: x => <Yes at={x.unsubscribed_at} label={yes} />, hideUnder: 'md' },
  ]
  const total = data?.total ?? 0
  return (
    <Card title={r('title')} hint={r('hint')}>
      <div className="mb-3 max-w-sm">
        <TextInput placeholder={r('search')} aria-label={r('search')} value={q} onChange={e => (setQ(e.target.value), setOffset(0))} />
      </div>
      {loading && !data ? <TableSkeleton rows={5} cols={5} /> : error ? <ErrorState body={error} bare /> : (
        <>
          <Table rows={data?.rows ?? []} cols={cols} rowKey={x => x.id} pageSize={PAGE} empty={r('empty')} noun={r('noun')} />
          {total > PAGE && (
            <div className="mt-2 flex items-center justify-end gap-2 text-xs text-foreground-muted">
              <span>{t('campaigns.common.range', { from: offset + 1, to: Math.min(offset + PAGE, total), total: count(total) })}</span>
              <FormButton type="button" variant="secondary" disabled={offset === 0} onClick={() => setOffset(Math.max(0, offset - PAGE))}>{t('campaigns.common.prev')}</FormButton>
              <FormButton type="button" variant="secondary" disabled={offset + PAGE >= total} onClick={() => setOffset(offset + PAGE)}>{t('campaigns.common.next')}</FormButton>
            </div>
          )}
        </>
      )}
    </Card>
  )
}
