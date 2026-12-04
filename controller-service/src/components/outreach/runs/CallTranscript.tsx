'use client'

import { Fragment, useEffect, useRef, useState } from 'react'
import { ExternalLink } from 'lucide-react'
import { api, Badge, when } from '@/components/admin/kit/core'
import type { Tone } from '@/components/admin/kit/tones'
import IconButton from '@/components/ui/IconButton'
import type { WorkflowRunLogRow } from '@controller/lib/outreach/workflows/types'
import { API, maskPhone } from '@controller/app/(controller)/controller/workflows/shared'

// One call of a call step: its run-log lines (kind 'call') as a chat, with where it ended or broke, and the recording.
// The recording link is signed on view by the calls API and never stored in the log.

const PHONE_LIKE = /(?<![\w-])\+?\d{10,14}(?![\w-])/g
const mask = (s: string) => s.replace(PHONE_LIKE, m => maskPhone(m))

interface CallData {
  call?: string
  callId?: string
  at?: string
  offsetS?: number
  role?: string
  text?: string
  interrupted?: boolean
  status?: string
  hangupBy?: string
  endReason?: string
  reason?: string
  providerStatus?: string
  providerCode?: string
  providerReason?: string
  durationS?: number
  outcome?: string
}

interface Detail {
  call: { status?: string; outcome?: string | null; summary?: string | null; answered_at?: string | null; has_recording?: boolean; transcript?: { role: string; text: string; at?: string; interrupted?: boolean }[] }
  recordingUrl: string | null
}

interface Item {
  id: string
  stage: string
  level: string
  text: string
  at: number
  offsetS: number | null
  role?: 'agent' | 'caller'
  interrupted?: boolean
}

const dataOf = (l: WorkflowRunLogRow): CallData => (l.data && typeof l.data === 'object' ? (l.data as CallData) : {})
export const callIdOf = (v: unknown): string | null => {
  const id = (v as { callId?: unknown } | null)?.callId
  return typeof id === 'string' && id ? id : null
}

