'use client'

import { useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { Copy, Pause, Pencil, Play, Send, Trash2, XCircle } from 'lucide-react'
import { useToast } from '@/contexts/ToastContext'
import { useCanWrite } from '@/contexts/AdminScopesContext'
import { Banner, ErrorState, FormButton, FormSkeleton, StatusBadge, Tabs, api, when } from '@/components/admin/kit'
import { stepChannels, type Campaign } from '@controller/lib/ecom-campaigns/types'
import DryRunPanel from './_components/DryRunPanel'
import InsightsPanel from './_components/InsightsPanel'
import RecipientsPanel from './_components/RecipientsPanel'
import TestSendPanel from './_components/TestSendPanel'
import { API, HOME, campaignStatusMap, useLoad } from './_components/shared'

type Loaded = { campaign: Campaign; readiness: { problems: string[]; blocked: Record<string, string> } }
type Action = 'schedule' | 'send_now' | 'pause' | 'resume' | 'cancel' | 'duplicate'

const AVAILABLE: Record<string, Action[]> = {
  draft: ['schedule', 'send_now', 'cancel'],
  scheduled: ['send_now', 'pause', 'cancel'],
  running: ['pause', 'cancel'],
  paused: ['resume', 'send_now', 'cancel'],
  completed: [],
  cancelled: [],
}
const ICON = { schedule: Play, send_now: Send, pause: Pause, resume: Play, cancel: XCircle, duplicate: Copy }

// i18n-keys: controller.marketing.campaigns.view.actions.*
// i18n-keys: controller.marketing.campaigns.view.confirm.*
// i18n-keys: controller.marketing.campaigns.view.done.*
export default function CampaignViewClient({ id }: { id: string }) {
  const t = useTranslations('controller.marketing')
  const router = useRouter()
  const { showToast, showConfirm } = useToast()
  const canWrite = useCanWrite('marketing')
  const [tab, setTab] = useState<'insights' | 'recipients' | 'test'>('insights')
  const [refresh, setRefresh] = useState(0)
  const [busy, setBusy] = useState<string | null>(null)
  const { data, error } = useLoad<Loaded>(`${API}/${id}?r=${refresh}`)

  if (error) return <ErrorState body={error} actionNode={<Link href={HOME} className="text-sm text-accent-600 hover:underline">{t('campaigns.view.back')}</Link>} />
  if (!data) return <FormSkeleton sections={2} />
  const c = data.campaign
  const { problems, blocked } = data.readiness

  async function act(action: Action) {
    if (action === 'send_now' || action === 'cancel') {
      const ok = await showConfirm({
        title: t(`campaigns.view.confirm.${action}Title`),
        message: t(`campaigns.view.confirm.${action}Body`),
        confirmText: t(`campaigns.view.actions.${action}`),
        type: action === 'cancel' ? 'danger' : 'warning',
      })
      if (!ok) return
    }
    setBusy(action)
    const r = await api<{ campaign: Campaign }>(`${API}/${id}/action`, { method: 'POST', json: { action } })
    setBusy(null)
    if (!r.ok) return showToast(r.data.error || t('campaigns.common.failed'), 'error')
    if (action === 'duplicate') return router.push(`${HOME}/${r.data.campaign.id}/edit`)
    showToast(t(`campaigns.view.done.${action}`), 'success')
    setRefresh(n => n + 1)
  }

  async function remove() {
    const ok = await showConfirm({ title: t('campaigns.view.confirm.deleteTitle'), message: t('campaigns.view.confirm.deleteBody', { name: c.name }), confirmText: t('campaigns.view.actions.delete'), type: 'danger' })
    if (!ok) return
    const r = await api(`${API}/${id}`, { method: 'DELETE' })
    if (!r.ok) return showToast(r.data.error || t('campaigns.common.failed'), 'error')
    router.push(HOME)
  }

  const editable = ['draft', 'scheduled', 'paused'].includes(c.status)
  const channels = [...new Set(c.steps.flatMap(stepChannels))]
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-sm text-foreground-muted">
        <StatusBadge status={c.status} map={campaignStatusMap(t)} />
        <span>{t(`campaigns.kinds.${c.kind}`)}</span>
        <span>{t('campaigns.view.steps', { n: c.steps.length })}</span>
        <span>{channels.map(ch => t(`campaigns.channels.${ch}`)).join(' · ')}</span>
        {c.start_at && <span>{t('campaigns.view.startAt', { when: when(c.start_at) })}</span>}
        {c.last_run_at && <span>{t('campaigns.view.lastRun', { when: when(c.last_run_at) })}</span>}
        {c.segment_id && <Link href={`${HOME}/segments/${c.segment_id}`} className="text-accent-600 hover:underline">{t('campaigns.view.segment')}</Link>}
      </div>

      {problems.length > 0 && (
        <Banner ok={false}>
          <p className="font-medium">{t('campaigns.view.notReady')}</p>
          <ul className="mt-1 list-disc pl-5">{problems.map(p => <li key={p}>{p}</li>)}</ul>
        </Banner>
      )}
      {Object.values(blocked).map(b => <Banner key={b} ok={false}>{b}</Banner>)}
      {c.last_error && !Object.values(blocked).includes(c.last_error) && <Banner ok={false}>{c.last_error}</Banner>}

      {canWrite && (
        <div className="flex flex-wrap gap-2">
          {AVAILABLE[c.status]?.map(a => (
            <FormButton key={a} type="button" variant={a === 'send_now' || a === 'schedule' || a === 'resume' ? 'primary' : 'secondary'} icon={ICON[a]} pending={busy === a} onClick={() => act(a)}>
              {t(`campaigns.view.actions.${a}`)}
            </FormButton>
          ))}
          {editable && (
            <FormButton type="button" variant="secondary" icon={Pencil} onClick={() => router.push(`${HOME}/${id}/edit`)}>
              {t('campaigns.view.actions.edit')}
            </FormButton>
          )}
          <FormButton type="button" variant="secondary" icon={Copy} pending={busy === 'duplicate'} onClick={() => act('duplicate')}>
            {t('campaigns.view.actions.duplicate')}
          </FormButton>
          {c.status !== 'running' && (
            <FormButton type="button" variant="secondary" icon={Trash2} onClick={remove}>
              {t('campaigns.view.actions.delete')}
            </FormButton>
          )}
        </div>
      )}

      <Tabs
        value={tab}
        onChange={v => setTab(v as typeof tab)}
        tabs={[
          { id: 'insights', label: t('campaigns.view.tabs.insights') },
          { id: 'recipients', label: t('campaigns.view.tabs.recipients') },
          { id: 'test', label: t('campaigns.view.tabs.test') },
        ]}
      />
      {tab === 'insights' && <InsightsPanel id={id} refresh={refresh} />}
      {tab === 'recipients' && <RecipientsPanel id={id} refresh={refresh} />}
      {tab === 'test' && (
        <div className="space-y-4">
          <DryRunPanel id={id} />
          {canWrite && <TestSendPanel id={id} steps={c.steps} onSent={() => setRefresh(n => n + 1)} />}
        </div>
      )}
    </div>
  )
}
