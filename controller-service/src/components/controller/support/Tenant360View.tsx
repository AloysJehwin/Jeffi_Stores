import Link from 'next/link'
import type { ReactNode } from 'react'
import { AlertTriangle, CheckCircle2, Circle, Clock, Loader2, MinusCircle, XCircle } from 'lucide-react'
import { Badge, Section } from '@/components/admin/kit/core'
import { Field, Fields } from '@/components/admin/kit/layout'
import { humanize } from '@/components/admin/kit/status'
import type { Tone } from '@/components/admin/kit/tones'
import { CHANNEL_LABEL, STATUS_LABEL, type Tenant360, type Tenant360Step } from '@controller/lib/owner-support/types'
import { ExtendTrial, ResendEmail, RetryProvisioning } from './Tenant360Actions'

const GOOD = ['active', 'live', 'success', 'approved', 'sent', 'delivered', 'running', 'ready', 'paid', 'completed']
const BAD = ['failed', 'rejected', 'suspended', 'error', 'cancelled', 'expired', 'halted', 'terminated']
const WARN = ['pending', 'provisioning', 'trial', 'trialing', 'queued', 'warning', 'backoff', 'past_due', 'review', 'submitted', 'sending']

export const tone = (s: string | null | undefined): Tone => {
  const k = (s ?? '').toLowerCase()
  return GOOD.includes(k) ? 'green' : BAD.includes(k) ? 'red' : WARN.includes(k) ? 'amber' : 'muted'
}

const convoTone = (s: string): Tone => (s === 'open' ? 'amber' : s === 'resolved' ? 'green' : 'muted')

const rupees = (n: number) => `₹${n.toLocaleString('en-IN', { maximumFractionDigits: 2 })}`
const paise = (p: number) => rupees(p / 100)

const dateFmt = new Intl.DateTimeFormat('en-IN', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Asia/Kolkata' })
const dateTimeFmt = new Intl.DateTimeFormat('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', timeZone: 'Asia/Kolkata' })
const day = (iso: string | null | undefined) => (iso ? dateFmt.format(new Date(iso)) : null)
const dayTime = (iso: string | null | undefined) => (iso ? dateTimeFmt.format(new Date(iso)) : null)

function ago(iso: string | null | undefined): string {
  if (!iso) return ''
  const s = Math.max(0, (Date.now() - new Date(iso).getTime()) / 1000)
  if (s < 60) return 'just now'
  if (s < 3600) return `${Math.floor(s / 60)}m ago`
  if (s < 86400) return `${Math.floor(s / 3600)}h ago`
  if (s < 86400 * 30) return `${Math.floor(s / 86400)}d ago`
  return day(iso) ?? ''
}

function duration(ms: number | null): string | null {
  if (ms == null) return null
  if (ms < 1000) return `${ms} ms`
  const s = ms / 1000
  return s < 60 ? `${s.toFixed(1)} s` : `${Math.floor(s / 60)}m ${Math.round(s % 60)}s`
}

const ICON = 'h-4 w-4 shrink-0'
function StepIcon({ status }: { status: string }) {
  switch (status) {
    case 'success':
      return <CheckCircle2 aria-hidden className={`${ICON} text-green-600 dark:text-green-400`} />
    case 'failed':
      return <XCircle aria-hidden className={`${ICON} text-red-600 dark:text-red-400`} />
    case 'running':
      return <Loader2 aria-hidden className={`${ICON} animate-spin text-accent-500`} />
    case 'warning':
      return <AlertTriangle aria-hidden className={`${ICON} text-amber-600 dark:text-amber-400`} />
    case 'backoff':
      return <Clock aria-hidden className={`${ICON} text-amber-600 dark:text-amber-400`} />
    case 'skipped':
      return <MinusCircle aria-hidden className={`${ICON} text-foreground-muted`} />
    default:
      return <Circle aria-hidden className={`${ICON} text-foreground-muted`} />
  }
}

function Muted({ children }: { children: ReactNode }) {
  return <p className="py-2 text-sm text-foreground-muted">{children}</p>
}

const th = 'px-2 py-2 text-left text-xs font-medium text-foreground-muted whitespace-nowrap'
const td = 'px-2 py-2 align-top text-sm text-foreground'
const tableWrap = 'overflow-x-auto'
const rowCls = 'border-b border-border-default last:border-0'

