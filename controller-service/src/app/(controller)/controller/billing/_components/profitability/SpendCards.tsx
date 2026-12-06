import { useTranslations } from 'next-intl'
import { DashCard, DeltaChip } from '@/components/admin/dashboard'
import { Badge } from '@/components/admin/kit/core'
import { TrendChart, type SeriesDef } from '@/components/admin/kit/charts'
import { numStr } from '@/components/admin/kit/format'
import { codeLabel } from '@/lib/i18n/code-label'
import { SPEND_GROUPS, billerLabel, type Basis, type Spend } from '@controller/lib/overviews/profitability'
import type { Translate } from '@controller/components/controller/infrastructure/format'
import { SERIES_COLORS, asPct } from '../../../_components/overview/palette'
import { spendGroupText } from './groups'
import { inr } from './palette'

const th = 'pb-2 text-left text-[11px] font-medium uppercase tracking-wide text-foreground-muted'
const td = 'py-2 text-sm tabular-nums text-foreground'

/** A spend line's name in the reader's language; provider and service names stay as sent. */
// i18n-keys: controller.console.profitability.lines.*
// i18n-keys: controller.console.profitability.channels.*
function lineLabel(t: Translate, l: Spend['lines'][number]): string {
  if (l.key === 'servers') return t('profitability.lines.servers')
  if (l.key === 'flagship_messages') return t('profitability.lines.flagshipMessages')
  if (l.key === 'domains') return t('profitability.lines.domains')
  if (l.key.startsWith('messages:')) {
    const kind = `profitability.channels.${l.key.slice('messages:'.length)}`
    return t.has(kind) ? t('profitability.lines.storeChannel', { channel: t(kind) }) : l.label
  }
  if (l.key === 'calls:twilio') return t('profitability.lines.twilioTestCalls')
  if (l.key.startsWith('calls:')) return t('profitability.lines.outreachCalls', { provider: billerLabel(l.key.slice('calls:'.length)) })
  if (l.key.startsWith('bill:') && l.key.endsWith(':*')) return t('profitability.lines.otherServices', { biller: billerLabel(l.key.split(':')[2]) })
  return l.label
}

export function BasisBadge({ basis }: { basis: Basis }) {
  const t = useTranslations('controller.console')
  if (basis === 'billed') return <Badge tone="green">{t('profitability.expenses.billed')}</Badge>
  return basis === 'recorded' ? <Badge tone="blue">{t('profitability.expenses.recorded')}</Badge> : <Badge tone="amber">{t('profitability.expenses.estimated')}</Badge>
}

