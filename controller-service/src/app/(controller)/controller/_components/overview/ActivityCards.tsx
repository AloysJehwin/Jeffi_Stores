import type { ReactNode } from 'react'
import Link from 'next/link'
import { useLocale, useTranslations } from 'next-intl'
import { createFormatters } from '@jeffi/i18n'
import { AlertCircle, AlertTriangle, CheckCircle2, CreditCard, Info, Palette, Rocket, UserPlus, Wallet, type LucideIcon } from 'lucide-react'
import { DashCard, DeltaChip } from '@/components/admin/dashboard'
import { numStr, rs } from '@/components/admin/kit/format'
import type { AttentionItem } from '@/lib/overview/attention'
import type { ActivityKind, ActivityRow, HomeTopStores } from '@controller/lib/overviews/controller-home'
import { asPct } from './palette'
import { SectionLink } from './SectionLink'
import { attentionItems } from '../console-text'

// Snapshot cards show the state right now, whatever period is picked.
export function NowTag() {
  const t = useTranslations('controller.console')
  return <span className="ms-1.5 rounded-full border border-border-default px-1.5 py-px align-middle text-[10px] font-normal text-foreground-muted">{t('overview.now')}</span>
}

const SEV: Record<AttentionItem['severity'], { Icon: LucideIcon; cls: string }> = {
  critical: { Icon: AlertCircle, cls: 'text-red-500' },
  warning: { Icon: AlertTriangle, cls: 'text-amber-500' },
  info: { Icon: Info, cls: 'text-primary-600' },
}

/** Everything across the platform that needs the operator, worst first; each row opens the page that fixes it. */
// i18n-keys: controller.console.overview.severity.*
// i18n-keys: controller.console.overview.severityCount.*
export function AttentionCard({ items, className = '' }: { items: AttentionItem[]; className?: string }) {
  const t = useTranslations('controller.console')
  const counts = (['critical', 'warning', 'info'] as const)
    .map(s => [s, items.filter(i => i.severity === s).length] as const)
    .filter(([, n]) => n > 0)
  return (
    <DashCard
      className={`h-full ${className}`}
      title={<>{items.length ? t('overview.needsAttentionCount', { count: items.length }) : t('overview.needsAttention')}<NowTag /></>}
      hint={counts.length ? counts.map(([s, n]) => t(`overview.severityCount.${s}`, { count: n })).join(' · ') : undefined}
      action={<SectionLink href="/approvals" label={t('nav.approvals')} />}
    >
      {items.length === 0 ? (
        <p className="flex items-center gap-2 py-2 text-sm text-green-600 dark:text-green-400">
          <CheckCircle2 className="h-4 w-4 shrink-0" />
          {t('overview.allClear')}
        </p>
      ) : (
        <ul className="divide-y divide-border-default">
          {attentionItems(t, items).map(it => {
            const { Icon, cls } = SEV[it.severity]
            const body = (
              <div className="flex items-start gap-2 py-2.5">
                <Icon className={`mt-0.5 h-4 w-4 shrink-0 ${cls}`} aria-label={t(`overview.severity.${it.severity}`)} />
                <div className="min-w-0">
                  <p className="text-sm text-foreground break-words">{it.title}</p>
                  {it.sub && <p className="truncate text-xs text-foreground-muted" title={it.sub}>{it.sub}</p>}
                </div>
              </div>
            )
            return (
              <li key={it.key}>
                {it.href ? (
                  <Link href={it.href} className="-mx-1 block rounded-md px-1 hover:bg-surface-secondary">
                    {body}
                  </Link>
                ) : (
                  body
                )}
              </li>
            )
          })}
        </ul>
      )}
    </DashCard>
  )
}

// `line` is the message under overview.activity.* that names the store and what happened.
const ACTIVITY: Record<ActivityKind, { Icon: LucideIcon; line: (r: ActivityRow) => string; href: (r: ActivityRow) => string }> = {
  signup: { Icon: UserPlus, line: r => (r.detail ? 'signedUpOn' : 'signedUp'), href: r => `/tenants/${r.tenant_id}` },
  live: { Icon: Rocket, line: () => 'finished', href: r => `/tenants/${r.tenant_id}?tab=provisioning` },
  payment: { Icon: CreditCard, line: () => 'paid', href: r => `/billing/${r.tenant_id}` },
  topup: { Icon: Wallet, line: () => 'toppedUp', href: r => `/billing/${r.tenant_id}` },
  // Paid in Your site, before the store may exist (then named after its owner).
  design: { Icon: Palette, line: () => 'paidDesign', href: r => (r.tenant_id ? `/billing/${r.tenant_id}` : '/billing') },
}

