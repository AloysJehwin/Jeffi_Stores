'use client'

import { useCallback, useEffect, useState } from 'react'
import Link from 'next/link'
import { useTranslations } from 'next-intl'
import { useCanWrite } from '@/contexts/AdminScopesContext'
import { api, Badge, btnGhost } from '@/components/admin/kit/core'
import { ConfirmDialog } from '@/components/admin/kit/dialog'
import { Card, Field, Fields } from '@/components/admin/kit/layout'
import { useActionToast } from '@/components/admin/kit/toast'
import type { AgentRunRow, JobRow } from '@controller/lib/outreach/agent/types'
import CallPanelClient from './CallPanelClient'
import { API, BASE, inr, JOB_STATUS_TONE, LANGUAGE_LABEL, maskPhone, slugLabel } from './shared'
import { useOutreachText } from './outreach-text'
import Ltr from '@/components/ui/Ltr'

export const JobStatusChip = ({ status }: { status: string }) => {
  const text = useOutreachText()
  return <Badge tone={JOB_STATUS_TONE[status] ?? 'muted'}>{text.jobStatus(status)}</Badge>
}

type Row = Record<string, any>
type Detail = {
  job: JobRow
  contact: { id: string; kind: string; phone: string; owner_name: string | null; business_name: string | null; language: string | null; status: string; consent_whatsapp_at: string | null; opted_out_at: string | null; dnd_status: string | null; handoff_at: string | null; handoff_reason: string | null }
  run: AgentRunRow | null
  calls: Row[]
  messages: Row[]
  toolCalls: Row[]
}

const PHONE_LIKE = /^\+?\d{10,14}$/
const show = (v: unknown): string => (v == null || v === '' ? '-' : typeof v === 'string' ? (PHONE_LIKE.test(v) ? maskPhone(v) : v) : typeof v === 'object' ? JSON.stringify(v) : String(v))
const OPEN = ['queued', 'active', 'waiting']