/** Every expense line, grouped, with this period, the last and the change. */
export function SpendLinesCard({ spend, className = '' }: { spend: Spend; className?: string }) {
  const t = useTranslations('controller.console')
  return (
    <DashCard className={`h-full ${className}`} title={t('profitability.cards.everyExpense')} hint={t('profitability.expenses.hint')}>
      {spend.lines.length === 0 ? (
        <p className="py-8 text-center text-xs text-foreground-muted">{t('profitability.noSpend')}</p>
      ) : (
        <div className="-mx-1 overflow-x-auto px-1">
          <table className="w-full min-w-[520px]">
            <thead>
              <tr>
                <th className={th}>{t('profitability.expenses.expense')}</th>
                <th className={`${th} w-28`}>{t('profitability.expenses.basis')}</th>
                <th className={`${th} w-28 text-right`}>{t('profitability.expenses.thisPeriod')}</th>
                <th className={`${th} w-28 text-right`}>{t('profitability.expenses.previous')}</th>
                <th className={`${th} w-20 text-right`}>{t('profitability.expenses.change')}</th>
              </tr>
            </thead>
            {SPEND_GROUPS.map(g => {
              const rows = spend.lines.filter(l => l.group === g)
              if (!rows.length) return null
              return (
                <tbody key={g} className="divide-y divide-border-default">
                  <tr>
                    <th colSpan={2} scope="rowgroup" className="pt-3 pb-1 text-left text-xs font-semibold text-foreground">
                      {spendGroupText(t, g)}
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
                        <span className="block">{lineLabel(t, l)}</span>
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
          <p className="text-xs font-semibold text-foreground">{t('profitability.expenses.credits')}</p>
          <ul className="mt-1 divide-y divide-border-default">
            {spend.credits.lines.map(c => (
              <li key={c.key} className="flex items-center justify-between gap-2 py-1.5 text-sm">
                <span className="min-w-0 truncate text-foreground" title={c.label}>{c.label}</span>
                <span className="shrink-0 tabular-nums text-foreground">{inr(c.cur)}</span>
              </li>
            ))}
          </ul>
          <p className="mt-2 flex justify-between text-sm font-semibold text-foreground">
            <span>{t('profitability.expenses.paidAfterCredits')}</span>
            <span className="tabular-nums">{inr(spend.cash_out.cur)}</span>
          </p>
        </div>
      )}
      <p className="mt-3 text-[11px] text-foreground-muted">
        {t('profitability.expenses.footnote', { pct: spend.messaging_margin_pct })}
      </p>
    </DashCard>
  )
}

/** AI spend per provider: calls, cost, change, and whose calls they were. Self-hosted providers sit apart. */
export function AiProvidersCard({ spend }: { spend: Spend }) {
  const t = useTranslations('controller.console')
  const { providers, store_dbs } = spend.ai
  return (
    <DashCard className="h-full" title={t('profitability.cards.aiProviders')} hint={t('profitability.ai.paidStores', { paid: inr(spend.ai.paid.cur), stores: inr(spend.ai.for_stores) })}>
      {providers.length === 0 ? (
        <p className="py-8 text-center text-xs text-foreground-muted">{t('profitability.ai.noCalls')}</p>
      ) : (
        <div className="-mx-1 overflow-x-auto px-1">
          <table className="w-full min-w-[560px]">
            <thead>
              <tr>
                <th className={th}>{t('profitability.ai.provider')}</th>
                <th className={`${th} w-20 text-right`}>{t('profitability.ai.calls')}</th>
                <th className={`${th} w-24 text-right`}>{t('profitability.ai.perCall')}</th>
                <th className={`${th} w-24 text-right`}>{t('profitability.ai.bill')}</th>
                <th className={`${th} w-24 text-right`}>{t('profitability.ai.stores')}</th>
                <th className={`${th} w-24 text-right`}>{t('profitability.ai.platform')}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border-default">
              {providers.map(p => (
                <tr key={p.provider} className={p.self_hosted ? 'text-foreground-muted' : ''}>
                  <td className={`${td} pr-2`}>
                    <span className={`block ${p.self_hosted ? 'text-foreground-muted' : ''}`}>{p.label}</span>
                    <span className="block text-[11px] text-foreground-muted">
                      {p.self_hosted ? t('profitability.ai.selfHosted') : <DeltaChip value={asPct((p.billed ?? p.cost).delta)} invert />}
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
        {t('profitability.ai.footnote')}
        {store_dbs.read + store_dbs.shared > 0 &&
          ` ${store_dbs.shared ? t('profitability.ai.storeDbsShared', { read: store_dbs.read, shared: store_dbs.shared }) : t('profitability.ai.storeDbs', { read: store_dbs.read })}`}
        {store_dbs.failed.length > 0 && ` ${t('profitability.ai.couldNotRead', { list: store_dbs.failed.map(f => `${f.slug} (${f.error})`).join(', ') })}`}
      </p>
    </DashCard>
  )
}

/** Paid AI spend per provider over the period. */
export function AiTrendCard({ spend, className = '' }: { spend: Spend; className?: string }) {
  const t = useTranslations('controller.console')
  const label = (k: string) => spend.ai.providers.find(p => p.provider === k)?.label ?? k
  const series: SeriesDef[] = spend.ai.series_keys.map((k, i) => ({ key: k, label: label(k), color: SERIES_COLORS[i % SERIES_COLORS.length], kind: i === 0 ? 'area' : 'line', axis: 'money', on: true }))
  return (
    <DashCard className={`h-full ${className}`} title={t('profitability.cards.aiByProvider')} hint={t(`profitability.profit.by.${spend.bucket}`)}>
      {series.length === 0 ? (
        <p className="py-8 text-center text-xs text-foreground-muted">{t('profitability.ai.noPaidCalls')}</p>
      ) : (
        <TrendChart height={220} bucket={spend.bucket} series={series} ariaLabel={t('profitability.ai.trendAria')} points={spend.ai.series.map(({ bucket, ...rest }) => ({ label: bucket, ...rest }))} />
      )}
    </DashCard>
  )
}

/** Paid AI spend per feature: what the calls were for. */
// i18n-keys: controller.console.aiFeatures.*
export function AiFeaturesCard({ spend, limit = 12 }: { spend: Spend; limit?: number }) {
  const t = useTranslations('controller.console')
  const rows = spend.ai.features.slice(0, limit)
  return (
    <DashCard className="h-full" title={t('profitability.cards.aiByFeature')} hint={t('profitability.ai.featureHint')}>
      {rows.length === 0 ? (
        <p className="py-8 text-center text-xs text-foreground-muted">{t('profitability.ai.noPaidCalls')}</p>
      ) : (
        <table className="w-full table-fixed">
          <thead>
            <tr>
              <th className={th}>{t('profitability.ai.feature')}</th>
              <th className={`${th} w-16 text-right`}>{t('profitability.ai.calls')}</th>
              <th className={`${th} w-24 text-right`}>{t('profitability.ai.cost')}</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border-default">
            {rows.map(f => (
              <tr key={f.feature}>
                <td className={`${td} truncate pr-2`}>
                  <span className="block truncate" title={codeLabel(t, 'aiFeatures', f.feature, f.label)}>{codeLabel(t, 'aiFeatures', f.feature, f.label)}</span>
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
