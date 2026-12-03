import { DashCard, DeltaChip } from '@/components/admin/dashboard'
import { Badge } from '@/components/admin/kit/core'
import { TrendChart, type SeriesDef } from '@/components/admin/kit/charts'
import { numStr } from '@/components/admin/kit/format'
import { SPEND_GROUPS, SPEND_GROUP_LABEL, type Basis, type Spend } from '@controller/lib/overviews/profitability'
import { SERIES_COLORS, asPct } from '../../../_components/overview/palette'
import { inr } from './palette'

const th = 'pb-2 text-left text-[11px] font-medium uppercase tracking-wide text-foreground-muted'
const td = 'py-2 text-sm tabular-nums text-foreground'

export function BasisBadge({ basis }: { basis: Basis }) {
  if (basis === 'billed') return <Badge tone="green">Billed</Badge>
  return basis === 'recorded' ? <Badge tone="blue">Recorded</Badge> : <Badge tone="amber">Estimated</Badge>
}

/** Every expense line, grouped, with this period, the last and the change. */
export function SpendLinesCard({ spend, className = '' }: { spend: Spend; className?: string }) {
  return (
    <DashCard className={`h-full ${className}`} title="Every expense" hint="this period against the previous one">
      {spend.lines.length === 0 ? (
        <p className="py-8 text-center text-xs text-foreground-muted">No spend recorded in this period.</p>
      ) : (
        <div className="-mx-1 overflow-x-auto px-1">
          <table className="w-full min-w-[520px]">
            <thead>
              <tr>
                <th className={th}>Expense</th>
                <th className={`${th} w-28`}>Basis</th>
                <th className={`${th} w-28 text-right`}>This period</th>
                <th className={`${th} w-28 text-right`}>Previous</th>
                <th className={`${th} w-20 text-right`}>Change</th>
              </tr>
            </thead>
            {SPEND_GROUPS.map(g => {
              const rows = spend.lines.filter(l => l.group === g)
              if (!rows.length) return null
              return (
                <tbody key={g} className="divide-y divide-border-default">
                  <tr>
                    <th colSpan={2} scope="rowgroup" className="pt-3 pb-1 text-left text-xs font-semibold text-foreground">
                      {SPEND_GROUP_LABEL[g]}
                    </th>
                    <td className="pt-3 pb-1 text-right text-xs font-semibold tabular-nums text-foreground">{inr(spend.groups[g].cur)}</td>
                    <td className="pt-3 pb-1 text-right text-xs tabular-nums text-foreground-muted">{inr(spend.groups[g].prev)}</td>
                    <td className="pt-3 pb-1 text-right">
                      <DeltaChip value={asPct(spend.groups[g].delta)} invert />
                    </td>
                  </tr>
                  {rows.map(l => (
                    <tr key={l.key}>
                      <td className={`${td} pr-2`}>
                        <span className="block">{l.label}</span>
                        {l.hint && <span className="block text-[11px] text-foreground-muted">{l.hint}</span>}
                      </td>
                      <td className={td}>
                        <BasisBadge basis={l.basis} />
                      </td>
                      <td className={`${td} text-right font-semibold`}>{inr(l.cur)}</td>
                      <td className={`${td} text-right text-foreground-muted`}>{inr(l.prev)}</td>
                      <td className={`${td} text-right`}>
                        <DeltaChip value={asPct(l.delta)} invert />
                      </td>
                    </tr>
                  ))}
                </tbody>
              )
            })}
          </table>
        </div>
      )}
      {spend.credits.lines.length > 0 && (
        <div className="mt-4 rounded-xl bg-surface-secondary p-3">
          <p className="text-xs font-semibold text-foreground">Credits applied</p>
          <ul className="mt-1 divide-y divide-border-default">
            {spend.credits.lines.map(c => (
              <li key={c.key} className="flex items-center justify-between gap-2 py-1.5 text-sm">
                <span className="min-w-0 truncate text-foreground" title={c.label}>{c.label}</span>
                <span className="shrink-0 tabular-nums text-foreground">{inr(c.cur)}</span>
              </li>
            ))}
          </ul>
          <p className="mt-2 flex justify-between text-sm font-semibold text-foreground">
            <span>Paid after credits</span>
            <span className="tabular-nums">{inr(spend.cash_out.cur)}</span>
          </p>
        </div>
      )}
      <p className="mt-3 text-[11px] text-foreground-muted">
        Billed: the provider&apos;s own bill (synced, or entered by hand); where one covers a period it replaces the line below it. Recorded: the AI
        gateway&apos;s cost per call, and domain costs. Estimated: store servers at each plan&apos;s infra margin, and messages less the{' '}
        {spend.messaging_margin_pct}% message margin.
      </p>
    </DashCard>
  )
}

