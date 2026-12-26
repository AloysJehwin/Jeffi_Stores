import Link from 'next/link'
import type { ReactNode } from 'react'
import { useLocale, useTranslations } from 'next-intl'
import { createFormatters } from '@jeffi/i18n'
import { AlertTriangle, CheckCircle2, Circle, Clock, Loader2, MinusCircle, XCircle } from 'lucide-react'
import { Badge, Section } from '@/components/admin/kit/core'
import { Field, Fields } from '@/components/admin/kit/layout'
import { WidgetArea } from '@/components/admin/widgets/WidgetArea'
import type { Tone } from '@/components/admin/kit/tones'
import type { Tenant360, Tenant360Step } from '@controller/lib/owner-support/types'
import { ExtendTrial, ResendEmail, RetryProvisioning } from './Tenant360Actions'
import { channelText, serverText, statusText, valueText, type Translate } from './text'
import Ltr from '@/components/ui/Ltr'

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

const DAY: Intl.DateTimeFormatOptions = { day: 'numeric', month: 'short', year: 'numeric' }
const DAY_TIME: Intl.DateTimeFormatOptions = { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }

function useDates() {
  const f = createFormatters(useLocale())
  return {
    day: (iso: string | null | undefined) => (iso ? f.date(iso, DAY) : null),
    dayTime: (iso: string | null | undefined) => (iso ? f.date(iso, DAY_TIME) : null),
  }
}

/** "just now", "5m ago"; null from a month on, where the date is shown instead. */
function ago(t: Translate, iso: string): string | null {
  const s = Math.max(0, (Date.now() - new Date(iso).getTime()) / 1000)
  if (s < 60) return t('support.ago.justNow')
  if (s < 3600) return t('support.ago.minutes', { count: Math.floor(s / 60) })
  if (s < 86400) return t('support.ago.hours', { count: Math.floor(s / 3600) })
  if (s < 86400 * 30) return t('support.ago.days', { count: Math.floor(s / 86400) })
  return null
}

