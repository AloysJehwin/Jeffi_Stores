'use client'

import { useState } from 'react'
import { useTranslations } from 'next-intl'
import { ChevronDown, X } from 'lucide-react'
import { api, btnGhost } from '@/components/admin/kit/core'
import IconButton from '@/components/ui/IconButton'
import { useIsMobile } from '@/hooks/useIsMobile'
import type { WorkflowRunRow, WorkflowStepRow } from '@controller/lib/outreach/workflows/types'
import { maskPhone } from '@controller/app/(controller)/controller/workflows/shared'
import { textKey } from '../workflows/node-text'
import { WF_API } from '../workflows/types'
import { useRunText } from './run-text'

// i18n-keys: controller.workflows.runPage.why.*
// i18n-keys: controller.workflows.runPage.holder.*

const PHONE_LIKE = /(?<![\w-])\+?\d{10,14}(?![\w-])/g
const mask = (s: string) => s.replace(PHONE_LIKE, m => maskPhone(m))
// Past this, the wake time has gone by without the workflow worker picking the run up.
const OVERDUE_MS = 2 * 60_000

type NoticeRun = Pick<WorkflowRunRow, 'status' | 'wait' | 'wake_at' | 'current_node_id'> & { is_dry?: boolean }

export type RunNoticeInfo =
  | { kind: 'held'; nodeId: string; reason: string; heldBy: Record<string, unknown> | null; nextTry: string; overdue: boolean }
  | { kind: 'paused'; nextTry: string; overdue: boolean }
  | { kind: 'dryCall'; nodeId: string }
  | { kind: 'noCall'; nodeId: string; reason: string }
  | { kind: 'endedHeld'; nodeId: string; reason: string }

const str = (v: unknown) => (typeof v === 'string' ? v : '')
const outOf = (s: WorkflowStepRow | undefined) => (s?.output ?? {}) as Record<string, unknown>
/** A step that dials: the Phone Call node, or the retired Call. */
const dials = (s: WorkflowStepRow) => s.node_type === 'phone_call' || s.node_type === 'call.place'
/** `not_test_number: +91… is not …` → `not_test_number`. */
const codeOf = (reason: string) => reason.split(':')[0].trim()
const detailOf = (reason: string) => reason.slice(reason.indexOf(':') + 1 || reason.length).trim()

/** Why the run has not placed a call, or is not moving: a held or paused step, a dry run, a call node that gave up. Null when nothing needs saying. */
export function runNotice(run: NoticeRun, steps: WorkflowStepRow[], now: number): RunNoticeInfo | null {
  const last = steps[steps.length - 1]
  if (run.status === 'running' || run.status === 'waiting') {
    if (run.status !== 'waiting') return null
    if (run.wait) return run.is_dry && run.wait.event === 'call.ended' ? { kind: 'dryCall', nodeId: run.wait.nodeId } : null
    if (!run.wake_at) return null
    const overdue = Date.parse(run.wake_at) < now - OVERDUE_MS
    if (last?.status === 'blocked' && last.node_id === run.current_node_id) {
      const o = outOf(last)
      const heldBy = o.heldBy && typeof o.heldBy === 'object' ? (o.heldBy as Record<string, unknown>) : null
      return { kind: 'held', nodeId: last.node_id, reason: str(o.reason) || 'held', heldBy, nextTry: run.wake_at, overdue }
    }
    return { kind: 'paused', nextTry: run.wake_at, overdue }
  }
  if (steps.some(s => dials(s) && typeof outOf(s).callId === 'string')) return null
  if (last?.status === 'blocked') return { kind: 'endedHeld', nodeId: last.node_id, reason: str(outOf(last).reason) || 'held' }
  const gaveUp = [...steps].reverse().find(s => dials(s) && (s.status === 'error' || s.port === 'failed' || s.port === 'error'))
  if (gaveUp) return { kind: 'noCall', nodeId: gaveUp.node_id, reason: str(outOf(gaveUp).error) || gaveUp.error || 'failed' }
  if (run.is_dry) {
    const call = steps.find(s => dials(s))
    if (call) return { kind: 'dryCall', nodeId: call.node_id }
  }
  return null
}

/** A closed notice stays closed on this device until the run is held or paused again, or for another reason; a held or
 * paused one also comes back once its time has passed and nothing picked the run up. */
const closedKey = (runId: string, info: RunNoticeInfo) =>
  `run-notice:${runId}:${info.kind}:${'reason' in info ? codeOf(info.reason) : ''}:${'nextTry' in info ? info.nextTry : ''}${'overdue' in info && info.overdue ? ':overdue' : ''}`
const wasClosed = (key: string) => {
  try {
    return localStorage.getItem(key) === '1'
  } catch {
    return false
  }
}

/** "Try again now": moves a held or paused run at once. The notice and the run page's actions both offer it. */
export async function tryRunNow(runId: string): Promise<{ ok: boolean; error?: string }> {
  const { ok, data } = await api<{ status: string }>(`${WF_API}/runs/${runId}`, { method: 'POST', json: { action: 'continue' } })
  return { ok, error: data.error }
}