/** AI spend per provider: calls, cost, change, and whose calls they were. Self-hosted providers sit apart. */
export function AiProvidersCard({ spend }: { spend: Spend }) {
  const { providers, store_dbs } = spend.ai
  return (
    <DashCard className="h-full" title="AI providers" hint={`${inr(spend.ai.paid.cur)} paid · ${inr(spend.ai.for_stores)} on store calls`}>
      {providers.length === 0 ? (
        <p className="py-8 text-center text-xs text-foreground-muted">No AI calls in this period.</p>
      ) : (
        <div className="-mx-1 overflow-x-auto px-1">
          <table className="w-full min-w-[560px]">
            <thead>
              <tr>
                <th className={th}>Provider</th>
                <th className={`${th} w-20 text-right`}>Calls</th>
                <th className={`${th} w-24 text-right`}>Per call</th>
                <th className={`${th} w-24 text-right`}>Bill</th>
                <th className={`${th} w-24 text-right`}>Stores</th>
                <th className={`${th} w-24 text-right`}>Platform</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border-default">
              {providers.map(p => (
                <tr key={p.provider} className={p.self_hosted ? 'text-foreground-muted' : ''}>
                  <td className={`${td} pr-2`}>
                    <span className={`block ${p.self_hosted ? 'text-foreground-muted' : ''}`}>{p.label}</span>
                    <span className="block text-[11px] text-foreground-muted">
                      {p.self_hosted ? 'price-list cost, no provider bill: not in spend' : <DeltaChip value={asPct((p.billed ?? p.cost).delta)} invert />}
                    </span>
                  </td>
                  <td className={`${td} text-right`}>{numStr(p.calls)}</td>
                  <td className={`${td} text-right ${p.billed ? 'text-foreground-muted' : 'font-semibold'}`}>{inr(p.cost.cur)}</td>
                  <td className={`${td} text-right ${p.billed ? 'font-semibold' : 'text-foreground-muted'}`}>{p.billed ? inr(p.billed.cur) : '–'}</td>
                  <td className={`${td} text-right`}>{inr(p.for_stores)}</td>
                  <td className={`${td} text-right`}>{inr(p.for_platform)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <p className="mt-3 text-[11px] text-foreground-muted">
        Per call: the gateway&apos;s price list times usage. Bill: the provider&apos;s own bill, which counts in spend where it covers the period.
        Stores: per-call cost of calls charged to a store&apos;s wallet, or made in its own database. Platform: the flagship&apos;s own and free builds.
        {store_dbs.read + store_dbs.shared > 0 && ` Store databases read: ${store_dbs.read}${store_dbs.shared ? `, ${store_dbs.shared} shared with the flagship` : ''}.`}
        {store_dbs.failed.length > 0 && ` Could not read: ${store_dbs.failed.map(f => `${f.slug} (${f.error})`).join(', ')}.`}
      </p>
    </DashCard>
  )
}

/** Paid AI spend per provider over the period. */
export function AiTrendCard({ spend, className = '' }: { spend: Spend; className?: string }) {
  const label = (k: string) => spend.ai.providers.find(p => p.provider === k)?.label ?? k
  const series: SeriesDef[] = spend.ai.series_keys.map((k, i) => ({ key: k, label: label(k), color: SERIES_COLORS[i % SERIES_COLORS.length], kind: i === 0 ? 'area' : 'line', axis: 'money', on: true }))
  return (
    <DashCard className={`h-full ${className}`} title="AI spend by provider" hint={`by ${spend.bucket}`}>
      {series.length === 0 ? (
        <p className="py-8 text-center text-xs text-foreground-muted">No paid AI calls in this period.</p>
      ) : (
        <TrendChart height={220} bucket={spend.bucket} series={series} ariaLabel="AI spend by provider over time" points={spend.ai.series.map(({ bucket, ...rest }) => ({ label: bucket, ...rest }))} />
      )}
    </DashCard>
  )
}

/** Paid AI spend per feature: what the calls were for. */
export function AiFeaturesCard({ spend, limit = 12 }: { spend: Spend; limit?: number }) {
  const rows = spend.ai.features.slice(0, limit)
  return (
    <DashCard className="h-full" title="AI spend by feature" hint="what the paid calls were for">
      {rows.length === 0 ? (
        <p className="py-8 text-center text-xs text-foreground-muted">No paid AI calls in this period.</p>
      ) : (
        <table className="w-full table-fixed">
          <thead>
            <tr>
              <th className={th}>Feature</th>
              <th className={`${th} w-16 text-right`}>Calls</th>
              <th className={`${th} w-24 text-right`}>Cost</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border-default">
            {rows.map(f => (
              <tr key={f.feature}>
                <td className={`${td} truncate pr-2`}>
                  <span className="block truncate" title={f.label}>{f.label}</span>
                  <span className="block truncate text-[11px] text-foreground-muted" title={f.providers.join(', ')}>{f.providers.join(', ')}</span>
                </td>
                <td className={`${td} text-right`}>{numStr(f.calls)}</td>
                <td className={`${td} text-right font-semibold`}>{inr(f.cost)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </DashCard>
  )
}
