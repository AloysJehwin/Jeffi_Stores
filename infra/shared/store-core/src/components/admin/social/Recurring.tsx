'use client'

import { useCallback, useEffect, useState } from 'react'
import { History, Pause, Pencil, Play, Plus, Trash2 } from 'lucide-react'
import { useTranslations } from 'next-intl'
import { LOCALE_INFO } from '@jeffi/i18n'
import IconButton from '@/components/ui/IconButton'
import { useConfirm } from '@/contexts/ConfirmContext'
import { useCanWrite } from '@/contexts/AdminScopesContext'
import { useActionToast } from '@/components/admin/kit'
import { LoadingLines } from '@/components/admin/kit/skeleton'
import { Badge, Empty, Section, api } from '@/components/admin/channels/ui'
import type { RecurringPost, RecurringRun } from '@/lib/social/recurring'
import RecurringForm, { DAY_KEY, useFmt } from './RecurringForm'
import { APPROVAL_TONE, STATUS_TONE, label, statusLabel, type NetworkInfo, type Template } from './shared'
import { useLiveRefresh } from '@/lib/client/live-refresh'

// Recurring posts: a post (the same one, the next of a set, or a fresh AI one) on a daily / weekday / monthly schedule.
// The social-recurring cron queues each run as an ordinary scheduled post, so approvals and the publisher are the usual ones.

const RULE_TONE = { active: 'green', paused: 'amber', ended: 'muted' } as const
const RUN_TONE = { queued: 'blue', skipped: 'muted', failed: 'red' } as const

export default function Recurring({
  networks,
  canApprove,
  goAccounts,
}: {
  networks: NetworkInfo[] | null
  canApprove: boolean
  goAccounts: () => void
}) {
  const t = useTranslations('admin.marketing')
  const tc = useTranslations('common')
  const canWrite = useCanWrite('social')
  const confirm = useConfirm()
  const toast = useActionToast()
  const [rules, setRules] = useState<RecurringPost[] | null>(null)
  const [templates, setTemplates] = useState<Template[]>([])
  const [editing, setEditing] = useState<RecurringPost | 'new' | null>(null)
  const [history, setHistory] = useState<string | null>(null)
  const [busy, setBusy] = useState<string | null>(null)

  const load = useCallback(async (quiet = false) => {
    const r = await api<{ rules: RecurringPost[] }>('/api/admin/social/recurring')
    if (r.ok) setRules(r.data.rules ?? [])
    else if (!quiet) setRules([])
  }, [])
  useLiveRefresh(() => void load(true).catch(() => {}))
  useEffect(() => {
    load()
    api<{ templates: Template[] }>('/api/admin/social/templates').then(r => r.ok && setTemplates(r.data.templates ?? []))
  }, [load])

  async function setStatus(rule: RecurringPost, status: 'active' | 'paused') {
    setBusy(rule.id)
    const r = await api(`/api/admin/social/recurring/${rule.id}`, { method: 'PATCH', json: { status } })
    setBusy(null)
    if (!r.ok) return toast.result({ ok: false, text: r.data.error || t('socialPosts.recurring.saveFailed') })
    load()
  }

  async function remove(rule: RecurringPost) {
    if (!(await confirm({ title: t('socialPosts.recurring.deleteTitle'), message: t('socialPosts.recurring.deleteMessage', { name: rule.name }), confirmLabel: tc('actions.delete'), variant: 'danger' }))) return
    setBusy(rule.id)
    const r = await api(`/api/admin/social/recurring/${rule.id}`, { method: 'DELETE' })
    setBusy(null)
    if (!r.ok) return toast.result({ ok: false, text: r.data.error || t('socialPosts.recurring.saveFailed') })
    load()
  }

  return (
    <div className="space-y-4">
      {editing && (
        <RecurringForm
          initial={editing === 'new' ? null : editing}
          networks={networks}
          templates={templates}
          canApprove={canApprove}
          goAccounts={goAccounts}
          onDone={saved => {
            setEditing(null)
            if (saved) load()
          }}
        />
      )}
      <Section
        title={t('socialPosts.recurring.title')}
        action={canWrite && !editing ? <IconButton icon={Plus} label={t('socialPosts.recurring.new')} onClick={() => setEditing('new')} /> : undefined}
      >
        <p className="text-xs text-foreground-muted mb-3">{t('socialPosts.recurring.intro')}</p>
        {!rules ? (
          <LoadingLines lines={3} />
        ) : !rules.length ? (
          <Empty msg={t('socialPosts.recurring.empty')} />
        ) : (
          <ul className="divide-y divide-border-default">
            {rules.map(rule => (
              <RuleRow
                key={rule.id}
                rule={rule}
                canWrite={canWrite}
                busy={busy === rule.id}
                showHistory={history === rule.id}
                onHistory={() => setHistory(h => (h === rule.id ? null : rule.id))}
                onEdit={() => setEditing(rule)}
                onToggle={() => setStatus(rule, rule.status === 'active' ? 'paused' : 'active')}
                onDelete={() => remove(rule)}
              />
            ))}
          </ul>
        )}
      </Section>
    </div>
  )
}

