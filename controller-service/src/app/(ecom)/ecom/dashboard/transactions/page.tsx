import { getLocale, getTranslations } from 'next-intl/server'
import { DEFAULT_CURRENCY } from '@jeffi/i18n'
import { loadOwnerContext } from '@controller/lib/ecom/owner-context'
import { readTenantRegion } from '@controller/lib/region/tenant-region'
import { Receipt } from 'lucide-react'
import PageHeader from '../_components/PageHeader'
import { Card } from '../_components/Card'
import { EmptyState } from '../_components/EmptyState'
import { fmtDate, fmtIn, paidWith, salesNextStep } from '../_components/finance'
import { ListBusy } from '@/components/admin/kit/list-busy'
import { WidgetArea } from '@/components/admin/widgets/WidgetArea'
import { PAGE_SIZE, pageParam } from '../_components/Pagination'
import { PageLinks } from '../_components/Pager'
import MoneyHero, { HeroLabel, HeroStat, HeroStats, Money, heroFigure } from '../wallet/MoneyHero'
import Rise from '../wallet/Rise'
import Meter from '../billing/Meter'
import FilterChips from '../ledger/FilterChips'
import MoneyTable, { CardFigure, ROW } from '../ledger/MoneyTable'
import { TXN_SHOW, loadTransactions } from './load'

export const dynamic = 'force-dynamic'
export async function generateMetadata() {
  const t = await getTranslations('controller.ecom')
  return { title: t('transactions.title') }
}

// i18n-keys: controller.ecom.transactions.status.*
const STATUS: Record<string, { key: string; color: string }> = {
  captured: { key: 'transactions.status.captured', color: 'org-mint org-mint-text' },
  split: { key: 'transactions.status.split', color: 'org-amber-soft org-amber-text' },
  settled: { key: 'transactions.status.settled', color: 'org-mint org-mint-text' },
  partially_refunded: { key: 'transactions.status.partiallyRefunded', color: 'org-blush org-accent-text' },
  refunded: { key: 'transactions.status.refunded', color: 'org-blush org-accent-text' },
  failed: { key: 'transactions.status.failed', color: 'org-blush org-accent-text' },
}
const num = 'whitespace-nowrap px-4 py-3 text-end tabular-nums'