const clock = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`
const STATUS: Record<string, { label: string; tone: Tone }> = {
  completed: { label: 'Completed', tone: 'green' },
  no_answer: { label: 'No answer', tone: 'amber' },
  busy: { label: 'Busy', tone: 'amber' },
  voicemail: { label: 'Voicemail', tone: 'amber' },
  failed: { label: 'Failed', tone: 'red' },
}
const WHO: Record<string, string> = { caller: 'Caller hung up', agent: 'Agent hung up', system: 'Ended by the system', operator: 'Ended by an operator' }
const LINE_CLS: Record<string, string> = { error: 'text-red-600 dark:text-red-400', warn: 'text-amber-700 dark:text-amber-400' }

function itemsOf(lines: WorkflowRunLogRow[], detail: Detail | null): Item[] {
  const items: Item[] = lines.map(l => {
    const d = dataOf(l)
    const turn = d.call === 'turn'
    const at = Date.parse(d.at ?? l.created_at)
    return {
      id: l.id,
      stage: d.call ?? '',
      level: l.level,
      text: mask(turn ? d.text ?? l.message : l.message.replace(/^\[\d+:\d{2}\] /, '')),
      at: Number.isNaN(at) ? 0 : at,
      offsetS: typeof d.offsetS === 'number' ? d.offsetS : null,
      ...(turn ? { role: d.role === 'agent' ? ('agent' as const) : ('caller' as const), interrupted: d.interrupted === true } : {}),
    }
  })
  // A call logged before its turns were: show the stored transcript.
  if (!items.some(i => i.role)) {
    const answered = detail?.call.answered_at ? Date.parse(detail.call.answered_at) : null
    ;(detail?.call.transcript ?? []).forEach((t, n) => {
      const at = t.at ? Date.parse(t.at) : NaN
      items.push({
        id: `stored-${n}`,
        stage: 'turn',
        level: 'info',
        text: mask(t.text),
        at: Number.isNaN(at) ? answered ?? 0 : at,
        offsetS: answered != null && !Number.isNaN(at) ? Math.max(0, Math.round((at - answered) / 1000)) : null,
        role: t.role === 'agent' ? 'agent' : 'caller',
        interrupted: t.interrupted === true,
      })
    })
  }
  return items.sort((a, b) => a.at - b.at)
}

export default function CallTranscript({ callId, lines, live }: { callId: string; lines: WorkflowRunLogRow[]; live: boolean }) {
  const [detail, setDetail] = useState<Detail | null>(null)
  const [refresh, setRefresh] = useState(0)
  const fetchedAt = useRef(0)
  const box = useRef<HTMLOListElement>(null)
  const stick = useRef(true)

  const end = lines.map(dataOf).find(d => d.call === 'ended')
  const broke = lines.map(dataOf).find(d => d.call === 'dial_failed' || d.call === 'stale')
  const done = !!end || !!broke

  useEffect(() => {
    let on = true
    api<Detail>(`${API}/calls/${callId}`).then(({ ok, data }) => {
      if (!on || !ok || !data?.call) return
      fetchedAt.current = Date.now()
      setDetail(data)
    })
    return () => {
      on = false
    }
  }, [callId, done, refresh])

  const items = itemsOf(lines, detail)
  useEffect(() => {
    const el = box.current
    if (el && live && !done && stick.current) el.scrollTop = el.scrollHeight
  }, [items.length, live, done])

  const status = end?.status ?? (broke ? 'failed' : null)
  const state = status ? STATUS[status] ?? { label: status, tone: 'muted' as Tone } : live ? { label: 'In progress', tone: 'blue' as Tone } : { label: 'No result', tone: 'muted' as Tone }
  const breakId = status === 'failed' ? items.find(i => i.level === 'error')?.id : undefined
  const meta = [
    end?.durationS ? clock(end.durationS) : null,
    end?.hangupBy ? WHO[end.hangupBy] : null,
    end?.endReason ?? end?.reason ?? null,
    [end?.providerStatus, end?.providerCode, end?.providerReason].filter(Boolean).join(' ') || null,
  ].filter(Boolean)
  const outcome = detail?.call.outcome ?? end?.outcome

  return (
    <div className="min-w-0 space-y-2 rounded-lg border border-border-default p-3" data-testid="call-transcript">
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <span className="font-medium text-foreground">Call</span>
        <Badge tone={state.tone}>{state.label}</Badge>
        {outcome && <Badge tone="muted">{outcome.replace(/_/g, ' ')}</Badge>}
        <span className="ml-auto">
          <IconButton icon={ExternalLink} label="Open call" size="sm" href={`/workflows/calls/${callId}`} />
        </span>
      </div>
      {meta.length > 0 && <p className="break-words text-xs text-foreground-muted">{mask(meta.join(' · '))}</p>}
      {detail?.call.summary && <p className="break-words text-sm text-foreground">{mask(detail.call.summary)}</p>}
      {detail?.recordingUrl ? (
        <audio
          controls
          preload="none"
          src={detail.recordingUrl}
          className="w-full"
          aria-label="Call recording"
          // The signed link lasts 15 minutes.
          onError={() => Date.now() - fetchedAt.current > 60_000 && setRefresh(n => n + 1)}
        />
      ) : (
        done && detail && <p className="text-xs text-foreground-muted">No recording.</p>
      )}
      <ol
        ref={box}
        aria-label="Call transcript"
        className="max-h-96 space-y-2 overflow-y-auto"
        onScroll={e => {
          const el = e.currentTarget
          stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 40
        }}
      >
        {items.length === 0 && <li className="text-xs text-foreground-muted">Nothing logged yet.</li>}
        {items.map(i => {
          const stamp = i.offsetS != null ? clock(i.offsetS) : i.at ? when(new Date(i.at).toISOString()) : ''
          return (
            <Fragment key={i.id}>
              {i.id === breakId && (
                <li className="flex items-center gap-2 text-[11px] font-semibold uppercase text-red-600 dark:text-red-400">
                  <span className="h-px flex-1 bg-red-500/40" />
                  Failed here
                  <span className="h-px flex-1 bg-red-500/40" />
                </li>
              )}
              {i.role ? (
                <li className={`flex flex-col ${i.role === 'caller' ? 'items-end' : 'items-start'}`}>
                  <span className="text-[11px] text-foreground-muted">
                    {i.role === 'agent' ? 'Agent' : 'Caller'}
                    {stamp && ` · ${stamp}`}
                    {i.interrupted && ' · cut off'}
                  </span>
                  <p className={`max-w-[85%] break-words rounded-lg px-3 py-1.5 text-sm text-foreground ${i.role === 'agent' ? 'bg-surface-secondary' : 'border border-border-default bg-surface'}`}>{i.text}</p>
                </li>
              ) : (
                <li className={`break-words text-center text-[11px] ${i.stage === 'ended' ? 'border-t border-border-default pt-2 font-semibold' : ''} ${LINE_CLS[i.level] ?? 'text-foreground-muted'}`}>
                  {stamp && `${stamp} · `}
                  {i.text}
                </li>
              )}
            </Fragment>
          )
        })}
        {live && !done && <li className="animate-pulse text-center text-[11px] text-foreground-muted">Listening for more…</li>}
      </ol>
    </div>
  )
}
