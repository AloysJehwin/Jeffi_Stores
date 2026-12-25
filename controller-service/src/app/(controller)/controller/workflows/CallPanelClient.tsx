'use client'

import { useEffect, useState } from 'react'
import { useTranslations } from 'next-intl'
import { api, Badge, btnGhost } from '@/components/admin/kit/core'
import { Card } from '@/components/admin/kit/layout'
import { SegmentedControl } from '@/components/admin/kit/segmented'
import type { OutreachCall, OutreachEvent } from '@controller/lib/outreach/types'
import { API } from './shared'
import { FlagBadges } from './FlagBadges'
import { useOutreachText } from './outreach-text'

// GET /api/admin/ecom/outreach/calls/{id}: the call row plus a signed recording URL, consent and events.
// The reader is tolerant of the exact envelope: { call, recordingUrl, events } or the row with extras on top.
type CallView = OutreachCall & { recordingUrl?: string | null; recording_url?: string | null; recording?: string | { url?: string } | null; events?: OutreachEvent[] }

const recordingOf = (c: CallView): string | null => {
  const r = c.recordingUrl ?? c.recording_url ?? (typeof c.recording === 'string' ? c.recording : c.recording?.url)
  return r || null
}

type Turn = { who: string; text: string }
export function transcriptTurns(t: unknown): Turn[] {
  const list = typeof t === 'string' ? (() => { try { return JSON.parse(t) } catch { return [] } })() : t
  if (!Array.isArray(list)) return []
  return list
    .map((x: any) => ({ who: String(x?.role ?? x?.speaker ?? x?.who ?? ''), text: String(x?.text ?? x?.content ?? x?.message ?? '') }))
    .filter(x => x.text)
}

const rupees = (paise: number) => `₹${(paise / 100).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`
type Translate = (key: string, values?: Record<string, string>) => string
/** " · AI ₹1.20 · calling ₹0.90": what the call cost, once known. */
const costLine = (c: OutreachCall, tx: Translate) =>
  `${c.ai_cost_paise != null ? ` · ${tx('outreach.call.aiCost', { amount: rupees(c.ai_cost_paise) })}` : ''}${c.cost_paise != null ? ` · ${tx('outreach.call.callingCost', { amount: rupees(c.cost_paise) })}` : ''}`

const LANGUAGE_NAMES: Record<string, string> = { en: 'English', hi: 'Hindi', ta: 'Tamil', te: 'Telugu', kn: 'Kannada', ml: 'Malayalam', mr: 'Marathi', bn: 'Bengali', gu: 'Gujarati' }
const isCaller = (who: string) => /user|caller|customer|human/i.test(who)

