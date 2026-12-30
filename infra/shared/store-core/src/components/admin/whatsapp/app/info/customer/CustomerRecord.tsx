'use client'

import { useCallback, useEffect, useState } from 'react'
import { Check, ExternalLink, RefreshCw, Sparkles, X } from 'lucide-react'
import { useLocale, useTranslations } from 'next-intl'
import { useStoreConfig } from '@/contexts/StoreConfigContext'
import { useActionToast } from '@/components/admin/kit/toast'
import { useCanUseAi, useCanWrite, useHasScope } from '@/contexts/AdminScopesContext'
import { Btn, Pill, Section } from '@/components/admin/support/ops-ui'
import { ap } from '@/lib/shared/admin-path'
import type { CustomerNote } from '@/lib/shared/customer-notes-shared'
import type { ConversationItem } from '@/lib/shared/customer-conversations-shared'
import type { HealthBreakdown } from '@/lib/shared/customer-health'
import { cust, field, storeDate, storeTime } from './api'
import { useLiveRefresh } from '@/lib/client/live-refresh'

interface Tag { id: string; tag: string }
interface Task { id: string; title: string; due_date: string | null; priority: string; status: string }

const RISK = { healthy: 'green', rising_concern: 'amber', high: 'red' } as const
const PRIORITY_TONE: Record<string, 'red' | 'amber' | 'muted'> = { urgent: 'red', high: 'amber' }
const TIMELINE = 15