// Fixed zone (createFormatters) and format, so the server render and the browser agree.
const WHEN: Intl.DateTimeFormatOptions = { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }

/** Latest signups, go-lives, subscription payments, wallet top-ups and site designs paid for, newest first. */
// i18n-keys: controller.console.overview.activity.*
export function ActivityCard({ rows }: { rows: ActivityRow[] }) {
  const t = useTranslations('controller.console')
  const fmt = createFormatters(useLocale())
  const b = (chunks: ReactNode) => <span className="font-medium">{chunks}</span>
  return (
    <DashCard className="h-full" title={t('overview.cards.recentActivity')} hint={`${t('overview.activity.hint')} · ${t('overview.thisPeriod')}`} action={<SectionLink href="/tenants?tab=list" label={t('overview.allStores')} />}>
      {rows.length === 0 ? (
        <p className="py-8 text-center text-xs text-foreground-muted">{t('overview.activity.empty')}</p>
      ) : (
        <ol className="divide-y divide-border-default">
          {rows.map((r, i) => {
            const a = ACTIVITY[r.kind]
            return (
              <li key={`${r.kind}:${r.tenant_id}:${r.at}:${i}`}>
                <Link href={a.href(r)} className="group -mx-1 flex items-start gap-3 rounded-md px-1 py-2.5 max-md:min-h-control hover:bg-surface-secondary">
                  <span className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-surface-secondary text-foreground-secondary group-hover:text-accent-600">
                    <a.Icon className="h-4 w-4" />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block text-xs text-foreground break-words">
                      {t.rich(`overview.activity.${a.line(r)}`, { b, name: r.name, plan: r.detail ?? '', amount: rs(r.amount ?? 0) })}
                    </span>
                    <time dateTime={r.at} className="block text-[11px] text-foreground-muted tabular-nums">
                      {fmt.date(r.at, WHEN)}
                    </time>
                  </span>
                </Link>
              </li>
            )
          })}
        </ol>
      )}
    </DashCard>
  )
}

const th = 'pb-2 text-start text-[11px] font-medium text-foreground-muted'
const td = 'py-2 text-xs tabular-nums text-foreground'

/** The period's top stores by what the platform billed them and by messages and AI calls. */
export function TopStoresCard({ top }: { top: HomeTopStores }) {
  const t = useTranslations('controller.console')
  return (
    <DashCard className="h-full" title={t('overview.cards.topStores')} hint={t('overview.thisPeriod')} action={<SectionLink href="/billing?tab=list" label={t('overview.allStores')} />}>
      <div className="grid grid-cols-1 gap-5 max-md:gap-4 sm:grid-cols-2">
        <section>
          <h4 className="mb-1 text-xs font-semibold text-foreground">{t('overview.top.byRevenue')}</h4>
          {top.by_revenue.length === 0 ? (
            <p className="py-4 text-xs text-foreground-muted">{t('overview.nothingBilled')}</p>
          ) : (
            <table className="w-full table-fixed">
              <thead>
                <tr>
                  <th className={th}>{t('overview.top.store')}</th>
                  <th className={`${th} w-28 text-end`}>{t('overview.top.billed')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border-default">
                {top.by_revenue.map(r => (
                  <tr key={r.id}>
                    <td className={`${td} truncate pe-2`} title={r.name}>
                      <Link href={`/billing/${r.id}`} className="hover:text-accent-600">
                        {r.name}
                      </Link>
                    </td>
                    <td className={`${td} text-end`}>
                      <span className="block font-semibold">{rs(r.cur)}</span>
                      <DeltaChip value={asPct(r.delta)} className="mt-0.5" />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </section>
        <section>
          <h4 className="mb-1 text-xs font-semibold text-foreground">{t('overview.top.byUsage')}</h4>
          {top.by_usage.length === 0 ? (
            <p className="py-4 text-xs text-foreground-muted">{t('overview.top.noUsage')}</p>
          ) : (
            <table className="w-full table-fixed">
              <thead>
                <tr>
                  <th className={th}>{t('overview.top.store')}</th>
                  <th className={`${th} w-16 text-end`}>{t('overview.top.messages')}</th>
                  <th className={`${th} w-14 text-end`}>{t('overview.top.ai')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border-default">
                {top.by_usage.map(r => (
                  <tr key={r.id}>
                    <td className={`${td} truncate pe-2`} title={r.name}>
                      <Link href={`/tenants/${r.id}`} className="hover:text-accent-600">
                        {r.name}
                      </Link>
                    </td>
                    <td className={`${td} text-end`}>{numStr(r.messages)}</td>
                    <td className={`${td} text-end`}>{numStr(r.ai)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </section>
      </div>
    </DashCard>
  )
}
