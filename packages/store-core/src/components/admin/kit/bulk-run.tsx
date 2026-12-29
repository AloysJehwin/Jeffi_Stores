'use client'

import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { useTranslations } from 'next-intl'
import { X } from 'lucide-react'
import { useStoreFormatters } from '@/hooks/useStoreFormatters'
import { useActionToast } from './toast'

// A change made on many rows at once, a part at a time: how far it has come, Stop (after the part that runs), and a
// line with what came of it that stays until it is closed or the next one starts. Leaving the page stops it after the
// part in flight, with a notice of how far it came; no new run starts until that part is back.

export interface RunProblem {
  /** What it was about: a SKU, a product. */
  label: string
  reason: string
}

export interface RunResult {
  tone: 'success' | 'warning' | 'error'
  /** What came of it, in sentences. */
  lines: string[]
  problems?: RunProblem[]
  /** How many problems there were, where only some are listed. */
  problemCount?: number
  action?: { label: string; onClick: () => void }
}

export interface RunState {
  /** What is being done: "Sending to Amazon". */
  label: string
  done: number
  /** Unknown while the server works out what it is about. */
  total: number | null
  running: boolean
  stopping?: boolean
  result?: RunResult
}

export interface PartsOutcome {
  /** Rows that got through. */
  done: number
  stopped: boolean
  /** A part failed and ended it there. */
  failed: boolean
}

export interface BulkRun {
  state: RunState | null
  running: boolean
  begin: (label: string, total?: number | null) => void
  /** Runs `work` on `items`, `size` at a time, one part after the other; false from `work` ends it there. */
  parts: <T>(items: T[], size: number, work: (part: T[]) => Promise<boolean>) => Promise<PartsOutcome>
  finish: (result: RunResult) => void
  stop: () => void
  close: () => void
}

// Runs whose page was left and whose last part is still on its way.
let leaving = 0
const watchers = new Set<() => void>()
const bump = (by: number) => {
  leaving += by
  watchers.forEach(w => w())
}
const watch = (w: () => void) => {
  watchers.add(w)
  return () => {
    watchers.delete(w)
  }
}

export function useBulkRun(): BulkRun {
  const t = useTranslations('admin.kit')
  const f = useStoreFormatters()
  const toast = useActionToast()
  const [state, setState] = useState<RunState | null>(null)
  const halt = useRef(false)
  const label = useRef('')
  const looping = useRef(false)
  const gone = useRef(false)
  const counted = useRef(false)
  const another = useSyncExternalStore(watch, () => leaving > 0, () => false)
  useEffect(() => {
    gone.current = false
    return () => {
      gone.current = true
      halt.current = true
      if (looping.current) {
        counted.current = true
        bump(1)
      }
    }
  }, [])
  const parts: BulkRun['parts'] = async (items, size, work) => {
    let done = 0
    looping.current = true
    const end = (out: PartsOutcome) => {
      looping.current = false
      if (gone.current && done < items.length) {
        const what = label.current.replace(/[….\s]+$/, '')
        toast.warning(t('listTools.run.left', { label: what, done: f.number(done), total: f.number(items.length) }))
      }
      if (counted.current) {
        counted.current = false
        bump(-1)
      }
      return out
    }
    setState(s => s && { ...s, done, total: items.length })
    for (let i = 0; i < items.length; i += size) {
      if (halt.current) return end({ done, stopped: true, failed: false })
      const part = items.slice(i, i + size)
      if (!(await work(part))) return end({ done, stopped: false, failed: true })
      done += part.length
      setState(s => s && { ...s, done })
    }
    return end({ done, stopped: false, failed: false })
  }
  return {
    state,
    running: !!state?.running || another,
    begin: (next, total = null) => {
      halt.current = false
      label.current = next
      setState({ label: next, done: 0, total, running: true })
    },
    parts,
    finish: result => setState(s => ({ label: s?.label ?? '', done: s?.done ?? 0, total: s?.total ?? null, running: false, result })),
    stop: () => {
      halt.current = true
      setState(s => s && { ...s, stopping: true })
    },
    close: () => setState(null),
  }
}

const TONE = {
  success: 'border-green-500/40 bg-green-500/5',
  warning: 'border-amber-500/50 bg-amber-500/5',
  error: 'border-red-500/40 bg-red-500/5',
} as const

const SHOWN = 3
const btnCls = 'control-md whitespace-nowrap border border-border-default text-foreground hover:bg-surface-secondary disabled:opacity-50 max-md:px-2'