export default async function TransactionsPage({ searchParams }: { searchParams: Promise<{ page?: string; show?: string }> }) {
  const { tenant } = await loadOwnerContext()
  // Rows and totals in the store's currency; rupees count up as before.
  const { currency, isIndia, timeZone } = await readTenantRegion(tenant.id)
  const query = await searchParams
  // Abroad every payment here is an online one: no cash on delivery.
  const filters = TXN_SHOW.filter(s => isIndia || (s !== 'online' && s !== 'cod'))
  const show = filters.find(s => s === query.show) ?? 'all'
  const want = pageParam(query.page, Number.MAX_SAFE_INTEGER)
  const load = (p: number) => loadTransactions(tenant.id, show, PAGE_SIZE, (p - 1) * PAGE_SIZE, currency)
  let data = await load(want)
  const page = pageParam(String(want), Math.ceil(data.count / PAGE_SIZE))
  if (page !== want) data = await load(page)
  const { billing, rows, count, filtered } = data
  const t = await getTranslations('controller.ecom')
  const locale = await getLocale()
  const { totals } = billing
  const fmt = (n: number, c: string | null | undefined = currency) => fmtIn(n, c, locale)
  const figure = (v: number) => (currency === DEFAULT_CURRENCY ? <Money value={v} /> : <>{v < 0 && '−'}{fmt(v)}</>)
  const split = [
    { label: t('transactions.tiles.earnings'), value: totals.tenantShare },
    { label: t('transactions.col.commission'), value: totals.commission },
    { label: t('transactions.col.gatewayFee'), value: totals.fees },
  ]
  return (
    <>
      <PageHeader eyebrow={t('transactions.eyebrow')} title={t('transactions.title')} description={t('transactions.description')} />
      {billing.transactionCount === 0 ? (
        <EmptyState icon={Receipt} title={t('transactions.emptyTitle')} action={salesNextStep(t, tenant)}>
          {t('transactions.emptyText')}
        </EmptyState>
      ) : (
        <div className="space-y-6 max-md:space-y-4">
          <WidgetArea area="portal.transactions.summary" kind="blocks" cols={1} outside className="space-y-6 max-md:space-y-4">
            <MoneyHero key="earnings">
              <HeroLabel>{t('transactions.tiles.earnings')}</HeroLabel>
              <p className={`mt-2 ${heroFigure}`}>{figure(totals.tenantShare)}</p>
              <HeroStats>
                <HeroStat label={t('transactions.tiles.gross')}>{figure(totals.gross)}</HeroStat>
                <HeroStat label={t('transactions.tiles.fees')}>{figure(totals.commission + totals.fees)}</HeroStat>
              </HeroStats>
            </MoneyHero>
            {totals.gross > 0 && (
              <Card key="split" title={t('transactions.split.title')}>
                <div className="space-y-4">
                  {split.map(s => <Meter key={s.label} label={s.label} detail={`${fmt(s.value)} · ${((s.value / totals.gross) * 100).toFixed(1)}%`} pct={(s.value / totals.gross) * 100} />)}
                </div>
              </Card>
            )}
          </WidgetArea>
          <div className="space-y-3">
            {/* i18n-keys: controller.ecom.transactions.filter.* */}
            <FilterChips label={t('transactions.filter.label')} base="/dashboard/transactions" active={show} options={filters.map(value => ({ value, label: t(`transactions.filter.${value}`) }))} />
            <ListBusy>
              {rows.length === 0 ? (
                <EmptyState icon={Receipt} title={t('transactions.filter.none')} />
              ) : (
                <MoneyTable
                  minWidth="min-w-[900px]"
                  cards={rows.map((tx, i) => (
                    <Rise as="li" key={`${show}:${page}:${tx.id}`} i={i} className="px-4 py-3">
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <p className="text-sm font-medium text-foreground [overflow-wrap:anywhere]">{tx.order_ref ?? <span className="font-mono text-xs text-foreground-secondary">{tx.id.slice(0, 8)}</span>}</p>
                          <p className="text-xs text-foreground-muted">{fmtDate(tx.occurred_at, locale, timeZone)} · {paidWith(t, tx)}</p>
                        </div>
                        <span className={`shrink-0 rounded-full px-2.5 py-0.5 text-xs font-medium ${STATUS[tx.status]?.color ?? 'org-mist text-foreground-secondary'}`}>
                          {STATUS[tx.status] ? t(STATUS[tx.status].key) : tx.status}
                        </span>
                      </div>
                      <dl className="mt-2 space-y-1 text-sm">
                        <CardFigure label={t('transactions.col.share')} className="font-semibold text-foreground">{fmt(Number(tx.tenant_share), tx.currency)}</CardFigure>
                        <CardFigure label={t('transactions.col.gross')} className="text-foreground">{fmt(Number(tx.gross_amount), tx.currency)}</CardFigure>
                        <CardFigure label={t('transactions.col.commission')} className="text-foreground-secondary">{fmt(Number(tx.platform_commission), tx.currency)}</CardFigure>
                        <CardFigure label={t('transactions.col.gatewayFee')} className="text-foreground-secondary">{fmt(Number(tx.gateway_fee), tx.currency)}</CardFigure>
                        {tx.payout_at && (
                          <CardFigure label={t('transactions.col.paidOut')} className="text-foreground-secondary">{fmtDate(tx.payout_at, locale, timeZone)}</CardFigure>
                        )}
                      </dl>
                      {tx.payout_utr && <p className="mt-1 font-mono text-[10px] text-foreground-muted break-all">UTR {tx.payout_utr}</p>}
                    </Rise>
                  ))}
                  cardsTotal={
                    <>
                      <span className="font-semibold text-foreground-secondary">{t('transactions.totals')}</span>
                      <span className="font-bold tabular-nums text-foreground">{fmt(filtered.tenantShare)}</span>
                      <span className="w-full text-xs text-foreground-muted tabular-nums">{t('transactions.col.gross')} {fmt(filtered.gross)} · {t('transactions.col.commission')} {fmt(filtered.commission)} · {t('transactions.col.gatewayFee')} {fmt(filtered.fees)}</span>
                    </>
                  }
                  // i18n-keys: controller.ecom.transactions.col.*
                  columns={['orderRef', 'date', 'gross', 'share', 'commission', 'gatewayFee', 'method', 'status', 'paidOut'].map(h => ({ label: t(`transactions.col.${h}`), right: ['gross', 'share', 'commission', 'gatewayFee'].includes(h) }))}
                  footer={
                    <tr>
                      <td className="px-4 py-3 font-semibold text-foreground-secondary" colSpan={2}>{t('transactions.totals')}</td>
                      <td className={`${num} font-bold`}>{fmt(filtered.gross)}</td>
                      <td className={`${num} font-bold text-foreground`}>{fmt(filtered.tenantShare)}</td>
                      <td className={`${num} font-bold text-foreground-secondary`}>{fmt(filtered.commission)}</td>
                      <td className={`${num} font-bold text-foreground-secondary`}>{fmt(filtered.fees)}</td>
                      <td colSpan={3} />
                    </tr>
                  }
                >
                  {rows.map((tx, i) => (
                    <Rise as="tr" key={`${show}:${page}:${tx.id}`} i={i} className={ROW}>
                      <td className="px-4 py-3 font-medium text-foreground">
                        <span className="block min-w-[7rem] max-w-[12rem] break-all">{tx.order_ref ?? <span className="font-mono text-xs text-foreground-secondary">{tx.id.slice(0, 8)}</span>}</span>
                      </td>
                      <td className="whitespace-nowrap px-4 py-3 text-foreground-secondary">{fmtDate(tx.occurred_at, locale, timeZone)}</td>
                      <td className={`${num} font-medium`}>{fmt(Number(tx.gross_amount), tx.currency)}</td>
                      <td className={`${num} font-semibold text-foreground`}>{fmt(Number(tx.tenant_share), tx.currency)}</td>
                      <td className={`${num} text-foreground-secondary`}>{fmt(Number(tx.platform_commission), tx.currency)}</td>
                      <td className={`${num} text-foreground-secondary`}>{fmt(Number(tx.gateway_fee), tx.currency)}</td>
                      <td className="px-4 py-3 text-foreground-secondary">{paidWith(t, tx)}</td>
                      <td className="px-4 py-3">
                        <span className={`whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-medium ${STATUS[tx.status]?.color ?? 'org-mist text-foreground-secondary'}`}>
                          {STATUS[tx.status] ? t(STATUS[tx.status].key) : tx.status}
                        </span>
                      </td>
                      <td className="whitespace-nowrap px-4 py-3 text-foreground-secondary">
                        {tx.payout_at ? (
                          <>
                            {fmtDate(tx.payout_at, locale, timeZone)}
                            {tx.payout_utr && <span className="block max-w-[11rem] whitespace-normal break-all font-mono text-[10px] text-foreground-muted">UTR {tx.payout_utr}</span>}
                          </>
                        ) : (
                          '-'
                        )}
                      </td>
                    </Rise>
                  ))}
                </MoneyTable>
              )}
            </ListBusy>
            <PageLinks page={page} total={count} base="/dashboard/transactions" params={{ show: show === 'all' ? undefined : show }} />
          </div>
        </div>
      )}
    </>
  )
}