/** The customer's notes, tags, tasks, health, AI summary and a cross-channel timeline (the customer pages' own endpoints). */
export default function CustomerRecord({ customerId }: { customerId: string }) {
  const t = useTranslations('admin.customers')
  const locale = useLocale()
  const region = useStoreConfig().region
  const timeZone = region?.timeZone
  const toast = useActionToast()
  const canWrite = useCanWrite('customers')
  const canRead = useHasScope('customers:read')
  const canAi = useCanUseAi('customers')
  const [tags, setTags] = useState<Tag[]>([])
  const [tasks, setTasks] = useState<Task[]>([])
  const [notes, setNotes] = useState<CustomerNote[]>([])
  const [health, setHealth] = useState<HealthBreakdown | null>(null)
  const [summary, setSummary] = useState<{ summary: string | null; generatedAt: string | null }>({ summary: null, generatedAt: null })
  const [timeline, setTimeline] = useState<ConversationItem[]>([])
  const [tagDraft, setTagDraft] = useState('')
  const [taskDraft, setTaskDraft] = useState('')
  const [noteDraft, setNoteDraft] = useState('')
  const [busy, setBusy] = useState<string | null>(null)

  const load = useCallback(async () => {
    const [g, k, n, h, s, c] = await Promise.all([
      cust<{ tags: Tag[] }>(`${customerId}/tags`),
      cust<{ tasks: Task[] }>(`${customerId}/tasks?status=open`),
      cust<{ notes: CustomerNote[] }>(`${customerId}/notes`),
      cust<{ health: HealthBreakdown | null }>(`${customerId}/health`),
      cust<{ summary: string | null; generatedAt: string | null }>(`${customerId}/ai-summary`),
      cust<{ items: ConversationItem[] }>(`${customerId}/conversations?limit=${TIMELINE}`),
    ])
    setTags(g.data.tags ?? [])
    setTasks(k.data.tasks ?? [])
    setNotes(n.data.notes ?? [])
    setHealth(h.data.health ?? null)
    setSummary({ summary: s.data.summary ?? null, generatedAt: s.data.generatedAt ?? null })
    setTimeline((c.data.items ?? []).slice(0, TIMELINE))
  }, [customerId])

  useEffect(() => {
    if (canRead) void load()
  }, [canRead, load])
  useLiveRefresh(() => void load().catch(() => {}), canRead)

  if (!canRead) return null

  const run = async (key: string, fn: () => Promise<{ ok: boolean; error: string | null }>, done?: string) => {
    setBusy(key)
    const r = await fn()
    setBusy(null)
    if (!r.ok) {
      toast.error(r.error ?? t('waApp.somethingWrong'))
      return false
    }
    if (done) toast.success(done)
    await load()
    return true
  }
  const addTag = () => {
    const tag = tagDraft.trim()
    if (tag) void run('tag', () => cust(`${customerId}/tags`, 'POST', { tag })).then(ok => ok && setTagDraft(''))
  }
  const addTask = () => {
    const title = taskDraft.trim()
    if (title) void run('task', () => cust(`${customerId}/tasks`, 'POST', { title })).then(ok => ok && setTaskDraft(''))
  }
  const addNote = () => {
    const body = noteDraft.trim()
    if (body) void run('note', () => cust(`${customerId}/notes`, 'POST', { body }), t('waApp.record.noteSaved')).then(ok => ok && setNoteDraft(''))
  }
  const tone = health ? RISK[health.churn_risk] : null
  // Priority and channel are server values: shown as sent when there is no word for them.
  // i18n-keys: admin.customers.waApp.record.priority.*
  // i18n-keys: admin.customers.waApp.record.channel.*
  const word = (group: 'priority' | 'channel', value: string) => (t.has(`waApp.record.${group}.${value}`) ? t(`waApp.record.${group}.${value}`) : value)
  const entry = (i: ConversationItem) => {
    const text = (i.subject ? `${i.subject} · ` : '') + (i.body || '').slice(0, 120)
    return i.direction === 'inbound' ? t('waApp.record.fromCustomer', { text }) : i.direction === 'internal' ? t('waApp.record.fromNote', { text }) : text
  }

  return (
    <Section
      title={t('waApp.record.title')}
      defaultOpen={false}
      action={
        <a href={ap(`/admin/customers/${customerId}`)} className="inline-flex shrink-0 items-center gap-1 text-[11px] text-primary-600 hover:underline">
          {t('waApp.record.full')} <ExternalLink className="h-3 w-3" />
        </a>
      }
    >
      <div className="flex flex-wrap items-center gap-1.5 text-xs">
        <span className="font-medium text-foreground-secondary">{t('waApp.record.health')}</span>
        {health && tone ? (
          <>
            {/* i18n-keys: admin.customers.waApp.record.risk.* */}
            <Pill tone={tone}>{t(`waApp.record.risk.${health.churn_risk}`)}</Pill>
            <span className="text-foreground-muted">{Math.round(health.score)}/100</span>
          </>
        ) : (
          <span className="text-foreground-muted">{t('waApp.record.notScored')}</span>
        )}
        {canWrite && (
          <Btn busy={busy === 'health'} onClick={() => void run('health', () => cust(`${customerId}/health`, 'POST'), t('waApp.record.recomputed'))} title={t('waApp.record.recomputeHint')}>
            <RefreshCw className="h-3 w-3" /> {t('waApp.record.recompute')}
          </Btn>
        )}
      </div>

      <div className="space-y-1">
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs font-medium text-foreground-secondary">{t('waApp.record.aiSummary')}</span>
          {canAi && (
            <Btn busy={busy === 'ai'} onClick={() => void run('ai', () => cust(`${customerId}/ai-summary`, 'POST'), t('waApp.record.refreshed'))} title={t('waApp.record.refreshHint')}>
              <Sparkles className="h-3 w-3" /> {t('waApp.record.refresh')}
            </Btn>
          )}
        </div>
        {summary.summary ? (
          <p className="whitespace-pre-wrap text-xs text-foreground-secondary [overflow-wrap:anywhere]">
            {summary.summary}
            {summary.generatedAt && <span className="text-foreground-muted"> · {storeDate(summary.generatedAt, locale, timeZone)}</span>}
          </p>
        ) : (
          <p className="text-xs text-foreground-muted">{t('waApp.record.noSummary')}</p>
        )}
      </div>

      <div className="space-y-1">
        <span className="text-xs font-medium text-foreground-secondary">{t('waApp.record.tags')}</span>
        <div className="flex flex-wrap gap-1">
          {tags.length === 0 && <span className="text-xs text-foreground-muted">{t('waApp.record.noTags')}</span>}
          {tags.map(g => (
            <span key={g.id} className="inline-flex max-w-full items-center gap-1 rounded-full bg-surface-secondary px-2 py-0.5 text-[11px] text-foreground-secondary">
              <span className="min-w-0 [overflow-wrap:anywhere]">{g.tag}</span>
              {canWrite && (
                <button type="button" aria-label={t('waApp.record.removeTag', { tag: g.tag })} className="text-foreground-muted hover:text-foreground-primary" onClick={() => void run(`tag-${g.id}`, () => cust(`${customerId}/tags?tag=${encodeURIComponent(g.tag)}`, 'DELETE'))}>
                  <X className="h-3 w-3" />
                </button>
              )}
            </span>
          ))}
        </div>
        {canWrite && (
          <div className="flex gap-1.5">
            <input className={field} value={tagDraft} maxLength={60} placeholder={t('waApp.record.addTag')} aria-label={t('waApp.record.newTag')} onChange={e => setTagDraft(e.target.value)} onKeyDown={e => e.key === 'Enter' && addTag()} />
            <Btn busy={busy === 'tag'} disabled={!tagDraft.trim()} onClick={addTag}>{t('waApp.record.add')}</Btn>
          </div>
        )}
      </div>

      <div className="space-y-1">
        <span className="text-xs font-medium text-foreground-secondary">{t('waApp.record.openTasks')}</span>
        {tasks.length === 0 && <p className="text-xs text-foreground-muted">{t('waApp.record.noTasks')}</p>}
        {tasks.map(task => (
          <div key={task.id} className="flex items-start gap-1.5 text-xs">
            {canWrite && (
              <button type="button" aria-label={t('waApp.record.completeTask', { title: task.title })} className="mt-0.5 shrink-0 rounded border border-border-default p-0.5 text-foreground-muted hover:bg-surface-secondary" onClick={() => void run(`done-${task.id}`, () => cust(`${customerId}/tasks/${task.id}`, 'PATCH', { status: 'completed' }), t('waApp.record.taskDone'))}>
                <Check className="h-3 w-3" />
              </button>
            )}
            <span className="min-w-0 flex-1 text-foreground-secondary [overflow-wrap:anywhere]">{task.title}</span>
            {task.due_date && <span className="shrink-0 whitespace-nowrap text-foreground-muted">{storeDate(task.due_date, locale, timeZone)}</span>}
            {PRIORITY_TONE[task.priority] && <Pill tone={PRIORITY_TONE[task.priority]}>{word('priority', task.priority)}</Pill>}
          </div>
        ))}
        {canWrite && (
          <div className="flex gap-1.5">
            <input className={field} value={taskDraft} maxLength={255} placeholder={t('waApp.record.addTask')} aria-label={t('waApp.record.newTask')} onChange={e => setTaskDraft(e.target.value)} onKeyDown={e => e.key === 'Enter' && addTask()} />
            <Btn busy={busy === 'task'} disabled={!taskDraft.trim()} onClick={addTask}>{t('waApp.record.add')}</Btn>
          </div>
        )}
      </div>

      <div className="space-y-1">
        <span className="text-xs font-medium text-foreground-secondary">{t('waApp.record.notes')}</span>
        {notes.length === 0 && <p className="text-xs text-foreground-muted">{t('waApp.record.noNotes')}</p>}
        {notes.slice(0, 5).map(n => (
          <div key={n.id} className="rounded-lg bg-surface-secondary px-2 py-1.5 text-xs">
            {n.title && <p className="font-medium text-foreground-secondary [overflow-wrap:anywhere]">{n.title}</p>}
            <p className="whitespace-pre-wrap text-foreground-secondary [overflow-wrap:anywhere]">{n.body}</p>
            <p className="text-[10px] text-foreground-muted">{[n.adminUsername, storeTime(n.createdAt, locale, timeZone, region?.country)].filter(Boolean).join(' · ')}</p>
          </div>
        ))}
        {canWrite && (
          <div className="space-y-1.5">
            <textarea className="min-h-[3.5rem] w-full rounded-lg border border-border-default bg-surface-primary p-2 text-xs text-foreground-primary placeholder:text-foreground-muted" value={noteDraft} maxLength={2000} placeholder={t('waApp.record.addNote')} aria-label={t('waApp.record.newNote')} onChange={e => setNoteDraft(e.target.value)} />
            <Btn busy={busy === 'note'} disabled={!noteDraft.trim()} onClick={addNote}>{t('waApp.record.saveNote')}</Btn>
          </div>
        )}
      </div>

      <div className="space-y-1">
        <span className="text-xs font-medium text-foreground-secondary">{t('waApp.record.timeline')}</span>
        {timeline.length === 0 && <p className="text-xs text-foreground-muted">{t('waApp.record.nothingYet')}</p>}
        {timeline.map(i => (
          <div key={i.id} className="flex items-start gap-1.5 text-xs">
            <span className="shrink-0"><Pill>{word('channel', i.channel)}</Pill></span>
            <span className="min-w-0 flex-1 text-foreground-secondary [overflow-wrap:anywhere]">
              {entry(i)}
            </span>
            <span className="shrink-0 whitespace-nowrap text-[10px] text-foreground-muted">{storeTime(i.at, locale, timeZone, region?.country)}</span>
          </div>
        ))}
      </div>
    </Section>
  )
}