/** A run's line: how far it has come while it runs, then what came of it. */
export function RunLine({ run, className = '' }: { run: BulkRun; className?: string }) {
  const t = useTranslations('admin.kit')
  const f = useStoreFormatters()
  const s = run.state
  const [full, setFull] = useState(false)
  if (!s) return run.running ? <p role="status" className={`text-sm text-foreground-muted ${className}`}>{t('listTools.run.finishing')}</p> : null
  if (s.running) {
    const pct = s.total ? Math.min(100, Math.round((100 * s.done) / s.total)) : null
    return (
      <div role="status" aria-live="polite" className={`space-y-2 rounded-xl border border-accent-500/40 bg-surface-elevated px-4 py-3 text-sm max-md:px-3 ${className}`}>
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
          <p className="min-w-0 flex-1 font-medium text-foreground">
            {s.label}
            {s.total ? (
              <span className="ms-2 font-normal tabular-nums text-foreground-muted">{t('listTools.run.progress', { done: f.number(s.done), total: f.number(s.total) })}</span>
            ) : null}
          </p>
          {s.total ? (
            <button type="button" onClick={run.stop} disabled={s.stopping} className={btnCls}>
              {s.stopping ? t('listTools.run.stopping') : t('listTools.run.stop')}
            </button>
          ) : null}
        </div>
        <div
          role="progressbar"
          aria-label={s.label}
          aria-valuemin={0}
          aria-valuemax={s.total ?? undefined}
          aria-valuenow={s.total ? s.done : undefined}
          className="h-1.5 w-full overflow-hidden rounded-full bg-surface-secondary"
        >
          <div className={`h-full rounded-full bg-accent-500 ${pct == null ? 'w-1/3 animate-pulse' : 'transition-[width] duration-300'}`} style={pct == null ? undefined : { width: `${pct}%` }} />
        </div>
        {s.total ? <p className="text-xs text-foreground-muted">{t('listTools.run.keepOpen')}</p> : null}
      </div>
    )
  }
  const r = s.result
  if (!r) return null
  const problems = r.problems ?? []
  const more = Math.max(r.problemCount ?? problems.length, problems.length) - Math.min(SHOWN, problems.length)
  // Phones: the first line and one row of buttons (a note is at most two lines); the rest opens in place.
  const hidden = r.lines.length - 1 + Math.min(SHOWN, problems.length) + (more > 0 ? 1 : 0)
  const fold = full ? '' : 'max-md:hidden'
  return (
    <div role="status" aria-live="polite" className={`flex items-start gap-3 rounded-xl border px-4 py-3 text-sm max-md:px-3 ${TONE[r.tone]} ${className}`}>
      <div className="min-w-0 flex-1 space-y-1">
        {r.lines.map((line, i) => (
          <p key={i} className={i ? `text-foreground-secondary ${fold}` : 'font-medium text-foreground'}>
            {line}
          </p>
        ))}
        {problems.length > 0 && (
          <ul className={`space-y-0.5 text-xs text-foreground-secondary ${fold}`}>
            {problems.slice(0, SHOWN).map((p, i) => (
              <li key={i} className="break-words">
                <span className="font-medium text-foreground">{p.label}</span>: {p.reason}
              </li>
            ))}
            {more > 0 && <li>{t('listTools.run.more', { count: more, shown: f.number(more) })}</li>}
          </ul>
        )}
        {(r.action || hidden > 0) && (
          <div className={`flex flex-wrap items-center gap-2 pt-1 ${r.action ? '' : 'md:hidden'}`}>
            {hidden > 0 && (
              <button type="button" onClick={() => setFull(v => !v)} aria-expanded={full} className={`${btnCls} md:hidden`}>
                {full ? t('phoneLists.fewer') : t('phoneLists.moreLines', { count: hidden })}
              </button>
            )}
            {r.action && (
              <button type="button" onClick={r.action.onClick} className={btnCls}>
                {r.action.label}
              </button>
            )}
          </div>
        )}
      </div>
      <button
        type="button"
        onClick={run.close}
        aria-label={t('listTools.run.close')}
        className="-me-1 inline-flex h-control w-8 shrink-0 items-center justify-center rounded-lg text-foreground-muted hover:bg-surface-secondary hover:text-foreground"
      >
        <X className="h-4 w-4" />
      </button>
    </div>
  )
}