/** One job: inputs, resolved references, contact, status with Cancel / Retry, calls, messages and the tool call timeline. */
export default function JobDetailClient({ jobId, onBack }: { jobId: string; onBack: () => void }) {
  const tx = useTranslations('controller.console')
  const text = useOutreachText()
  const canWrite = useCanWrite('ecom_outreach:write')
  const toast = useActionToast()
  const [d, setD] = useState<Detail | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const [confirming, setConfirming] = useState(false)

  const load = useCallback(async () => {
    const { ok, data } = await api<Detail>(`${API}/jobs/${jobId}`)
    if (!ok) return setError(data.error || tx('outreach.jobDetail.loadFailed'))
    setError(null)
    setD(data)
  }, [jobId, tx])
  useEffect(() => {
    load()
  }, [load])

  async function act(action: 'cancel' | 'retry') {
    setBusy(action)
    const { ok, data } = await api(`${API}/jobs/${jobId}`, { method: 'PATCH', json: { action } })
    setBusy(null)
    setConfirming(false)
    if (!ok) return toast.error(data.error || (action === 'cancel' ? tx('outreach.jobDetail.cancelFailed') : tx('outreach.jobDetail.retryFailed')))
    toast.success(action === 'cancel' ? tx('outreach.jobDetail.cancelled') : tx('outreach.jobDetail.requeued'))
    await load()
  }

  if (error) return <p className="break-words text-sm text-red-600 dark:text-red-400">{error}</p>
  if (!d) return <div className="h-48 rounded-xl border border-border-default bg-surface-elevated animate-pulse" />
  const { job, contact: c, run, calls, messages, toolCalls } = d
  const open = OPEN.includes(job.status)
  const canRetry = job.status === 'failed' || job.status === 'cancelled'
  const inputs = Object.entries(job.inputs ?? {})
  const refs = Object.entries(job.refs ?? {}) as [string, Row][]
  const name = c.owner_name || c.business_name || '-'

  return (
    <div className="space-y-5 max-md:space-y-4">
      <Card
        title={tx('outreach.jobDetail.title')}
        hint={tx('outreach.jobDetail.hint', { source: text.source(job.source), date: text.when(job.created_at) })}
        action={
          // On a phone one status and two buttons (Cancel and Retry never show together); the outcome is in the fields below.
          <div className="flex flex-wrap items-center gap-2 max-md:gap-1.5">
            <JobStatusChip status={job.status} />
            {job.outcome && <span className="max-md:hidden"><Badge tone="blue">{slugLabel(job.outcome)}</Badge></span>}
            <button type="button" className={btnGhost} onClick={onBack}>
              {tx('outreach.jobDetail.back')}
            </button>
            {canWrite && open && (
              <button type="button" className={btnGhost} disabled={busy === 'cancel'} onClick={() => setConfirming(true)}>
                {tx('outreach.jobDetail.cancel')}
              </button>
            )}
            {canWrite && canRetry && (
              <button type="button" className={btnGhost} disabled={busy === 'retry'} onClick={() => act('retry')}>
                {tx('outreach.jobDetail.retry')}
              </button>
            )}
          </div>
        }
      >
        <Fields cols={3}>
          <Field label={tx('outreach.jobDetail.due')} value={text.when(job.due_at)} />
          <Field label={tx('outreach.jobDetail.ended')} value={text.when(job.ended_at)} />
          <Field label={tx('outreach.jobDetail.attempts')} value={`${job.attempts}`} />
          <Field label={tx('outreach.jobDetail.sourceRef')} value={job.source_ref ?? '-'} mono />
          <Field label={tx('outreach.jobDetail.outcome')} value={slugLabel(job.outcome)} />
          <Field label={tx('outreach.jobDetail.updated')} value={text.when(job.updated_at)} />
        </Fields>
        {job.result && !!Object.keys(job.result).length && (
          <pre dir="ltr" aria-label={tx('outreach.jobDetail.result')} className="mt-3 max-h-48 overflow-auto rounded-lg bg-surface-secondary p-3 text-xs font-mono whitespace-pre-wrap break-words">{JSON.stringify(job.result, null, 2)}</pre>
        )}
      </Card>
      <ConfirmDialog
        open={confirming}
        variant="danger"
        title={tx('outreach.jobDetail.cancel')}
        message={tx('outreach.jobDetail.cancelNote')}
        confirmLabel={tx('outreach.jobDetail.confirmCancel')}
        cancelLabel={tx('outreach.actions.keep')}
        onClose={yes => {
          setConfirming(false)
          if (yes) act('cancel')
        }}
      />

      <div className="grid grid-cols-1 xl:grid-cols-2 gap-5 max-md:gap-4 items-start">
        <Card title={tx('outreach.jobDetail.contact')}>
          <Fields cols={2}>
            <Field label={tx('outreach.jobDetail.name')} value={name} />
            <Field label={tx('outreach.jobDetail.phone')} value={<span className="tabular-nums">{maskPhone(c.phone)}</span>} />
            <Field label={tx('outreach.jobDetail.language')} value={(c.language && LANGUAGE_LABEL[c.language]) || '-'} />
            <Field label={tx('outreach.jobDetail.status')} value={text.contactState(c.status)} />
            <Field label={tx('outreach.jobDetail.whatsappConsent')} value={c.consent_whatsapp_at ? tx('outreach.contact.consentGiven', { date: text.when(c.consent_whatsapp_at) }) : tx('outreach.contact.consentNotGiven')} />
            <Field label={tx('outreach.jobDetail.dnd')} value={c.dnd_status != null ? text.dndState(c.dnd_status) : '-'} />
            {c.opted_out_at && <Field label={tx('outreach.jobDetail.optedOut')} value={text.when(c.opted_out_at)} />}
            {c.handoff_at && <Field label={tx('outreach.jobDetail.handedOff')} value={`${text.when(c.handoff_at)}${c.handoff_reason ? ` · ${c.handoff_reason}` : ''}`} />}
          </Fields>
          <Link href={`${BASE}/contacts/${c.id}`} className="mt-3 inline-block text-xs text-accent-500 hover:underline">
            {tx('outreach.jobDetail.openContact')}
          </Link>
        </Card>

        <Card title={tx('outreach.jobDetail.inputs')}>
          {!inputs.length ? (
            <p className="text-sm text-foreground-muted">{tx('outreach.jobDetail.noInputs')}</p>
          ) : (
            <dl className="space-y-1">
              {inputs.map(([k, v]) => (
                <div key={k} className="flex gap-2 text-sm">
                  <dt className="w-36 shrink-0 font-mono text-xs text-foreground-muted pt-0.5 break-words">{k}</dt>
                  <dd className="min-w-0 break-words">{show(v)}</dd>
                </div>
              ))}
            </dl>
          )}
        </Card>
      </div>

      {!!refs.length && (
        <Card title={tx('outreach.jobDetail.refs')} hint={tx('outreach.jobDetail.refsHint')}>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {refs.map(([kind, r]) => (
              <div key={kind} className="rounded-lg bg-surface-secondary p-3 space-y-1">
                <div className="text-xs font-semibold uppercase tracking-wide text-foreground-muted">{kind}</div>
                {Object.entries(r)
                  .filter(([k]) => k !== 'id' && k !== 'key')
                  .map(([k, v]) => (
                    <div key={k} className="flex gap-2 text-sm">
                      <span className="w-28 shrink-0 break-words text-xs text-foreground-muted pt-0.5">{k}</span>
                      <span className="min-w-0 break-words">{typeof v === 'string' && /^\d{4}-\d{2}-\d{2}T/.test(v) ? text.when(v) : show(v)}</span>
                    </div>
                  ))}
              </div>
            ))}
          </div>
        </Card>
      )}

      {run && (
        <Card title={tx('outreach.jobDetail.run')} hint={tx('outreach.jobDetail.runHint')}>
          <Fields cols={3}>
            <Field label={tx('outreach.jobDetail.agentVersion')} value={<span className="font-mono text-xs break-all">{run.skill_ref}</span>} />
            <Field label={tx('outreach.jobDetail.status')} value={text.runState(run.status)} />
            <Field label={tx('outreach.runFields.turns')} value={`${run.turns}`} />
            <Field label={tx('outreach.runFields.spend')} value={<span className="tabular-nums">{inr(run.spend_paise)}</span>} />
            <Field label={tx('outreach.runFields.lastChannel')} value={run.last_channel ? text.channel(run.last_channel) : '-'} />
            <Field label={tx('outreach.runFields.started')} value={text.when(run.started_at)} />
          </Fields>
        </Card>
      )}

      <div className="space-y-3">
        <h2 className="text-sm font-semibold uppercase tracking-wide text-foreground">{tx('outreach.calls.title')}</h2>
        {!calls.length && <p className="text-sm text-foreground-muted">{tx('outreach.calls.none')}</p>}
        {calls.map(call => (
          <div key={call.id} className="rounded-xl border border-border-default bg-surface-elevated p-4 sm:p-5 space-y-2">
            <div className="flex flex-wrap items-center gap-2 text-sm">
              <Badge tone={call.status === 'completed' ? 'green' : call.status === 'failed' ? 'red' : 'muted'}>{text.callStatus(call.status)}</Badge>
              <span className="text-foreground-muted">{text.when(call.started_at ?? call.created_at)}</span>
              {call.outcome && <span className="text-foreground-muted">{text.callOutcome(call.outcome)}</span>}
              {call.duration_s != null && <span className="text-foreground-muted tabular-nums">{tx('outreach.call.seconds', { seconds: String(call.duration_s) })}</span>}
            </div>
            {call.summary && <p className="text-sm">{call.summary}</p>}
            <CallPanelClient callId={call.id} />
          </div>
        ))}
      </div>

      <Card title={tx('outreach.jobDetail.messages')} flush>
        {!messages.length ? (
          <p className="px-4 pb-4 sm:px-5 sm:pb-5 text-sm text-foreground-muted">{tx('outreach.jobDetail.noMessages')}</p>
        ) : (
          <ul className="divide-y divide-border-default/60">
            {messages.map(m => (
              <li key={m.id} className="px-4 sm:px-5 py-2 text-sm space-y-0.5">
                <div className="flex flex-wrap items-center gap-2 text-xs text-foreground-muted">
                  <Badge tone={m.direction === 'inbound' ? 'blue' : 'muted'}>{m.direction === 'inbound' ? tx('outreach.message.in') : tx('outreach.message.out')}</Badge>
                  <span>{text.when(m.created_at)}</span>
                  {m.template_slug && <span className="min-w-0 break-all font-mono"><Ltr>{m.template_slug}</Ltr></span>}
                  {m.status && <span>{text.messageState(m.status)}</span>}
                </div>
                {m.body && <p className="break-words whitespace-pre-wrap">{m.body}</p>}
              </li>
            ))}
          </ul>
        )}
      </Card>

      <Card title={tx('outreach.jobDetail.toolCalls')} hint={tx('outreach.jobDetail.toolCallsHint')} flush>
        {!toolCalls.length ? (
          <p className="px-4 pb-4 sm:px-5 sm:pb-5 text-sm text-foreground-muted">{tx('outreach.jobDetail.noToolCalls')}</p>
        ) : (
          <ol className="divide-y divide-border-default/60">
            {toolCalls.map(t => {
              const data = (t.data ?? {}) as Row
              return (
                <li key={t.id} className="px-4 sm:px-5 py-2 text-sm">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="min-w-0 break-all font-mono text-xs font-medium">{data.tool ?? tx('outreach.jobDetail.tool')}</span>
                    <Badge tone={data.ok ? 'green' : 'red'}>{data.ok ? tx('outreach.jobDetail.ok') : tx('outreach.jobDetail.failed')}</Badge>
                    {data.channel && <span className="text-xs text-foreground-muted">{text.channel(data.channel)}</span>}
                    <span className="text-xs text-foreground-muted">{text.when(t.created_at)}</span>
                  </div>
                  {data.error && <p className="break-words text-xs text-red-600 dark:text-red-400">{String(data.error)}</p>}
                  {data.say && <p className="break-words text-xs text-foreground-muted">{tx('outreach.jobDetail.said', { text: String(data.say) })}</p>}
                  {data.args && Object.keys(data.args).length > 0 && (
                    <details className="text-xs">
                      <summary className="cursor-pointer text-foreground-muted max-md:relative max-md:hit-44">{tx('outreach.jobDetail.arguments')}</summary>
                      <pre dir="ltr" className="mt-1 max-h-40 overflow-auto rounded-lg bg-surface-secondary p-2 whitespace-pre-wrap break-words">{JSON.stringify(data.args, null, 2)}</pre>
                    </details>
                  )}
                </li>
              )
            })}
          </ol>
        )}
      </Card>
    </div>
  )
}