function Steps({ steps }: { steps: Tenant360Step[] }) {
  if (!steps.length) return <Muted>No steps recorded yet.</Muted>
  return (
    <ol className="space-y-0">
      {steps.map((s, i) => (
        <li key={s.id} className="relative flex gap-3 pb-3 last:pb-0" data-status={s.status}>
          {i < steps.length - 1 && <span aria-hidden className="absolute left-2 top-5 bottom-0 w-px bg-border-default" />}
          <span className="relative z-10 mt-0.5 bg-surface-elevated">
            <StepIcon status={s.status} />
          </span>
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-baseline gap-x-2">
              <span className="text-sm font-medium text-foreground">{s.label}</span>
              <span className="text-xs text-foreground-muted">{humanize(s.status)}</span>
              {duration(s.durationMs) && <span className="text-xs text-foreground-muted">{duration(s.durationMs)}</span>}
              {s.attempts > 1 && <span className="text-xs text-foreground-muted">{s.attempts} attempts</span>}
            </div>
            {s.detail && <p className="mt-0.5 break-words text-xs text-foreground-muted">{s.detail}</p>}
          </div>
        </li>
      ))}
    </ol>
  )
}

export default function Tenant360View({ data, compact = false }: { data: Tenant360; compact?: boolean }) {
  const { tenant, owners, health, provisioning: prov, billing, wallet, kyc, numbers, conversations, recentMessages, emails } = data
  const sub = billing.subscription
  const job = prov.job
  const walletLow = wallet != null && wallet.balance < wallet.minBalance

  return (
    <div className={`grid grid-cols-1 gap-5 ${compact ? '' : 'xl:grid-cols-2'}`}>
      <Section title="Health" action={<Badge tone={tone(health.status)}>{humanize(health.status)}</Badge>}>
        <Fields>
          <Field label="Status" value={humanize(tenant.status)} />
          <Field
            label="Servers running"
            value={health.serversRunning == null ? "Unknown: the fleet couldn't be read" : String(health.serversRunning)}
          />
          <Field label="Pods ready" value={health.podsReady == null || health.podsTotal == null ? null : `${health.podsReady} of ${health.podsTotal}`} />
          <Field label="Region" value={tenant.region} />
          {health.note && <Field label="Note" value={health.note} span={2} />}
        </Fields>
      </Section>

      <Section title="Provisioning" action={prov.runStatus ? <Badge tone={tone(prov.runStatus)}>{humanize(prov.runStatus)}</Badge> : undefined}>
        <div className="space-y-4">
          {job ? (
            <Fields>
              <Field label="Job" value={humanize(job.status)} />
              <Field label="Current step" value={job.step} mono />
              <Field label="Attempts" value={String(job.attempts)} />
              <Field label="Next retry" value={dayTime(job.nextAttemptAt)} />
              {job.lastError && <Field label="Last error" value={<span className="text-red-600 dark:text-red-400">{job.lastError}</span>} span={2} />}
            </Fields>
          ) : (
            <Muted>No provisioning job on record.</Muted>
          )}
          {prov.progress && (
            <div>
              <div className="mb-1 flex justify-between text-xs text-foreground-muted">
                <span>Progress</span>
                <span className="tabular-nums">
                  {prov.progress.done} of {prov.progress.total} steps
                </span>
              </div>
              <div
                role="progressbar"
                aria-valuemin={0}
                aria-valuemax={prov.progress.total}
                aria-valuenow={prov.progress.done}
                className="h-1.5 overflow-hidden rounded-full bg-surface-secondary"
              >
                <div className="h-full rounded-full bg-accent-500" style={{ width: `${prov.progress.total ? (prov.progress.done / prov.progress.total) * 100 : 0}%` }} />
              </div>
            </div>
          )}
          <Steps steps={prov.steps} />
          {prov.canRetry && <RetryProvisioning tenantId={tenant.id} steps={prov.steps} />}
        </div>
      </Section>

      <Section title="Plan and billing" action={tenant.plan ? <Badge tone="blue">{tenant.plan}</Badge> : undefined}>
        <div className="space-y-4">
          {sub ? (
            <Fields>
              <Field label="Subscription" value={<Badge tone={tone(sub.status)}>{humanize(sub.status)}</Badge>} />
              <Field label="Interval" value={humanize(sub.interval)} />
              <Field label="Amount" value={paise(sub.amountPaise)} />
              <Field label="Renews or ends" value={day(sub.currentEnd)} />
              <Field label="Payment method" value={sub.paymentMethod} />
              <Field label="Monthly total" value={paise(billing.monthlyPaise)} />
            </Fields>
          ) : (
            <Fields>
              <Field label="Subscription" value="None" />
              <Field label="Monthly total" value={paise(billing.monthlyPaise)} />
            </Fields>
          )}
          {billing.lines.length > 0 ? (
            <div className={tableWrap}>
              <table className="w-full">
                <thead>
                  <tr className="border-b border-border-default">
                    <th className={th}>Item</th>
                    <th className={th}>Status</th>
                    <th className={`${th} text-right`}>Amount</th>
                    <th className={th}>Trial ends</th>
                  </tr>
                </thead>
                <tbody>
                  {billing.lines.map(l => (
                    <tr key={l.id} className={rowCls}>
                      <td className={td}>{l.label}</td>
                      <td className={td}>
                        <Badge tone={tone(l.status)}>{humanize(l.status)}</Badge>
                      </td>
                      <td className={`${td} text-right tabular-nums`}>{paise(l.amountPaise)}</td>
                      <td className={td}>{day(l.trialEndsAt) ?? '-'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <Muted>No billing lines.</Muted>
          )}
          <div>
            <h3 className="mb-2 text-xs font-medium uppercase tracking-wide text-foreground-muted">Trials</h3>
            {billing.trials.length === 0 ? (
              <Muted>No trials running.</Muted>
            ) : (
              <ul className="space-y-3">
                {billing.trials.map(t => (
                  <li key={t.id} className="space-y-2 rounded-lg border border-border-default p-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="min-w-0">
                        <p className="text-sm font-medium text-foreground">{t.label}</p>
                        <p className="text-xs text-foreground-muted">Ends {day(t.trialEndsAt) ?? 'on an unknown date'}</p>
                      </div>
                    </div>
                    <ExtendTrial tenantId={tenant.id} line={t} />
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      </Section>

      <Section title="Wallet">
        {wallet ? (
          <div className="space-y-4">
            <Fields>
              <Field
                label="Balance"
                value={<span className={`font-semibold tabular-nums ${walletLow ? 'text-red-600 dark:text-red-400' : ''}`}>{rupees(wallet.balance)}</span>}
                hint={walletLow ? `Below the ${rupees(wallet.minBalance)} minimum` : undefined}
              />
              <Field label="Minimum balance" value={rupees(wallet.minBalance)} />
            </Fields>
            {wallet.recent.length === 0 ? (
              <Muted>No wallet activity yet.</Muted>
            ) : (
              <div className={tableWrap}>
                <table className="w-full">
                  <thead>
                    <tr className="border-b border-border-default">
                      <th className={th}>Type</th>
                      <th className={th}>Category</th>
                      <th className={`${th} text-right`}>Amount</th>
                      <th className={th}>Note</th>
                      <th className={th}>Date</th>
                    </tr>
                  </thead>
                  <tbody>
                    {wallet.recent.map((r, i) => (
                      <tr key={`${r.at}-${i}`} className={rowCls}>
                        <td className={td}>{humanize(r.type)}</td>
                        <td className={td}>{humanize(r.category)}</td>
                        <td className={`${td} text-right tabular-nums`}>{rupees(r.amount)}</td>
                        <td className={`${td} min-w-0 break-words`}>{r.note ?? '-'}</td>
                        <td className={`${td} whitespace-nowrap`}>{dayTime(r.at)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        ) : (
          <Muted>This store has no wallet.</Muted>
        )}
      </Section>

      <Section title="KYC" action={kyc.status ? <Badge tone={tone(kyc.status)}>{humanize(kyc.status)}</Badge> : undefined}>
        <div className="space-y-4">
          <Fields>
            <Field label="Business name" value={kyc.businessName} />
            <Field label="Reviewed" value={day(kyc.reviewedAt)} />
            <Field label="Reviewer note" value={kyc.reviewerNote} span={2} />
          </Fields>
          <div>
            <h3 className="mb-2 text-xs font-medium uppercase tracking-wide text-foreground-muted">Service approvals</h3>
            {kyc.approvals.length === 0 ? (
              <Muted>No service approvals.</Muted>
            ) : (
              <ul className="flex flex-wrap gap-2">
                {kyc.approvals.map(a => (
                  <li key={a.service} className="flex items-center gap-1.5 text-sm text-foreground">
                    {humanize(a.service)} <Badge tone={tone(a.status)}>{humanize(a.status)}</Badge>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      </Section>

      <Section title="Numbers">
        {numbers.length === 0 ? (
          <Muted>No messaging numbers assigned.</Muted>
        ) : (
          <div className={tableWrap}>
            <table className="w-full">
              <thead>
                <tr className="border-b border-border-default">
                  <th className={th}>Channel</th>
                  <th className={th}>Audience</th>
                  <th className={th}>Sender</th>
                  <th className={th}>Status</th>
                </tr>
              </thead>
              <tbody>
                {numbers.map((n, i) => (
                  <tr key={`${n.channel}-${n.sender}-${i}`} className={rowCls}>
                    <td className={td}>{humanize(n.channel)}</td>
                    <td className={td}>{humanize(n.audience)}</td>
                    <td className={`${td} font-mono text-xs`}>{n.sender}</td>
                    <td className={td}>
                      <Badge tone={tone(n.status)}>{humanize(n.status)}</Badge>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Section>

      <Section title="Owners">
        {owners.length === 0 ? (
          <Muted>No owners on record.</Muted>
        ) : (
          <ul className="divide-y divide-border-default">
            {owners.map(o => (
              <li key={o.id} className="py-2 first:pt-0 last:pb-0">
                <p className="text-sm font-medium text-foreground">{o.name ?? o.email}</p>
                <p className="break-all text-xs text-foreground-muted">
                  {o.name ? `${o.email} · ` : ''}
                  {o.phone ?? 'No phone'}
                </p>
              </li>
            ))}
          </ul>
        )}
      </Section>

      <Section title="Conversations">
        {conversations.length === 0 ? (
          <Muted>No support conversations with this store.</Muted>
        ) : (
          <ul className="divide-y divide-border-default">
            {conversations.map(c => (
              <li key={c.id}>
                <Link href={`/support?c=${c.id}`} className="flex flex-col gap-0.5 rounded-lg py-2 hover:bg-surface-secondary">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span title={c.ownerName ?? c.contactName ?? c.ownerEmail ?? undefined} className="min-w-0 truncate text-sm font-medium text-foreground">{c.ownerName ?? c.contactName ?? c.ownerEmail ?? 'Unknown contact'}</span>
                    <span className="text-xs text-foreground-muted">{ago(c.lastMessageAt ?? c.createdAt)}</span>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge>{CHANNEL_LABEL[c.channel]}</Badge>
                    <Badge tone={convoTone(c.status)}>{STATUS_LABEL[c.status] ?? c.status}</Badge>
                  </div>
                  {c.lastMessage && <p title={c.lastMessage.text} className="line-clamp-2 break-words text-xs text-foreground-muted">{c.lastMessage.text}</p>}
                </Link>
              </li>
            ))}
          </ul>
        )}
      </Section>

      <Section title="Recent messages">
        {recentMessages == null ? (
          <Muted>Couldn&apos;t reach the store&apos;s database.</Muted>
        ) : recentMessages.length === 0 ? (
          <Muted>The store hasn&apos;t sent any messages yet.</Muted>
        ) : (
          <div className={tableWrap}>
            <table className="w-full">
              <thead>
                <tr className="border-b border-border-default">
                  <th className={th}>Channel</th>
                  <th className={th}>Direction</th>
                  <th className={th}>To</th>
                  <th className={th}>Kind</th>
                  <th className={th}>Status</th>
                  <th className={th}>When</th>
                </tr>
              </thead>
              <tbody>
                {recentMessages.map((m, i) => (
                  <tr key={`${m.at}-${i}`} className={rowCls}>
                    <td className={td}>{humanize(m.channel)}</td>
                    <td className={td}>{humanize(m.direction)}</td>
                    <td className={`${td} break-all`}>{m.to ?? '-'}</td>
                    <td className={td}>{m.kind ? humanize(m.kind) : '-'}</td>
                    <td className={td}>{m.status ? <Badge tone={tone(m.status)}>{humanize(m.status)}</Badge> : '-'}</td>
                    <td className={`${td} whitespace-nowrap`}>{dayTime(m.at)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Section>

      <Section title="Emails">
        {emails.length === 0 ? (
          <Muted>No emails can be resent for this store.</Muted>
        ) : (
          <ul className="divide-y divide-border-default">
            {emails.map(e => (
              <li key={e.kind} className="py-3 first:pt-0 last:pb-0">
                <ResendEmail tenantId={tenant.id} email={e.kind} available={e.available} reason={e.reason} />
              </li>
            ))}
          </ul>
        )}
      </Section>
    </div>
  )
}