export default function CallPanelClient({ callId, defaultOpen = false }: { callId: string; defaultOpen?: boolean }) {
  const tx = useTranslations('controller.console')
  const text = useOutreachText()
  const [open, setOpen] = useState(defaultOpen)
  const [call, setCall] = useState<CallView | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [english, setEnglish] = useState(false)
  const [translation, setTranslation] = useState<Array<string | null> | null>(null)
  const [translating, setTranslating] = useState(false)
  const [translateError, setTranslateError] = useState<string | null>(null)

  const showEnglish = async () => {
    setEnglish(true)
    if (translation || translating) return
    setTranslating(true)
    setTranslateError(null)
    const { ok, data } = await api<{ turns?: Array<string | null> }>(`${API}/calls/${callId}/translate`)
    setTranslating(false)
    if (!ok || !data.turns) {
      setEnglish(false)
      return setTranslateError(data.error || tx('outreach.call.translateFailed'))
    }
    setTranslation(data.turns)
  }

  useEffect(() => {
    if (!open || call) return
    api<any>(`${API}/calls/${callId}`).then(({ ok, data }) => {
      if (!ok) return setError(data.error || tx('outreach.call.loadFailed'))
      const row = data.call ?? data
      setCall({ ...row, recordingUrl: data.recordingUrl ?? data.recording_url ?? data.recording ?? row.recordingUrl, events: data.events ?? row.events })
    })
  }, [open, call, callId, tx])

  if (!open) {
    return (
      <button type="button" className={btnGhost} onClick={() => setOpen(true)}>
        {tx('outreach.call.show')}
      </button>
    )
  }
  if (error) return <p className="break-words text-sm text-red-600 dark:text-red-400">{error}</p>
  if (!call) return <div className="h-24 rounded-xl border border-border-default bg-surface-elevated animate-pulse" />
  const turns = transcriptTurns(call.transcript)
  const rec = recordingOf(call)
  const lang = call.language || null
  const langName = lang ? LANGUAGE_NAMES[lang] ?? lang : null
  const canTranslate = !!lang && lang !== 'en' && turns.length > 0
  return (
    <Card
      title={`${tx('outreach.call.title', { status: text.callStatus(call.status) })}${call.outcome ? ` · ${text.callOutcome(call.outcome)}` : ''}`}
      hint={`${text.when(call.started_at ?? call.created_at)}${call.duration_s != null ? ` · ${tx('outreach.call.seconds', { seconds: String(call.duration_s) })}` : ''}${call.language ? ` · ${call.language}` : ''}${costLine(call, tx)}`}
    >
      <div className="space-y-4">
        <FlagBadges flags={call.flags} />
        {call.summary && <p className="text-sm text-foreground">{call.summary}</p>}
        {call.error && <p className="break-words text-sm text-red-600 dark:text-red-400">{call.error}</p>}
        {rec ? (
          <audio controls preload="none" src={rec} className="w-full" aria-label={tx('outreach.call.recording')} />
        ) : (
          <p className="text-xs text-foreground-muted">{tx('outreach.call.noRecording')}</p>
        )}
        <div>
          <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-xs font-semibold uppercase tracking-wide text-foreground-muted">{tx('outreach.call.transcript')}</h3>
            {canTranslate && (
              <SegmentedControl
                ariaLabel={tx('outreach.call.transcriptLanguage')}
                value={english ? 'en' : 'orig'}
                onChange={v => (v === 'en' ? !translating && showEnglish() : setEnglish(false))}
                options={[{ value: 'orig', label: tx('outreach.call.original', { language: String(langName) }) }, { value: 'en', label: translating ? tx('outreach.call.translating') : 'English' }]}
              />
            )}
          </div>
          {translateError && <p className="mb-2 break-words text-sm text-red-600 dark:text-red-400">{translateError}</p>}
          {turns.length ? (
            <ol className="space-y-1.5 text-sm">
              {turns.map((t, i) => (
                <li key={i} className="flex gap-2">
                  <Badge tone={isCaller(t.who) ? 'blue' : 'muted'}>{isCaller(t.who) ? tx('outreach.call.caller') : tx('outreach.call.agent')}</Badge>
                  <div className="min-w-0 break-words">
                    <span>{t.text}</span>
                    {english && translation?.[i] && translation[i] !== t.text && <p className="mt-0.5 text-xs text-foreground-muted">{translation[i]}</p>}
                  </div>
                </li>
              ))}
            </ol>
          ) : (
            <p className="text-xs text-foreground-muted">{tx('outreach.call.noTranscript')}</p>
          )}
        </div>
        {call.consent && (
          <div>
            <h3 className="text-xs font-semibold uppercase tracking-wide text-foreground-muted mb-2">{tx('outreach.call.consent')}</h3>
            <pre dir="ltr" className="text-xs whitespace-pre-wrap break-words rounded-lg bg-surface-secondary p-2">{JSON.stringify(call.consent, null, 2)}</pre>
          </div>
        )}
        {!!call.events?.length && (
          <div>
            <h3 className="text-xs font-semibold uppercase tracking-wide text-foreground-muted mb-2">{tx('outreach.call.events')}</h3>
            <ul className="text-xs text-foreground-muted space-y-0.5">
              {call.events.map(e => (
                <li key={e.id}>
                  {text.when(e.created_at)} · {e.kind}
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>
    </Card>
  )
}
