'use client'

import { useCallback, useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'
import { PhoneCall, Trash2 } from 'lucide-react'
import { useCanWrite } from '@/contexts/AdminScopesContext'
import { api, Badge, btnGhost, btnPrimary, when } from '@/components/admin/kit/core'
import { fieldInputCls } from '@/components/admin/kit/form'
import { ConfirmDialog } from '@/components/admin/kit/dialog'
import { Card, Field, Fields } from '@/components/admin/kit/layout'
import { useActionToast } from '@/components/admin/kit/toast'
import type { AgentRunRow, AgentTaskRow } from '@controller/lib/outreach/agent/types'
import type { OutreachCall, OutreachContact, OutreachEvent, OutreachMessage } from '@controller/lib/outreach/types'
import CallPanelClient from './CallPanelClient'
import { StatusChip } from './OutreachContactsClient'
import type { Tone } from '@/components/admin/kit/tones'
import { API, BASE, CHANNEL_LABEL, inr, LANGUAGE_LABEL, maskPhone } from './shared'

type Detail = { contact: OutreachContact; calls: OutreachCall[]; messages: OutreachMessage[]; events: OutreachEvent[]; agent?: { run: AgentRunRow | null; tasks: AgentTaskRow[] } }
type Action = 'requeue' | 'restore' | 'call_now' | 'not_interested' | 'suppress' | 'handoff' | 'resume' | 'delete'
// Statuses the dialler would call; Call now rings one of these right away.
const CALLABLE: readonly string[] = ['queued', 'no_answer', 'callback']
// Suppressed and opted-out contacts come back only through Restore (it also lifts the number's suppression).
const RESTORABLE: readonly string[] = ['suppressed', 'opted_out']

const RUN_TONE: Record<AgentRunRow['status'], Tone> = { active: 'green', handed_off: 'amber', completed: 'muted', stopped: 'red' }
const RUN_LABEL: Record<AgentRunRow['status'], string> = { active: 'Active', handed_off: 'Handed off', completed: 'Completed', stopped: 'Stopped' }
const TASK_TONE: Record<AgentTaskRow['status'], Tone> = { pending: 'blue', running: 'blue', done: 'green', cancelled: 'muted', failed: 'red' }
const truncate = (t: string | null, n = 80) => (!t ? '-' : t.length > n ? `${t.slice(0, n)}…` : t)

const isUrl = (v: unknown): v is string => typeof v === 'string' && /^https?:\/\//.test(v)

/** Preview / live links and the claim link's expiry the pipeline recorded on the audit trail, newest first wins. The claim link itself is never stored. */
export function linksFromEvents(events: OutreachEvent[]): { preview?: string; live?: string; claimExpiresAt?: string } {
  const out: { preview?: string; live?: string; claimExpiresAt?: string } = {}
  for (const e of events) {
    const d = e.data ?? {}
    if (!out.preview && isUrl(d.previewUrl)) out.preview = d.previewUrl
    if (!out.live && isUrl(d.liveUrl)) out.live = d.liveUrl
    const exp = d.claimExpiresAt ?? d.expires_at
    if (!out.claimExpiresAt && typeof exp === 'string' && !Number.isNaN(Date.parse(exp))) out.claimExpiresAt = exp
  }
  return out
}

const claimState = (c: OutreachContact, expiresAt?: string) =>
  c.claimed_owner_id ? 'Claimed' : c.claim_token_hash ? `Claim link sent${expiresAt ? ` · expires ${when(expiresAt)}` : ''}` : 'No claim link yet'

export default function ContactDetailClient({ contactId }: { contactId: string }) {
  const canWrite = useCanWrite('ecom_outreach:write')
  const toast = useActionToast()
  const [d, setD] = useState<Detail | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState<Action | null>(null)
  const [reason, setReason] = useState('')
  const [confirmRestore, setConfirmRestore] = useState(false)
  const [confirmDelete, setConfirmDelete] = useState(false)
  const router = useRouter()

  const load = useCallback(async () => {
    const { ok, data } = await api<Detail>(`${API}/contacts/${contactId}`)
    if (!ok) return setError(data.error || 'Could not load the contact')
    setD(data)
  }, [contactId])
  useEffect(() => {
    load()
  }, [load])
  // While a call is live, refresh so its status and transcript show up without a reload.
  const live = !!d?.calls.some(x => !x.ended_at && Date.now() - Date.parse(x.created_at) < 30 * 60_000)
  useEffect(() => {
    if (!live) return
    const t = setTimeout(load, 4000)
    return () => clearTimeout(t)
  }, [live, d, load])

  async function act(action: Action, note?: string) {
    setBusy(action)
    const { ok, data } = await api<Detail>(`${API}/contacts/${contactId}`, { method: 'PATCH', json: { action, ...(note ? { note } : {}) } })
    setBusy(null)
    if (!ok) return toast.error(data.error || 'Could not update the contact')
    setD(data)
    if (action === 'handoff' || action === 'resume') {
      setReason('')
      if (!data.agent) load()
    }
    toast.success(action === 'handoff' ? 'Handed off to the team' : action === 'resume' ? 'Agent resumed' : action === 'restore' ? 'Restored and queued' : action === 'call_now' ? 'Calling now' : 'Updated')
  }

  async function erase() {
    setBusy('delete')
    const { ok, data } = await api<{ siteDeleted: boolean }>(`${API}/contacts/${contactId}`, { method: 'DELETE' })
    setBusy(null)
    if (!ok) return toast.error(data.error || 'Could not delete the data')
    toast.success(data.siteDeleted ? 'Contact and Showcase deleted' : 'Contact deleted')
    router.push(`${BASE}?tab=contacts`)
  }

  if (error) return <p className="mt-4 text-sm text-red-600 dark:text-red-400">{error}</p>
  if (!d) return <div className="mt-4 h-48 rounded-xl border border-border-default bg-surface-elevated animate-pulse" />
  const { contact: c, calls, messages, events } = d
  const links = linksFromEvents(events)
  const consent = c.consent_whatsapp_at ? `Given ${when(c.consent_whatsapp_at)}` : 'Not given'
  const restorable = RESTORABLE.includes(c.status)
  const callable = CALLABLE.includes(c.status) && !c.opted_out_at && c.dnd_status !== 'dnd'

  return (
    <div className="mt-3 space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h1 className="text-2xl font-bold text-foreground break-words">{c.business_name}</h1>
          <p className="text-sm text-foreground-muted mt-0.5">
            {maskPhone(c.phone)} · {c.city || 'No city'} · {(c.language && LANGUAGE_LABEL[c.language]) || 'No language'}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <StatusChip status={c.status} />
          {canWrite && restorable && (
            <button type="button" className={btnGhost} disabled={!!busy} onClick={() => setConfirmRestore(true)}>
              Restore
            </button>
          )}
          {canWrite && callable && (
            <button type="button" className={`${btnPrimary} inline-flex items-center gap-1.5`} disabled={!!busy || live} onClick={() => act('call_now')}>
              <PhoneCall className="h-4 w-4" aria-hidden />
              {busy === 'call_now' ? 'Calling…' : live ? 'On a call' : 'Call now'}
            </button>
          )}
          {canWrite && !restorable && (
            <>
              <button type="button" className={btnGhost} disabled={!!busy} onClick={() => act('requeue')}>
                Requeue
              </button>
              <button type="button" className={btnGhost} disabled={!!busy} onClick={() => act('not_interested')}>
                Not interested
              </button>
              <button type="button" className={btnGhost} disabled={!!busy} onClick={() => act('suppress')}>
                Suppress
              </button>
            </>
          )}
          {canWrite && (
            <button type="button" className={`${btnGhost} !text-red-600 dark:!text-red-400`} disabled={!!busy || live} onClick={() => setConfirmDelete(true)}>
              <Trash2 className="h-4 w-4" aria-hidden />
              {busy === 'delete' ? 'Deleting…' : 'Delete data'}
            </button>
          )}
          <ConfirmDialog
            open={confirmDelete}
            variant="danger"
            title="Delete this contact's data?"
            message={`${c.business_name} (${maskPhone(c.phone)}): the contact, its calls, recordings, WhatsApp messages and timeline are deleted${c.showcase_site_id ? ', and so is its Showcase on ecom (the site, its studio draft, leads and pictures)' : ''}.\nThis cannot be undone. Their ecom account stays, and a suppressed number stays suppressed.`}
            confirmLabel="Delete data"
            onClose={yes => {
              setConfirmDelete(false)
              if (yes) erase()
            }}
          />
          <ConfirmDialog
            open={confirmRestore}
            title="Restore this contact?"
            message={`${maskPhone(c.phone)} comes off the suppression list, the opt-out is cleared and the contact is queued to be called again.\nOnly do this if they asked to hear from us again.`}
            confirmLabel="Restore"
            onClose={yes => {
              setConfirmRestore(false)
              if (yes) act('restore')
            }}
          />
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <Card title="Contact">
          <Fields>
            <Field label="Owner" value={c.owner_name || '-'} />
            <Field label="Category" value={c.category || '-'} />
            <Field label="Attempts" value={`${c.attempts}`} />
            <Field label="Next attempt" value={when(c.next_attempt_at)} />
            <Field label="DND" value={c.dnd_status} />
            <Field label="Opted out" value={c.opted_out_at ? when(c.opted_out_at) : 'No'} />
          </Fields>
        </Card>
        <div id="site">
          <Card title="Site and claim">
            <Fields cols={1}>
              <Field label="Site" value={c.showcase_site_id ? <span className="font-mono text-xs">{c.showcase_site_id}</span> : 'Not built yet'} />
              <Field label="Preview link" value={links.preview ? <a className="text-accent-500 hover:underline break-all" href={links.preview} target="_blank" rel="noreferrer">{links.preview}</a> : '-'} />
              <Field label="Live link" value={links.live ? <a className="text-accent-500 hover:underline break-all" href={links.live} target="_blank" rel="noreferrer">{links.live}</a> : '-'} />
              <Field label="Claim" value={claimState(c, links.claimExpiresAt)} />
            </Fields>
          </Card>
        </div>
        <Card title="WhatsApp consent" hint="Recorded before any WhatsApp message is sent.">
          <p className="text-sm text-foreground">{consent}</p>
          {c.consent_evidence && <pre className="mt-2 text-xs whitespace-pre-wrap break-words rounded-lg bg-surface-secondary p-2">{JSON.stringify(c.consent_evidence, null, 2)}</pre>}
        </Card>
        <Card title="WhatsApp messages" flush>
          {!messages.length ? (
            <p className="px-4 pb-4 sm:px-5 sm:pb-5 text-sm text-foreground-muted">No messages yet.</p>
          ) : (
            <ul className="divide-y divide-border-default/60">
              {messages.map(m => (
                <li key={m.id} className="px-4 sm:px-5 py-2.5 text-sm">
                  <div className="flex items-center gap-2 text-xs text-foreground-muted">
                    <Badge tone={m.direction === 'in' ? 'blue' : 'muted'}>{m.direction === 'in' ? 'In' : 'Out'}</Badge>
                    <span>{when(m.created_at)}</span>
                    {m.status && <span>{m.status}</span>}
                    {m.template_slug && <span className="truncate" title={m.template_slug}>{m.template_slug}</span>}
                  </div>
                  {m.body && <p className="mt-1 break-words">{m.body}</p>}
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>

      {d.agent && <AgentCard contact={c} agent={d.agent} canWrite={canWrite} busy={busy} reason={reason} setReason={setReason} act={act} />}

      <div className="space-y-3">
        <h2 className="text-sm font-semibold uppercase tracking-wide text-foreground">Calls</h2>
        {!calls.length && <p className="text-sm text-foreground-muted">No calls yet.</p>}
        {calls.map(call => (
          <div key={call.id} className="rounded-xl border border-border-default bg-surface-elevated p-4 sm:p-5 space-y-2">
            <div className="flex flex-wrap items-center gap-2 text-sm">
              <Badge tone={call.status === 'completed' ? 'green' : call.status === 'failed' ? 'red' : 'muted'}>{call.status}</Badge>
              <span className="text-foreground-muted">{when(call.started_at ?? call.created_at)}</span>
              {call.outcome && <span className="text-foreground-muted">{call.outcome.replace(/_/g, ' ')}</span>}
            </div>
            <CallPanelClient callId={call.id} />
          </div>
        ))}
      </div>

      <Card title="Timeline" flush>
        {!events.length ? (
          <p className="px-4 pb-4 sm:px-5 sm:pb-5 text-sm text-foreground-muted">No events.</p>
        ) : (
          <ol className="divide-y divide-border-default/60">
            {events.map(e => (
              <li key={e.id} className="px-4 sm:px-5 py-2 text-sm flex flex-wrap items-baseline gap-x-3 gap-y-0.5">
                <span className="font-medium text-foreground">{e.kind.replace(/[._]/g, ' ')}</span>
                <span className="text-xs text-foreground-muted">{when(e.created_at)}</span>
                {e.actor && <span className="text-xs text-foreground-muted">{e.actor}</span>}
              </li>
            ))}
          </ol>
        )}
      </Card>
    </div>
  )
}

function AgentCard({ contact: c, agent, canWrite, busy, reason, setReason, act }: {
  contact: OutreachContact
  agent: { run: AgentRunRow | null; tasks: AgentTaskRow[] }
  canWrite: boolean
  busy: Action | null
  reason: string
  setReason: (s: string) => void
  act: (a: Action, note?: string) => void
}) {
  const { run, tasks } = agent
  const handedOff = !!c.handoff_at || run?.status === 'handed_off'
  return (
    <Card
      title="Agent"
      hint="The AI agent's run for this contact: where it is, what it has scheduled and when a person took over."
      action={run && <Badge tone={RUN_TONE[run.status]}>{RUN_LABEL[run.status]}</Badge>}
    >
      <div className="space-y-4">
        {!run ? (
          <p className="text-sm text-foreground-muted">The agent has not started on this contact yet.</p>
        ) : (
          <Fields cols={3}>
            <Field label="Skill" value={<span className="font-mono text-xs break-all">{run.skill_ref}</span>} />
            <Field label="Turns" value={`${run.turns}`} />
            <Field label="Spend" value={<span className="tabular-nums">{inr(run.spend_paise)}</span>} />
            <Field label="Last channel" value={run.last_channel ? CHANNEL_LABEL[run.last_channel] ?? run.last_channel : '-'} />
            <Field label="Last turn" value={when(run.last_turn_at)} />
            <Field label="Started" value={when(run.started_at)} />
          </Fields>
        )}

        {handedOff && (
          <p className="rounded-lg bg-surface-secondary p-3 text-sm">
            Handed off to the team{c.handoff_at ? ` on ${when(c.handoff_at)}` : ''}. {c.handoff_reason ? `Reason: ${c.handoff_reason}` : 'No reason recorded.'} The agent stays quiet until you resume it.
          </p>
        )}

        <div>
          <h3 className="text-xs font-semibold uppercase tracking-wide text-foreground-muted mb-1">Scheduled tasks</h3>
          {!tasks.length ? (
            <p className="text-sm text-foreground-muted">No tasks.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="text-left text-xs text-foreground-muted border-b border-border-default [&>th]:font-medium">
                    <th className="py-1.5 pr-3">Kind</th>
                    <th className="py-1.5 pr-3">Due</th>
                    <th className="py-1.5 pr-3">Status</th>
                    <th className="py-1.5 pr-3">Reason</th>
                    <th className="py-1.5 pr-3">Instruction</th>
                    <th className="py-1.5 text-right">Attempts</th>
                  </tr>
                </thead>
                <tbody>
                  {tasks.map(t => (
                    <tr key={t.id} className="border-t border-border-default/60 align-top">
                      <td className="py-1.5 pr-3 whitespace-nowrap">{t.kind === 'call' ? 'Call' : 'WhatsApp turn'}</td>
                      <td className="py-1.5 pr-3 whitespace-nowrap">{when(t.due_at)}</td>
                      <td className="py-1.5 pr-3"><Badge tone={TASK_TONE[t.status]}>{t.status}</Badge></td>
                      <td className="py-1.5 pr-3">{t.reason || '-'}</td>
                      <td className="py-1.5 pr-3 max-w-xs" title={t.instruction ?? undefined}>{truncate(t.instruction)}</td>
                      <td className="py-1.5 text-right tabular-nums">{t.attempts}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        {canWrite && (
          <div className="flex flex-col sm:flex-row sm:items-center gap-2">
            {handedOff ? (
              <button type="button" className={btnGhost} disabled={!!busy} onClick={() => act('resume')}>
                Resume agent
              </button>
            ) : (
              <>
                <input aria-label="Hand-off reason" className={`${fieldInputCls} sm:max-w-sm`} placeholder="Reason (optional)" value={reason} maxLength={200} onChange={e => setReason(e.target.value)} />
                <button type="button" className={btnGhost} disabled={!!busy} onClick={() => act('handoff', reason.trim() || undefined)}>
                  Hand off to team
                </button>
              </>
            )}
          </div>
        )}
      </div>
    </Card>
  )
}
