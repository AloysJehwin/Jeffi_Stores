'use client'

import { useCallback, useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { Ban, PhoneCall, RotateCcw, ThumbsDown, Trash2, Undo2 } from 'lucide-react'
import { useCanWrite } from '@/contexts/AdminScopesContext'
import { api, Badge, btnGhost, btnPrimary } from '@/components/admin/kit/core'
import { fieldInputCls } from '@/components/admin/kit/form'
import { phoneIcon } from '@/components/admin/kit/phone-icon'
import { ConfirmDialog } from '@/components/admin/kit/dialog'
import { Card, Field, Fields } from '@/components/admin/kit/layout'
import { headerRow, headerSide, headerStates } from '@/components/admin/kit/header-layout'
import { useActionToast } from '@/components/admin/kit/toast'
import type { AgentRunRow, AgentTaskRow } from '@controller/lib/outreach/agent/types'
import { flagList } from '@controller/lib/outreach/flags'
import type { OutreachCall, OutreachContact, OutreachEvent, OutreachMessage } from '@controller/lib/outreach/types'
import CallPanelClient from './CallPanelClient'
import { FlagBadges } from './FlagBadges'
import { StatusChip } from './OutreachContactsClient'
import type { Tone } from '@/components/admin/kit/tones'
import { API, BASE, inr, LANGUAGE_LABEL, maskPhone } from './shared'
import { useOutreachText, type OutreachText } from './outreach-text'
import Ltr from '@/components/ui/Ltr'

type Detail = { contact: OutreachContact; calls: OutreachCall[]; messages: OutreachMessage[]; events: OutreachEvent[]; questions?: OutreachEvent[]; agent?: { run: AgentRunRow | null; tasks: AgentTaskRow[] } }
type Action = 'requeue' | 'restore' | 'call_now' | 'not_interested' | 'suppress' | 'handoff' | 'resume' | 'answered' | 'delete'
// Statuses the dialler would call; Call now rings one of these right away.
const CALLABLE: readonly string[] = ['queued', 'no_answer', 'callback']
// Suppressed and opted-out contacts come back only through Restore (it also lifts the number's suppression).
const RESTORABLE: readonly string[] = ['suppressed', 'opted_out']

const RUN_TONE: Record<AgentRunRow['status'], Tone> = { active: 'green', handed_off: 'amber', completed: 'muted', stopped: 'red' }
const RUN_LABEL = { active: 'outreach.runStatus.active', handed_off: 'outreach.runStatus.handedOff', completed: 'outreach.runStatus.completed', stopped: 'outreach.runStatus.stopped' } as const satisfies Record<AgentRunRow['status'], string>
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

type Translate = (key: string, values?: Record<string, string>) => string

const claimState = (c: OutreachContact, tx: Translate, text: OutreachText, expiresAt?: string) =>
  c.claimed_owner_id ? tx('outreach.contact.claimed') : c.claim_token_hash ? (expiresAt ? tx('outreach.contact.claimSentExpires', { date: text.when(expiresAt) }) : tx('outreach.contact.claimSent')) : tx('outreach.contact.noClaimLink')

export default function ContactDetailClient({ contactId }: { contactId: string }) {
  const tx = useTranslations('controller.console')
  const text = useOutreachText()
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
    if (!ok) return setError(data.error || tx('outreach.contact.loadFailed'))
    setD(data)
  }, [contactId, tx])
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
    if (!ok) return toast.error(data.error || tx('outreach.contact.updateFailed'))
    setD(data)
    if (action === 'handoff' || action === 'resume') {
      setReason('')
      if (!data.agent) load()
    }
    toast.success(action === 'handoff' ? tx('outreach.contact.handedOff') : action === 'resume' ? tx('outreach.contact.resumed') : action === 'restore' ? tx('outreach.contact.restoredQueued') : action === 'call_now' ? tx('outreach.contact.callingNow') : action === 'answered' ? tx('outreach.contact.markedAnswered') : tx('outreach.contact.updated'))
  }

  async function erase() {
    setBusy('delete')
    const { ok, data } = await api<{ siteDeleted: boolean }>(`${API}/contacts/${contactId}`, { method: 'DELETE' })
    setBusy(null)
    if (!ok) return toast.error(data.error || tx('outreach.contact.deleteFailed'))
    toast.success(data.siteDeleted ? tx('outreach.contact.deletedWithSite') : tx('outreach.contact.deleted'))
    router.push(`${BASE}?tab=contacts`)
  }

  if (error) return <p className="mt-4 break-words text-sm text-red-600 dark:text-red-400">{error}</p>
  if (!d) return <div className="mt-4 h-48 rounded-xl border border-border-default bg-surface-elevated animate-pulse" />
  const { contact: c, calls, messages, events } = d
  const links = linksFromEvents(events)
  const consent = c.consent_whatsapp_at ? tx('outreach.contact.consentGiven', { date: text.when(c.consent_whatsapp_at) }) : tx('outreach.contact.consentNotGiven')
  const restorable = RESTORABLE.includes(c.status)
  const callable = CALLABLE.includes(c.status) && !c.opted_out_at && c.dnd_status !== 'dnd'

  return (
    <div className="mt-3 space-y-5 max-md:space-y-4">
      <div className={headerRow}>
        <div className="min-w-0">
          <h1 className="text-2xl font-bold text-foreground break-words">{c.business_name}</h1>
          <p className="text-sm text-foreground-muted mt-0.5">
            {maskPhone(c.phone)} · {c.city || tx('outreach.contact.noCity')} · {(c.language && LANGUAGE_LABEL[c.language]) || tx('outreach.contact.noLanguage')}
          </p>
        </div>
        {/* Where the contact stands goes below the actions. */}
        <div className={headerSide}>
        <div className="flex flex-wrap items-center justify-end gap-2">
          {canWrite && restorable && (
            <button type="button" className={`${btnGhost} ${phoneIcon}`} aria-label={tx('outreach.contact.restore')} disabled={!!busy} onClick={() => setConfirmRestore(true)}>
              <Undo2 className="h-4 w-4 md:hidden" aria-hidden />
              {tx('outreach.contact.restore')}
            </button>
          )}
          {canWrite && callable && (
            <button type="button" className={`${btnPrimary} inline-flex items-center gap-1.5 ${phoneIcon}`} disabled={!!busy || live} onClick={() => act('call_now')}>
              <PhoneCall className="h-4 w-4" aria-hidden />
              {busy === 'call_now' ? tx('outreach.contact.calling') : live ? tx('outreach.contact.onCall') : tx('outreach.contact.callNow')}
            </button>
          )}
          {canWrite && !restorable && (
            <>
              <button type="button" className={`${btnGhost} ${phoneIcon}`} aria-label={tx('outreach.contact.requeue')} disabled={!!busy} onClick={() => act('requeue')}>
                <RotateCcw className="h-4 w-4 md:hidden" aria-hidden />
                {tx('outreach.contact.requeue')}
              </button>
              <button type="button" className={`${btnGhost} ${phoneIcon}`} aria-label={tx('outreach.contact.notInterested')} disabled={!!busy} onClick={() => act('not_interested')}>
                <ThumbsDown className="h-4 w-4 md:hidden" aria-hidden />
                {tx('outreach.contact.notInterested')}
              </button>
              <button type="button" className={`${btnGhost} ${phoneIcon}`} aria-label={tx('outreach.contact.suppress')} disabled={!!busy} onClick={() => act('suppress')}>
                <Ban className="h-4 w-4 md:hidden" aria-hidden />
                {tx('outreach.contact.suppress')}
              </button>
            </>
          )}
          {canWrite && (
            <button type="button" className={`${btnGhost} !text-red-600 dark:!text-red-400 ${phoneIcon}`} disabled={!!busy || live} onClick={() => setConfirmDelete(true)}>
              <Trash2 className="h-4 w-4" aria-hidden />
              {busy === 'delete' ? tx('outreach.contact.deleting') : tx('outreach.contact.deleteData')}
            </button>
          )}
          <ConfirmDialog
            open={confirmDelete}
            variant="danger"
            title={tx('outreach.contact.deleteTitle')}
            message={c.showcase_site_id
              ? tx('outreach.contact.deleteMessageWithSite', { name: String(c.business_name), phone: maskPhone(c.phone) })
              : tx('outreach.contact.deleteMessage', { name: String(c.business_name), phone: maskPhone(c.phone) })}
            confirmLabel={tx('outreach.contact.deleteData')}
            onClose={yes => {
              setConfirmDelete(false)
              if (yes) erase()
            }}
          />
          <ConfirmDialog
            open={confirmRestore}
            title={tx('outreach.contact.restoreTitle')}
            message={tx('outreach.contact.restoreMessage', { phone: maskPhone(c.phone) })}
            confirmLabel={tx('outreach.contact.restore')}
            onClose={yes => {
              setConfirmRestore(false)
              if (yes) act('restore')
            }}
          />
        </div>
        <div className={headerStates}>
          <StatusChip status={c.status} />
        </div>
        </div>
      </div>

      {!!d.questions?.length && (
        <Card
          title={tx('outreach.contact.openQuestions')}
          action={canWrite && (
            <button type="button" className={btnPrimary} disabled={!!busy} onClick={() => act('answered')}>
              {tx('outreach.contact.markAnswered')}
            </button>
          )}
        >
          <ul className="space-y-2">
            {d.questions.map(q => (
              <li key={q.id}>
                <p className="break-words text-sm text-foreground">{typeof q.data?.question === 'string' ? q.data.question : '-'}</p>
                <p className="text-xs text-foreground-muted">{text.when(q.created_at)}</p>
              </li>
            ))}
          </ul>
        </Card>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 max-md:gap-4">
        <Card title={tx('outreach.contact.card')}>
          <Fields>
            <Field label={tx('outreach.contact.owner')} value={c.owner_name || '-'} />
            <Field label={tx('outreach.contact.category')} value={c.category || '-'} />
            <Field label={tx('outreach.contact.attempts')} value={`${c.attempts}`} />
            <Field label={tx('outreach.contact.nextAttempt')} value={text.when(c.next_attempt_at)} />
            <Field label={tx('outreach.contact.dnd')} value={text.dndState(c.dnd_status)} />
            <Field label={tx('outreach.contact.optedOut')} value={c.opted_out_at ? text.when(c.opted_out_at) : tx('outreach.contact.no')} />
            <Field label={tx('outreach.contact.flags')} span={3} value={flagList(c.flags).length ? <FlagBadges flags={c.flags} /> : '-'} />
          </Fields>
        </Card>
        <div id="site">
          <Card title={tx('outreach.contact.siteAndClaim')}>
            <Fields cols={1}>
              <Field label={tx('outreach.contact.site')} value={c.showcase_site_id ? <span className="font-mono text-xs">{c.showcase_site_id}</span> : tx('outreach.contact.notBuilt')} />
              <Field label={tx('outreach.contact.previewLink')} value={links.preview ? <a className="text-accent-500 hover:underline break-all" href={links.preview} target="_blank" rel="noreferrer">{links.preview}</a> : '-'} />
              <Field label={tx('outreach.contact.liveLink')} value={links.live ? <a className="text-accent-500 hover:underline break-all" href={links.live} target="_blank" rel="noreferrer">{links.live}</a> : '-'} />
              <Field label={tx('outreach.contact.claim')} value={claimState(c, tx, text, links.claimExpiresAt)} />
            </Fields>
          </Card>
        </div>
        <Card title={tx('outreach.contact.whatsappConsent')} hint={tx('outreach.contact.consentHint')}>
          <p className="text-sm text-foreground">{consent}</p>
          {c.consent_evidence && <pre dir="ltr" className="mt-2 text-xs whitespace-pre-wrap break-words rounded-lg bg-surface-secondary p-2">{JSON.stringify(c.consent_evidence, null, 2)}</pre>}
        </Card>
        <Card title={tx('outreach.contact.whatsappMessages')} flush>
          {!messages.length ? (
            <p className="px-4 pb-4 sm:px-5 sm:pb-5 text-sm text-foreground-muted">{tx('outreach.contact.noMessages')}</p>
          ) : (
            <ul className="divide-y divide-border-default/60">
              {messages.map(m => (
                <li key={m.id} className="px-4 sm:px-5 py-2.5 text-sm">
                  <div className="flex items-center gap-2 text-xs text-foreground-muted">
                    <Badge tone={m.direction === 'in' ? 'blue' : 'muted'}>{m.direction === 'in' ? tx('outreach.message.in') : tx('outreach.message.out')}</Badge>
                    <span>{text.when(m.created_at)}</span>
                    {m.status && <span>{text.messageState(m.status)}</span>}
                    {m.template_slug && <span className="truncate" title={m.template_slug}><Ltr>{m.template_slug}</Ltr></span>}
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
        <h2 className="text-sm font-semibold uppercase tracking-wide text-foreground">{tx('outreach.calls.title')}</h2>
        {!calls.length && <p className="text-sm text-foreground-muted">{tx('outreach.calls.none')}</p>}
        {calls.map(call => (
          <div key={call.id} className="rounded-xl border border-border-default bg-surface-elevated p-4 sm:p-5 space-y-2">
            <div className="flex flex-wrap items-center gap-2 text-sm">
              <Badge tone={call.status === 'completed' ? 'green' : call.status === 'failed' ? 'red' : 'muted'}>{text.callStatus(call.status)}</Badge>
              <span className="text-foreground-muted">{text.when(call.started_at ?? call.created_at)}</span>
              {call.outcome && <span className="text-foreground-muted">{text.callOutcome(call.outcome)}</span>}
              <FlagBadges flags={call.flags} />
            </div>
            <CallPanelClient callId={call.id} />
          </div>
        ))}
      </div>

      <Card title={tx('outreach.contact.timeline')} flush>
        {!events.length ? (
          <p className="px-4 pb-4 sm:px-5 sm:pb-5 text-sm text-foreground-muted">{tx('outreach.contact.noEvents')}</p>
        ) : (
          <ol className="divide-y divide-border-default/60">
            {events.map(e => (
              <li key={e.id} className="px-4 sm:px-5 py-2 text-sm flex flex-wrap items-baseline gap-x-3 gap-y-0.5">
                <span className="font-medium text-foreground">{e.kind.replace(/[._]/g, ' ')}</span>
                <span className="text-xs text-foreground-muted">{text.when(e.created_at)}</span>
                {e.actor && <span className="min-w-0 break-all text-xs text-foreground-muted">{e.actor}</span>}
                {e.kind === 'team_question' && typeof e.data?.question === 'string' && <p className="w-full break-words text-foreground">{e.data.question}</p>}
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
  const tx = useTranslations('controller.console')
  const text = useOutreachText()
  const { run, tasks } = agent
  const handedOff = !!c.handoff_at || run?.status === 'handed_off'
  return (
    <Card
      title={tx('outreach.agentCard.title')}
      hint={tx('outreach.agentCard.hint')}
      // i18n-keys: controller.console.outreach.runStatus.*
      action={run && <Badge tone={RUN_TONE[run.status]}>{RUN_LABEL[run.status] && tx(RUN_LABEL[run.status])}</Badge>}
    >
      <div className="space-y-4">
        {!run ? (
          <p className="text-sm text-foreground-muted">{tx('outreach.agentCard.notStarted')}</p>
        ) : (
          <Fields cols={3}>
            <Field label={tx('outreach.agentCard.skill')} value={<span className="font-mono text-xs break-all">{run.skill_ref}</span>} />
            <Field label={tx('outreach.runFields.turns')} value={`${run.turns}`} />
            <Field label={tx('outreach.runFields.spend')} value={<span className="tabular-nums">{inr(run.spend_paise)}</span>} />
            <Field label={tx('outreach.runFields.lastChannel')} value={run.last_channel ? text.channel(run.last_channel) : '-'} />
            <Field label={tx('outreach.runFields.lastTurn')} value={text.when(run.last_turn_at)} />
            <Field label={tx('outreach.runFields.started')} value={text.when(run.started_at)} />
          </Fields>
        )}

        {handedOff && (
          <p className="break-words rounded-lg bg-surface-secondary p-3 text-sm">
            {c.handoff_at ? tx('outreach.agentCard.handedOffOn', { date: text.when(c.handoff_at) }) : tx('outreach.agentCard.handedOff')}{' '}
            {c.handoff_reason ? tx('outreach.agentCard.reasonGiven', { reason: c.handoff_reason }) : tx('outreach.agentCard.noReason')}{' '}
            {tx('outreach.agentCard.quiet')}
          </p>
        )}

        <div>
          <h3 className="text-xs font-semibold uppercase tracking-wide text-foreground-muted mb-1">{tx('outreach.agentCard.tasks')}</h3>
          {!tasks.length ? (
            <p className="text-sm text-foreground-muted">{tx('outreach.agentCard.noTasks')}</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="text-start text-xs text-foreground-muted border-b border-border-default [&>th]:font-medium">
                    <th className="py-1.5 pe-3">{tx('outreach.agentCard.kind')}</th>
                    <th className="py-1.5 pe-3">{tx('outreach.agentCard.due')}</th>
                    <th className="py-1.5 pe-3">{tx('outreach.agentCard.status')}</th>
                    <th className="py-1.5 pe-3">{tx('outreach.agentCard.reason')}</th>
                    <th className="py-1.5 pe-3">{tx('outreach.agentCard.instruction')}</th>
                    <th className="py-1.5 text-end">{tx('outreach.agentCard.attempts')}</th>
                  </tr>
                </thead>
                <tbody>
                  {tasks.map(t => (
                    <tr key={t.id} className="border-t border-border-default/60 align-top">
                      <td className="py-1.5 pe-3 whitespace-nowrap">{t.kind === 'call' ? tx('outreach.agentCard.taskCall') : tx('outreach.agentCard.taskWhatsapp')}</td>
                      <td className="py-1.5 pe-3 whitespace-nowrap">{text.when(t.due_at)}</td>
                      <td className="py-1.5 pe-3"><Badge tone={TASK_TONE[t.status]}>{text.taskState(t.status)}</Badge></td>
                      <td className="py-1.5 pe-3">{t.reason || '-'}</td>
                      <td className="py-1.5 pe-3 max-w-xs" title={t.instruction ?? undefined}>{truncate(t.instruction)}</td>
                      <td className="py-1.5 text-end tabular-nums">{t.attempts}</td>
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
                {tx('outreach.agentCard.resume')}
              </button>
            ) : (
              <>
                <input aria-label={tx('outreach.agentCard.handoffReason')} className={`${fieldInputCls} sm:max-w-sm`} placeholder={tx('outreach.agentCard.reasonOptional')} value={reason} maxLength={200} onChange={e => setReason(e.target.value)} />
                <button type="button" className={btnGhost} disabled={!!busy} onClick={() => act('handoff', reason.trim() || undefined)}>
                  {tx('outreach.agentCard.handoff')}
                </button>
              </>
            )}
          </div>
        )}
      </div>
    </Card>
  )
}
