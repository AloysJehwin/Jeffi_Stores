import Link from 'next/link'
import { AlertCircle, AlertTriangle, CheckCircle2, CreditCard, Info, Rocket, UserPlus, Wallet, type LucideIcon } from 'lucide-react'
import { DashCard, DeltaChip } from '@/components/admin/dashboard'
import { numStr, rs } from '@/components/admin/kit/format'
import type { AttentionItem } from '@/lib/overview/attention'
import type { ActivityKind, ActivityRow, HomeTopStores } from '@controller/lib/overviews/controller-home'
import { asPct } from './palette'
import { SectionLink } from './SectionLink'

const SEV: Record<AttentionItem['severity'], { Icon: LucideIcon; cls: string; one: string; many: string }> = {
  critical: { Icon: AlertCircle, cls: 'text-red-500', one: 'critical', many: 'critical' },
  warning: { Icon: AlertTriangle, cls: 'text-amber-500', one: 'warning', many: 'warnings' },
  info: { Icon: Info, cls: 'text-primary-600', one: 'notice', many: 'notices' },
}

/** Everything across the platform that needs the operator, worst first; each row opens the page that fixes it. */
export function AttentionCard({ items, className = '' }: { items: AttentionItem[]; className?: string }) {
  const counts = (['critical', 'warning', 'info'] as const)
    .map(s => [s, items.filter(i => i.severity === s).length] as const)
    .filter(([, n]) => n > 0)
  return (
    <DashCard
      className={`h-full ${className}`}
      title={`Needs attention${items.length ? ` (${items.length})` : ''}`}
      hint={counts.length ? counts.map(([s, n]) => `${n} ${n === 1 ? SEV[s].one : SEV[s].many}`).join(' · ') : undefined}
      action={<SectionLink href="/approvals" label="Approvals" />}
    >
      {items.length === 0 ? (
        <p className="flex items-center gap-2 py-2 text-sm text-green-600 dark:text-green-400">
          <CheckCircle2 className="h-4 w-4 shrink-0" />
          All clear. Nothing on the platform needs you right now.
        </p>
      ) : (
        <ul className="divide-y divide-border-default">
          {items.map(it => {
            const { Icon, cls } = SEV[it.severity]
            const body = (
              <div className="flex items-start gap-2 py-2.5">
                <Icon className={`mt-0.5 h-4 w-4 shrink-0 ${cls}`} aria-label={it.severity} />
                <div className="min-w-0">
                  <p className="text-sm text-foreground">{it.title}</p>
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

const ACTIVITY: Record<ActivityKind, { Icon: LucideIcon; verb: (r: ActivityRow) => string; href: (r: ActivityRow) => string }> = {
  signup: { Icon: UserPlus, verb: r => (r.detail ? `signed up on ${r.detail}` : 'signed up'), href: r => `/tenants/${r.tenant_id}` },
  live: { Icon: Rocket, verb: () => 'finished provisioning', href: r => `/tenants/${r.tenant_id}?tab=provisioning` },
  payment: { Icon: CreditCard, verb: r => `paid a subscription charge of ${rs(r.amount ?? 0)}`, href: r => `/billing/${r.tenant_id}` },
  topup: { Icon: Wallet, verb: r => `topped up the wallet by ${rs(r.amount ?? 0)}`, href: r => `/billing/${r.tenant_id}` },
}

// Fixed zone and format, so the server render and the browser agree.
const when = (iso: string) =>
  new Date(iso).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', hour12: false })

/** Latest signups, go-lives, subscription payments and wallet top-ups, newest first. */
export function ActivityCard({ rows }: { rows: ActivityRow[] }) {
  return (
    <DashCard className="h-full" title="Recent activity" hint="signups, go-lives and payments" action={<SectionLink href="/tenants?tab=list" label="All stores" />}>
      {rows.length === 0 ? (
        <p className="py-8 text-center text-xs text-foreground-muted">Nothing has happened yet.</p>
      ) : (
        <ol className="divide-y divide-border-default">
          {rows.map((r, i) => {
            const a = ACTIVITY[r.kind]
            return (
              <li key={`${r.kind}:${r.tenant_id}:${r.at}:${i}`}>
                <Link href={a.href(r)} className="group -mx-1 flex items-start gap-3 rounded-md px-1 py-2.5 hover:bg-surface-secondary">
                  <span className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-surface-secondary text-foreground-secondary group-hover:text-accent-600">
                    <a.Icon className="h-4 w-4" />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block text-xs text-foreground">
                      <span className="font-medium">{r.name}</span> {a.verb(r)}
                    </span>
                    <time dateTime={r.at} className="block text-[11px] text-foreground-muted tabular-nums">
                      {when(r.at)}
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

const th = 'pb-2 text-left text-[11px] font-medium text-foreground-muted'
const td = 'py-2 text-xs tabular-nums text-foreground'

/** The period's top stores by what the platform billed them and by messages and AI calls. */
export function TopStoresCard({ top }: { top: HomeTopStores }) {
  return (
    <DashCard className="h-full" title="Top stores" hint="this period" action={<SectionLink href="/billing?tab=list" label="All stores" />}>
      <div className="grid grid-cols-1 gap-5 sm:grid-cols-2">
        <section>
          <h4 className="mb-1 text-xs font-semibold text-foreground">By revenue</h4>
          {top.by_revenue.length === 0 ? (
            <p className="py-4 text-xs text-foreground-muted">Nothing billed in this period.</p>
          ) : (
            <table className="w-full table-fixed">
              <thead>
                <tr>
                  <th className={th}>Store</th>
                  <th className={`${th} w-28 text-right`}>Billed</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border-default">
                {top.by_revenue.map(r => (
                  <tr key={r.id}>
                    <td className={`${td} truncate pr-2`} title={r.name}>
                      <Link href={`/billing/${r.id}`} className="hover:text-accent-600">
                        {r.name}
                      </Link>
                    </td>
                    <td className={`${td} text-right`}>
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
          <h4 className="mb-1 text-xs font-semibold text-foreground">By usage</h4>
          {top.by_usage.length === 0 ? (
            <p className="py-4 text-xs text-foreground-muted">No billed messages or AI calls in this period.</p>
          ) : (
            <table className="w-full table-fixed">
              <thead>
                <tr>
                  <th className={th}>Store</th>
                  <th className={`${th} w-16 text-right`}>Msgs</th>
                  <th className={`${th} w-14 text-right`}>AI</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border-default">
                {top.by_usage.map(r => (
                  <tr key={r.id}>
                    <td className={`${td} truncate pr-2`} title={r.name}>
                      <Link href={`/tenants/${r.id}`} className="hover:text-accent-600">
                        {r.name}
                      </Link>
                    </td>
                    <td className={`${td} text-right`}>{numStr(r.messages)}</td>
                    <td className={`${td} text-right`}>{numStr(r.ai)}</td>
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