function RuleRow({
  rule,
  canWrite,
  busy,
  showHistory,
  onHistory,
  onEdit,
  onToggle,
  onDelete,
}: {
  rule: RecurringPost
  canWrite: boolean
  busy: boolean
  showHistory: boolean
  onHistory: () => void
  onEdit: () => void
  onToggle: () => void
  onDelete: () => void
}) {
  const t = useTranslations('admin.marketing')
  const fmt = useFmt(rule.timeZone)
  return (
    <li className="py-3 space-y-2">
      <div className="flex flex-wrap items-start gap-3">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <p className="text-sm font-medium [overflow-wrap:anywhere]">{rule.name}</p>
            {/* i18n-keys: admin.marketing.socialPosts.recurring.status.* */}
            <Badge tone={RULE_TONE[rule.status]}>{t(`socialPosts.recurring.status.${rule.status}`)}</Badge>
            {rule.requireApproval && <Badge tone="blue">{t('socialPosts.recurring.approval')}</Badge>}
            {rule.contentMode === 'ai' && rule.content.language && rule.content.language !== 'en' && <Badge tone="muted">{LOCALE_INFO[rule.content.language].label}</Badge>}
          </div>
          <p className="text-xs text-foreground-muted mt-0.5">
            {cadenceText(t, rule)} · {rule.platforms.map(label).join(', ')} · {/* i18n-keys: admin.marketing.socialPosts.recurring.mode.* */}
            {t(`socialPosts.recurring.mode.${rule.contentMode}`)}
          </p>
          <p className="text-xs text-foreground-muted mt-0.5">
            {rule.status === 'active' && rule.nextRunAt ? t('socialPosts.recurring.nextRun', { when: fmt(rule.nextRunAt) }) : null}
            {rule.status === 'active' && rule.nextRunAt ? ' · ' : null}
            {t('socialPosts.recurring.runs', { count: rule.runsCount })}
            {rule.maxRuns ? ` / ${rule.maxRuns}` : ''}
          </p>
          {rule.lastError && <p className="text-xs text-red-500 mt-0.5 [overflow-wrap:anywhere]">{rule.lastError}</p>}
          {rule.upcoming.length > 1 && (
            <p className="text-xs text-foreground-muted mt-0.5">
              {t('socialPosts.recurring.upcoming')}: {rule.upcoming.slice(1).map(fmt).join(' · ')}
            </p>
          )}
        </div>
        <div className="flex items-center gap-1">
          <IconButton icon={History} label={t('socialPosts.recurring.history')} onClick={onHistory} />
          {canWrite && rule.status !== 'ended' && (
            <IconButton icon={rule.status === 'active' ? Pause : Play} label={rule.status === 'active' ? t('socialPosts.recurring.pause') : t('socialPosts.recurring.resume')} onClick={onToggle} disabled={busy} />
          )}
          {canWrite && <IconButton icon={Pencil} label={t('socialPosts.recurring.edit')} onClick={onEdit} />}
          {canWrite && <IconButton icon={Trash2} label={t('socialPosts.recurring.delete')} onClick={onDelete} disabled={busy} />}
        </div>
      </div>
      {showHistory && <RunHistory rule={rule} />}
    </li>
  )
}

function cadenceText(t: ReturnType<typeof useTranslations>, r: Pick<RecurringPost, 'cadence' | 'weekdays' | 'monthDay' | 'timeOfDay' | 'timeZone'>) {
  // i18n-keys: admin.marketing.socialPosts.weekdays.*
  const days = (r.weekdays ?? []).slice().sort().map(d => t(`socialPosts.weekdays.${DAY_KEY[d]}`)).join(', ')
  const at = `${r.timeOfDay} ${r.timeZone}`
  if (r.cadence === 'weekly') return t('socialPosts.recurring.summary.weekly', { days, at })
  if (r.cadence === 'monthly') return t('socialPosts.recurring.summary.monthly', { day: r.monthDay ?? 1, at })
  return t('socialPosts.recurring.summary.daily', { at })
}

function RunHistory({ rule }: { rule: RecurringPost }) {
  const t = useTranslations('admin.marketing')
  const fmt = useFmt(rule.timeZone)
  const [runs, setRuns] = useState<RecurringRun[] | null>(null)
  useEffect(() => {
    api<{ runs: RecurringRun[] }>(`/api/admin/social/recurring/${rule.id}/runs`).then(r => setRuns(r.ok ? (r.data.runs ?? []) : []))
  }, [rule.id])
  if (!runs) return <LoadingLines lines={2} />
  if (!runs.length) return <p className="text-xs text-foreground-muted">{t('socialPosts.recurring.noRuns')}</p>
  return (
    <ul className="rounded-lg border border-border-default bg-surface-secondary divide-y divide-border-default text-xs">
      {runs.map(run => (
        <li key={run.id} className="flex flex-wrap items-center gap-2 px-3 py-2">
          <span className="tabular-nums">{fmt(run.runAt)}</span>
          {/* i18n-keys: admin.marketing.socialPosts.recurring.runStatus.* */}
          <Badge tone={RUN_TONE[run.status]}>{t(`socialPosts.recurring.runStatus.${run.status}`)}</Badge>
          {run.error && <span className="text-foreground-muted [overflow-wrap:anywhere]">{run.error}</span>}
          {run.posts.map(p => (
            <span key={p.id} className="inline-flex items-center gap-1">
              {label(p.platform)}
              <Badge tone={STATUS_TONE[p.status] ?? 'muted'}>{statusLabel(t, p.status)}</Badge>
              {p.approvalStatus === 'pending' && <Badge tone={APPROVAL_TONE.pending}>{t('socialPosts.approvals.title')}</Badge>}
              {p.permalink && (
                <a href={p.permalink} target="_blank" rel="noopener noreferrer" className="text-accent-500 hover:underline">
                  {t('socialPosts.insights.view')}
                </a>
              )}
            </span>
          ))}
        </li>
      ))}
    </ul>
  )
}