/** The run page's plain-words line on why no call went out (or why the run is not moving), with "Try again now" for a held or paused run.
 * Closable; on a phone its first line (two at most) shows and a tap opens the rest. */
export default function RunNotice({ runId, run, steps, labelOf, onChanged }: { runId: string; run: NoticeRun; steps: WorkflowStepRow[]; labelOf: (id: string) => string; onChanged: () => void }) {
  const tp = useTranslations('controller.workflows.runPage')
  const tc = useTranslations('common')
  const rt = useRunText()
  const phone = useIsMobile()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [open, setOpen] = useState(false)
  const [closed, setClosed] = useState<string[]>([])
  const info = runNotice(run, steps, Date.now())
  if (!info) return null
  const key = closedKey(runId, info)
  if (closed.includes(key) || wasClosed(key)) return null
  const close = () => {
    try {
      localStorage.setItem(key, '1')
    } catch {
      // No storage: closed for this visit only.
    }
    setClosed(c => [...c, key])
  }

  const words = tp as unknown as { (key: string, values?: Record<string, string>): string; has(key: string): boolean }
  const why = (reason: string): string => {
    // A hold the node gave up on reads as the hold itself.
    if (codeOf(reason) === 'blocked_too_long' && detailOf(reason)) return why(detailOf(reason))
    const key = `why.${textKey(codeOf(reason))}`
    return words.has(key) ? words(key, { detail: mask(detailOf(reason)) }) : tp('why.other', { reason: mask(reason) })
  }
  const holder = (h: Record<string, unknown> | null) => {
    if (!h) return null
    const kind = str(h.kind)
    const key = `holder.${textKey(kind)}`
    const values = { what: str(h.what) || str(h.id).slice(0, 8), since: rt.when(str(h.since) || null) }
    return words.has(key) ? words(key, values) : null
  }

  async function tryNow() {
    setBusy(true)
    setError(null)
    const out = await tryRunNow(runId)
    setBusy(false)
    if (!out.ok) return setError(out.error || tp('notice.tryNowFailed'))
    onChanged()
  }

  const amber = 'rounded-lg border border-amber-500/40 bg-amber-500/10 p-3 text-sm text-amber-900 dark:text-amber-200'
  const red = 'rounded-lg border border-red-500/40 bg-red-500/10 p-3 text-sm text-red-800 dark:text-red-200'
  const name = 'nodeId' in info ? labelOf(info.nodeId) : ''
  const canTry = info.kind === 'held' || info.kind === 'paused'

  const head =
    info.kind === 'held' ? tp('notice.held', { name })
    : info.kind === 'paused' ? tp('notice.paused', { when: rt.when(info.nextTry) })
    : info.kind === 'dryCall' ? tp(run.status === 'waiting' ? 'notice.dryWaiting' : 'notice.dryDone', { name })
    : info.kind === 'noCall' ? tp('notice.noCall', { name })
    : tp('notice.endedHeld', { name })
  const folds = phone && ('reason' in info || canTry)

  return (
    <div role="status" aria-label={tp('notice.aria')} className={`break-words ${info.kind === 'noCall' || info.kind === 'endedHeld' ? red : amber}`}>
      <div className="flex items-start gap-2">
        <div className="min-w-0 flex-1">
          {folds ? (
            <button type="button" aria-expanded={open} onClick={() => setOpen(o => !o)} className="flex w-full min-w-0 items-start gap-1 text-start font-medium">
              <span className={`min-w-0 ${open ? '' : 'line-clamp-2'}`}>{head}</span>
              <ChevronDown aria-hidden className={`mt-0.5 h-4 w-4 shrink-0 transition-transform ${open ? 'rotate-180' : ''}`} />
            </button>
          ) : (
            <p className="font-medium">{head}</p>
          )}
          {(!folds || open) && (
            <>
              {'reason' in info && <p className="mt-1">{why(info.reason)}</p>}
              {info.kind === 'held' && holder(info.heldBy) && <p className="mt-1">{holder(info.heldBy)}</p>}
              {info.kind === 'held' && <p className="mt-1">{tp('notice.nextTry', { when: rt.when(info.nextTry) })}</p>}
              {canTry && info.overdue && <p className="mt-1">{tp('notice.overdue')}</p>}
              {canTry && (
                <div className="mt-2 flex flex-wrap items-center gap-2">
                  <button type="button" className={btnGhost} disabled={busy} onClick={tryNow}>{busy ? tp('notice.trying') : tp('notice.tryNow')}</button>
                  {error && <span role="alert" className="min-w-0 text-xs text-red-700 dark:text-red-300">{error}</span>}
                </div>
              )}
            </>
          )}
        </div>
        <IconButton icon={X} label={tc('actions.close')} onClick={close} />
      </div>
    </div>
  )
}
