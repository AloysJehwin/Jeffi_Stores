'use client'

import { useCallback, useEffect, useState } from 'react'
import { Check, ExternalLink, RefreshCw, Sparkles, X } from 'lucide-react'
import { useActionToast } from '@/components/admin/kit/toast'
import { useCanUseAi, useCanWrite, useHasScope } from '@/contexts/AdminScopesContext'
import { Btn, Pill, Section } from '@/components/admin/support/ops-ui'
import { ap } from '@/lib/shared/admin-path'
import type { CustomerNote } from '@/lib/shared/customer-notes-shared'
import type { ConversationItem } from '@/lib/shared/customer-conversations-shared'
import type { HealthBreakdown } from '@/lib/shared/customer-health'
import { cust, field, istDate, istTime } from './api'

interface Tag { id: string; tag: string }
interface Task { id: string; title: string; due_date: string | null; priority: string; status: string }

const RISK = { healthy: ['green', 'Healthy'], rising_concern: ['amber', 'Rising concern'], high: ['red', 'High churn risk'] } as const
const PRIORITY_TONE: Record<string, 'red' | 'amber' | 'muted'> = { urgent: 'red', high: 'amber' }
const TIMELINE = 15

/** The customer's notes, tags, tasks, health, AI summary and a cross-channel timeline (the customer pages' own endpoints). */
export default function CustomerRecord({ customerId }: { customerId: string }) {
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
    const [t, k, n, h, s, c] = await Promise.all([
      cust<{ tags: Tag[] }>(`${customerId}/tags`),
      cust<{ tasks: Task[] }>(`${customerId}/tasks?status=open`),
      cust<{ notes: CustomerNote[] }>(`${customerId}/notes`),
      cust<{ health: HealthBreakdown | null }>(`${customerId}/health`),
      cust<{ summary: string | null; generatedAt: string | null }>(`${customerId}/ai-summary`),
      cust<{ items: ConversationItem[] }>(`${customerId}/conversations?limit=${TIMELINE}`),
    ])
    setTags(t.data.tags ?? [])
    setTasks(k.data.tasks ?? [])
    setNotes(n.data.notes ?? [])
    setHealth(h.data.health ?? null)
    setSummary({ summary: s.data.summary ?? null, generatedAt: s.data.generatedAt ?? null })
    setTimeline((c.data.items ?? []).slice(0, TIMELINE))
  }, [customerId])

  useEffect(() => {
    if (canRead) void load()
  }, [canRead, load])

  if (!canRead) return null

  const run = async (key: string, fn: () => Promise<{ ok: boolean; error: string | null }>, done?: string) => {
    setBusy(key)
    const r = await fn()
    setBusy(null)
    if (!r.ok) {
      toast.error(r.error ?? 'Something went wrong')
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
    if (body) void run('note', () => cust(`${customerId}/notes`, 'POST', { body }), 'Note saved').then(ok => ok && setNoteDraft(''))
  }
  const risk = health ? RISK[health.churn_risk] : null

  return (
    <Section
      title="Customer record"
      defaultOpen={false}
      action={
        <a href={ap(`/admin/customers/${customerId}`)} className="inline-flex shrink-0 items-center gap-1 text-[11px] text-primary-600 hover:underline">
          Full record <ExternalLink className="h-3 w-3" />
        </a>
      }
    >
      <div className="flex flex-wrap items-center gap-1.5 text-xs">
        <span className="font-medium text-foreground-secondary">Health</span>
        {health && risk ? (
          <>
            <Pill tone={risk[0]}>{risk[1]}</Pill>
            <span className="text-foreground-muted">{Math.round(health.score)}/100</span>
          </>
        ) : (
          <span className="text-foreground-muted">Not scored yet</span>
        )}
        {canWrite && (
          <Btn busy={busy === 'health'} onClick={() => void run('health', () => cust(`${customerId}/health`, 'POST'), 'Health recomputed')} title="Recompute health">
            <RefreshCw className="h-3 w-3" /> Recompute
          </Btn>
        )}
      </div>

      <div className="space-y-1">
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs font-medium text-foreground-secondary">AI summary</span>
          {canAi && (
            <Btn busy={busy === 'ai'} onClick={() => void run('ai', () => cust(`${customerId}/ai-summary`, 'POST'), 'Summary refreshed')} title="Write a fresh summary with AI (billed to the store)">
              <Sparkles className="h-3 w-3" /> Refresh
            </Btn>
          )}
        </div>
        {summary.summary ? (
          <p className="whitespace-pre-wrap text-xs text-foreground-secondary [overflow-wrap:anywhere]">
            {summary.summary}
            {summary.generatedAt && <span className="text-foreground-muted"> · {istDate(summary.generatedAt)}</span>}
          </p>
        ) : (
          <p className="text-xs text-foreground-muted">No summary yet.</p>
        )}
      </div>

      <div className="space-y-1">
        <span className="text-xs font-medium text-foreground-secondary">Tags</span>
        <div className="flex flex-wrap gap-1">
          {tags.length === 0 && <span className="text-xs text-foreground-muted">No tags.</span>}
          {tags.map(t => (
            <span key={t.id} className="inline-flex max-w-full items-center gap-1 rounded-full bg-surface-secondary px-2 py-0.5 text-[11px] text-foreground-secondary">
              <span className="min-w-0 [overflow-wrap:anywhere]">{t.tag}</span>
              {canWrite && (
                <button type="button" aria-label={`Remove tag ${t.tag}`} className="text-foreground-muted hover:text-foreground-primary" onClick={() => void run(`tag-${t.id}`, () => cust(`${customerId}/tags?tag=${encodeURIComponent(t.tag)}`, 'DELETE'))}>
                  <X className="h-3 w-3" />
                </button>
              )}
            </span>
          ))}
        </div>
        {canWrite && (
          <div className="flex gap-1.5">
            <input className={field} value={tagDraft} maxLength={60} placeholder="Add a tag" aria-label="New tag" onChange={e => setTagDraft(e.target.value)} onKeyDown={e => e.key === 'Enter' && addTag()} />
            <Btn busy={busy === 'tag'} disabled={!tagDraft.trim()} onClick={addTag}>Add</Btn>
          </div>
        )}
      </div>

      <div className="space-y-1">
        <span className="text-xs font-medium text-foreground-secondary">Open tasks</span>
        {tasks.length === 0 && <p className="text-xs text-foreground-muted">No open tasks.</p>}
        {tasks.map(t => (
          <div key={t.id} className="flex items-start gap-1.5 text-xs">
            {canWrite && (
              <button type="button" aria-label={`Complete task ${t.title}`} className="mt-0.5 shrink-0 rounded border border-border-default p-0.5 text-foreground-muted hover:bg-surface-secondary" onClick={() => void run(`done-${t.id}`, () => cust(`${customerId}/tasks/${t.id}`, 'PATCH', { status: 'completed' }), 'Task done')}>
                <Check className="h-3 w-3" />
              </button>
            )}
            <span className="min-w-0 flex-1 text-foreground-secondary [overflow-wrap:anywhere]">{t.title}</span>
            {t.due_date && <span className="shrink-0 whitespace-nowrap text-foreground-muted">{istDate(t.due_date)}</span>}
            {PRIORITY_TONE[t.priority] && <Pill tone={PRIORITY_TONE[t.priority]}>{t.priority}</Pill>}
          </div>
        ))}
        {canWrite && (
          <div className="flex gap-1.5">
            <input className={field} value={taskDraft} maxLength={255} placeholder="Add a task" aria-label="New task" onChange={e => setTaskDraft(e.target.value)} onKeyDown={e => e.key === 'Enter' && addTask()} />
            <Btn busy={busy === 'task'} disabled={!taskDraft.trim()} onClick={addTask}>Add</Btn>
          </div>
        )}
      </div>

      <div className="space-y-1">
        <span className="text-xs font-medium text-foreground-secondary">Notes</span>
        {notes.length === 0 && <p className="text-xs text-foreground-muted">No notes.</p>}
        {notes.slice(0, 5).map(n => (
          <div key={n.id} className="rounded-lg bg-surface-secondary px-2 py-1.5 text-xs">
            {n.title && <p className="font-medium text-foreground-secondary [overflow-wrap:anywhere]">{n.title}</p>}
            <p className="whitespace-pre-wrap text-foreground-secondary [overflow-wrap:anywhere]">{n.body}</p>
            <p className="text-[10px] text-foreground-muted">{[n.adminUsername, istTime(n.createdAt)].filter(Boolean).join(' · ')}</p>
          </div>
        ))}
        {canWrite && (
          <div className="space-y-1.5">
            <textarea className="min-h-[3.5rem] w-full rounded-lg border border-border-default bg-surface-primary p-2 text-xs text-foreground-primary placeholder:text-foreground-muted" value={noteDraft} maxLength={2000} placeholder="Add a note" aria-label="New note" onChange={e => setNoteDraft(e.target.value)} />
            <Btn busy={busy === 'note'} disabled={!noteDraft.trim()} onClick={addNote}>Save note</Btn>
          </div>
        )}
      </div>

      <div className="space-y-1">
        <span className="text-xs font-medium text-foreground-secondary">Timeline</span>
        {timeline.length === 0 && <p className="text-xs text-foreground-muted">Nothing yet.</p>}
        {timeline.map(i => (
          <div key={i.id} className="flex items-start gap-1.5 text-xs">
            <span className="shrink-0"><Pill>{i.channel}</Pill></span>
            <span className="min-w-0 flex-1 text-foreground-secondary [overflow-wrap:anywhere]">
              {i.direction === 'inbound' ? 'Customer: ' : i.direction === 'internal' ? 'Note: ' : ''}
              {(i.subject ? `${i.subject} · ` : '') + (i.body || '').slice(0, 120)}
            </span>
            <span className="shrink-0 whitespace-nowrap text-[10px] text-foreground-muted">{istTime(i.at)}</span>
          </div>
        ))}
      </div>
    </Section>
  )
}