function duration(t: Translate, ms: number | null): string | null {
  if (ms == null) return null
  if (ms < 1000) return t('support.duration.ms', { value: ms })
  const s = ms / 1000
  return s < 60 ? t('support.duration.seconds', { value: s.toFixed(1) }) : t('support.duration.minutes', { minutes: Math.floor(s / 60), seconds: Math.round(s % 60) })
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

const th = 'px-2 py-2 text-start text-xs font-medium text-foreground-muted whitespace-nowrap'
const td = 'px-2 py-2 align-top text-sm text-foreground'
const tableWrap = 'overflow-x-auto'
const rowCls = 'border-b border-border-default last:border-0'

function Steps({ steps }: { steps: Tenant360Step[] }) {
  const t = useTranslations('controller.console')
  if (!steps.length) return <Muted>{t('support.tenant360.noSteps')}</Muted>
  return (
    <ol className="space-y-0">
      {steps.map((s, i) => (
        <li key={s.id} className="relative flex gap-3 pb-3 last:pb-0" data-status={s.status}>
          {i < steps.length - 1 && <span aria-hidden className="absolute start-2 top-5 bottom-0 w-px bg-border-default" />}
          <span className="relative z-10 mt-0.5 bg-surface-elevated">
            <StepIcon status={s.status} />
          </span>
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-baseline gap-x-2">
              <span className="min-w-0 break-words text-sm font-medium text-foreground">{s.label}</span>
              <span className="text-xs text-foreground-muted">{valueText(t, s.status)}</span>
              {duration(t, s.durationMs) && <span className="text-xs text-foreground-muted">{duration(t, s.durationMs)}</span>}
              {s.attempts > 1 && <span className="text-xs text-foreground-muted">{t('support.tenant360.stepAttempts', { count: s.attempts })}</span>}
            </div>
            {s.detail && <p className="mt-0.5 break-words text-xs text-foreground-muted">{s.detail}</p>}
          </div>
        </li>
      ))}
    </ol>
  )
}

export default function Tenant360View({ data, compact = false }: { data: Tenant360; compact?: boolean }) {
  const t = useTranslations('controller.console')
  const { day, dayTime } = useDates()
  const { tenant, owners, health, provisioning: prov, billing, wallet, kyc, numbers, conversations, recentMessages, emails } = data
  const sub = billing.subscription
  const job = prov.job
  const walletLow = wallet != null && wallet.balance < wallet.minBalance

  return (
    <WidgetArea area={compact ? 'console.support.pane.tenant' : 'console.support.tenant'} kind="blocks" cols={compact ? 1 : 2} className={`grid grid-cols-1 gap-5 max-md:gap-4 ${compact ? '' : 'xl:grid-cols-2'}`}>
      <Section key="health" title={t('support.tenant360.sections.health')} action={<Badge tone={tone(health.status)}>{valueText(t, health.status)}</Badge>}>
        <Fields>
          <Field label={t('support.tenant360.status')} value={valueText(t, tenant.status)} />
          <Field
            label={t('support.tenant360.serversRunning')}
            value={health.serversRunning == null ? t('support.tenant360.serversUnknown') : String(health.serversRunning)}
          />
          <Field label={t('support.tenant360.podsReady')} value={health.podsReady == null || health.podsTotal == null ? null : t('support.tenant360.podsOf', { ready: health.podsReady, total: health.podsTotal })} />
          <Field label={t('support.tenant360.region')} value={tenant.region} />
          {health.note && <Field label={t('support.tenant360.note')} value={serverText(t, health.note)} span={2} />}
        </Fields>
      </Section>

      <Section key="provisioning" title={t('support.tenant360.sections.provisioning')} action={prov.runStatus ? <Badge tone={tone(prov.runStatus)}>{valueText(t, prov.runStatus)}</Badge> : undefined}>
        <div className="space-y-4">
          {job ? (
            <Fields>
              <Field label={t('support.tenant360.job')} value={valueText(t, job.status)} />
              <Field label={t('support.tenant360.currentStep')} value={job.step} mono />
              <Field label={t('support.tenant360.attempts')} value={String(job.attempts)} />
              <Field label={t('support.tenant360.nextRetry')} value={dayTime(job.nextAttemptAt)} />
              {job.lastError && <Field label={t('support.tenant360.lastError')} value={<span className="text-red-600 dark:text-red-400">{job.lastError}</span>} span={2} />}
            </Fields>
          ) : (
            <Muted>{t('support.tenant360.noJob')}</Muted>
          )}
          {prov.progress && (
            <div>
              <div className="mb-1 flex justify-between text-xs text-foreground-muted">
                <span>{t('support.tenant360.progress')}</span>
                <span className="tabular-nums">
                  {t('support.tenant360.stepsDone', { done: prov.progress.done, total: prov.progress.total })}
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

      <Section key="plan_billing" title={t('support.tenant360.sections.planBilling')} action={tenant.plan ? <Badge tone="blue">{tenant.plan}</Badge> : undefined}>
        <div className="space-y-4">
          {sub ? (
            <Fields>
              <Field label={t('support.tenant360.subscription')} value={<Badge tone={tone(sub.status)}>{valueText(t, sub.status)}</Badge>} />
              <Field label={t('support.tenant360.interval')} value={valueText(t, sub.interval)} />
              <Field label={t('support.tenant360.amount')} value={paise(sub.amountPaise)} />
              <Field label={t('support.tenant360.renewsOrEnds')} value={day(sub.currentEnd)} />
              <Field label={t('support.tenant360.paymentMethod')} value={sub.paymentMethod} />
              <Field label={t('support.tenant360.monthlyTotal')} value={paise(billing.monthlyPaise)} />
            </Fields>
          ) : (
            <Fields>
              <Field label={t('support.tenant360.subscription')} value={t('support.tenant360.none')} />
              <Field label={t('support.tenant360.monthlyTotal')} value={paise(billing.monthlyPaise)} />
            </Fields>
          )}
          {billing.lines.length > 0 ? (
            <div className={tableWrap}>
              <table className="w-full">
                <thead>
                  <tr className="border-b border-border-default">
                    <th className={th}>{t('support.tenant360.item')}</th>
                    <th className={th}>{t('support.tenant360.status')}</th>
                    <th className={`${th} text-end`}>{t('support.tenant360.amount')}</th>
                    <th className={th}>{t('support.tenant360.trialEnds')}</th>
                  </tr>
                </thead>
                <tbody>
                  {billing.lines.map(l => (
                    <tr key={l.id} className={rowCls}>
                      <td className={td}>{l.label}</td>
                      <td className={td}>
                        <Badge tone={tone(l.status)}>{valueText(t, l.status)}</Badge>
                      </td>
                      <td className={`${td} text-end tabular-nums`}>{paise(l.amountPaise)}</td>
                      <td className={td}>{day(l.trialEndsAt) ?? '-'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <Muted>{t('support.tenant360.noBillingLines')}</Muted>
          )}
          <div>
            <h3 className="mb-2 text-xs font-medium uppercase tracking-wide text-foreground-muted">{t('support.tenant360.trials')}</h3>
            {billing.trials.length === 0 ? (
              <Muted>{t('support.tenant360.noTrials')}</Muted>
            ) : (
              <ul className="space-y-3">
                {billing.trials.map(trial => (
                  <li key={trial.id} className="space-y-2 rounded-lg border border-border-default p-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="min-w-0">
                        <p className="break-words text-sm font-medium text-foreground">{trial.label}</p>
                        <p className="text-xs text-foreground-muted">{trial.trialEndsAt ? t('support.tenant360.endsOn', { date: day(trial.trialEndsAt)! }) : t('support.tenant360.endsUnknown')}</p>
                      </div>
                    </div>
                    <ExtendTrial tenantId={tenant.id} line={trial} />
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      </Section>

      <Section key="wallet" title={t('support.tenant360.sections.wallet')}>
        {wallet ? (
          <div className="space-y-4">
            <Fields>
              <Field
                label={t('support.tenant360.balance')}
                value={<span className={`font-semibold tabular-nums ${walletLow ? 'text-red-600 dark:text-red-400' : ''}`}>{rupees(wallet.balance)}</span>}
                hint={walletLow ? t('support.tenant360.belowMinimum', { amount: rupees(wallet.minBalance) }) : undefined}
              />
              <Field label={t('support.tenant360.minimumBalance')} value={rupees(wallet.minBalance)} />
            </Fields>
            {wallet.recent.length === 0 ? (
              <Muted>{t('support.tenant360.noWalletActivity')}</Muted>
            ) : (
              <div className={tableWrap}>
                <table className="w-full">
                  <thead>
                    <tr className="border-b border-border-default">
                      <th className={th}>{t('support.tenant360.type')}</th>
                      <th className={th}>{t('support.tenant360.category')}</th>
                      <th className={`${th} text-end`}>{t('support.tenant360.amount')}</th>
                      <th className={th}>{t('support.tenant360.note')}</th>
                      <th className={th}>{t('support.tenant360.date')}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {wallet.recent.map((r, i) => (
                      <tr key={`${r.at}-${i}`} className={rowCls}>
                        <td className={td}>{valueText(t, r.type)}</td>
                        <td className={td}>{valueText(t, r.category)}</td>
                        <td className={`${td} text-end tabular-nums`}>{rupees(r.amount)}</td>
                        <td dir="auto" className={`${td} min-w-0 break-words`}>{r.note ?? '-'}</td>
                        <td className={`${td} whitespace-nowrap`}>{dayTime(r.at)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        ) : (
          <Muted>{t('support.tenant360.noWallet')}</Muted>
        )}
      </Section>

      <Section key="kyc" title={t('support.tenant360.sections.kyc')} action={kyc.status ? <Badge tone={tone(kyc.status)}>{valueText(t, kyc.status)}</Badge> : undefined}>
        <div className="space-y-4">
          <Fields>
            <Field label={t('support.tenant360.businessName')} value={kyc.businessName} />
            <Field label={t('support.tenant360.reviewed')} value={day(kyc.reviewedAt)} />
            <Field label={t('support.tenant360.reviewerNote')} value={kyc.reviewerNote} span={2} />
          </Fields>
          <div>
            <h3 className="mb-2 text-xs font-medium uppercase tracking-wide text-foreground-muted">{t('support.tenant360.serviceApprovals')}</h3>
            {kyc.approvals.length === 0 ? (
              <Muted>{t('support.tenant360.noApprovals')}</Muted>
            ) : (
              <ul className="flex flex-wrap gap-2">
                {kyc.approvals.map(a => (
                  <li key={a.service} className="flex items-center gap-1.5 text-sm text-foreground">
                    {valueText(t, a.service)} <Badge tone={tone(a.status)}>{valueText(t, a.status)}</Badge>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      </Section>

      <Section key="numbers" title={t('support.tenant360.sections.numbers')}>
        {numbers.length === 0 ? (
          <Muted>{t('support.tenant360.noNumbers')}</Muted>
        ) : (
          <div className={tableWrap}>
            <table className="w-full">
              <thead>
                <tr className="border-b border-border-default">
                  <th className={th}>{t('support.tenant360.channel')}</th>
                  <th className={th}>{t('support.tenant360.audience')}</th>
                  <th className={th}>{t('support.tenant360.sender')}</th>
                  <th className={th}>{t('support.tenant360.status')}</th>
                </tr>
              </thead>
              <tbody>
                {numbers.map((n, i) => (
                  <tr key={`${n.channel}-${n.sender}-${i}`} className={rowCls}>
                    <td className={td}>{valueText(t, n.channel)}</td>
                    <td className={td}>{valueText(t, n.audience)}</td>
                    <td className={`${td} font-mono text-xs`}>{n.sender}</td>
                    <td className={td}>
                      <Badge tone={tone(n.status)}>{valueText(t, n.status)}</Badge>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Section>

      <Section key="owners" title={t('support.tenant360.sections.owners')}>
        {owners.length === 0 ? (
          <Muted>{t('support.tenant360.noOwners')}</Muted>
        ) : (
          <ul className="divide-y divide-border-default">
            {owners.map(o => (
              <li key={o.id} className="py-2 first:pt-0 last:pb-0">
                <p className="break-words text-sm font-medium text-foreground">{o.name ?? o.email}</p>
                <p className="break-all text-xs text-foreground-muted">
                  {o.name ? <><Ltr>{o.email}</Ltr> · </> : ''}
                  {o.phone ? <Ltr>{o.phone}</Ltr> : t('support.tenant360.noPhone')}
                </p>
              </li>
            ))}
          </ul>
        )}
      </Section>

      <Section key="conversations" title={t('support.tenant360.sections.conversations')}>
        {conversations.length === 0 ? (
          <Muted>{t('support.tenant360.noConversations')}</Muted>
        ) : (
          <ul className="divide-y divide-border-default">
            {conversations.map(c => (
              <li key={c.id}>
                <Link href={`/support?c=${c.id}`} className="flex max-md:items-center flex-col gap-0.5 rounded-lg py-2 max-md:min-h-control hover:bg-surface-secondary">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span title={c.ownerName ?? c.contactName ?? c.ownerEmail ?? undefined} className="min-w-0 truncate text-sm font-medium text-foreground">{c.ownerName ?? c.contactName ?? c.ownerEmail ?? t('support.unknownContact')}</span>
                    <span className="text-xs text-foreground-muted">{ago(t, c.lastMessageAt ?? c.createdAt) ?? day(c.lastMessageAt ?? c.createdAt)}</span>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge>{channelText(t, c.channel)}</Badge>
                    <Badge tone={convoTone(c.status)}>{statusText(t, c.status)}</Badge>
                  </div>
                  {c.lastMessage && <p dir="auto" title={c.lastMessage.text} className="line-clamp-2 break-words text-xs text-foreground-muted">{c.lastMessage.text}</p>}
                </Link>
              </li>
            ))}
          </ul>
        )}
      </Section>

      <Section key="recent_messages" title={t('support.tenant360.sections.recentMessages')}>
        {recentMessages == null ? (
          <Muted>{t('support.tenant360.storeDbUnreachable')}</Muted>
        ) : recentMessages.length === 0 ? (
          <Muted>{t('support.tenant360.noMessages')}</Muted>
        ) : (
          <div className={tableWrap}>
            <table className="w-full">
              <thead>
                <tr className="border-b border-border-default">
                  <th className={th}>{t('support.tenant360.channel')}</th>
                  <th className={th}>{t('support.tenant360.direction')}</th>
                  <th className={th}>{t('support.tenant360.to')}</th>
                  <th className={th}>{t('support.tenant360.kind')}</th>
                  <th className={th}>{t('support.tenant360.status')}</th>
                  <th className={th}>{t('support.tenant360.when')}</th>
                </tr>
              </thead>
              <tbody>
                {recentMessages.map((m, i) => (
                  <tr key={`${m.at}-${i}`} className={rowCls}>
                    <td className={td}>{valueText(t, m.channel)}</td>
                    <td className={td}>{valueText(t, m.direction)}</td>
                    <td className={`${td} break-all`}>{m.to ?? '-'}</td>
                    <td className={td}>{m.kind ? valueText(t, m.kind) : '-'}</td>
                    <td className={td}>{m.status ? <Badge tone={tone(m.status)}>{valueText(t, m.status)}</Badge> : '-'}</td>
                    <td className={`${td} whitespace-nowrap`}>{dayTime(m.at)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Section>

      <Section key="emails" title={t('support.tenant360.sections.emails')}>
        {emails.length === 0 ? (
          <Muted>{t('support.tenant360.noEmails')}</Muted>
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
    </WidgetArea>
  )
}
