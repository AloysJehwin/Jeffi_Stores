import { getLocale, getTranslations } from 'next-intl/server'
import { TIME_ZONE } from '@jeffi/i18n'
import { loadOwnerContext } from '@controller/lib/ecom/owner-context'
import { requireIndia } from '@controller/lib/ecom/require-store'
import { BookOpen } from 'lucide-react'
import PageHeader from '../_components/PageHeader'
import { EmptyState } from '../_components/EmptyState'
import { fmtDate, ledgerEntryLabel, salesNextStep } from '../_components/finance'
import { ListBusy } from '@/components/admin/kit/list-busy'
import { WidgetArea } from '@/components/admin/widgets/WidgetArea'
import { PAGE_SIZE, pageParam } from '../_components/Pagination'
import { PageLinks } from '../_components/Pager'
import MoneyHero, { HeroLabel, HeroStat, HeroStats, Money, heroFigure } from '../wallet/MoneyHero'
import Rise from '../wallet/Rise'
import FilterChips from './FilterChips'
import MoneyTable, { ROW, signed, tone, toneFill } from './MoneyTable'
import { LEDGER_SHOW, loadLedger } from './load'

export const dynamic = 'force-dynamic'
export async function generateMetadata() {
  const t = await getTranslations('controller.ecom')
  return { title: t('ledger.title') }
}

export default async function LedgerPage({ searchParams }: { searchParams: Promise<{ page?: string; show?: string }> }) {
  const { tenant } = await loadOwnerContext()
  await requireIndia(tenant)
  const query = await searchParams
  const show = LEDGER_SHOW.find(s => s === query.show) ?? 'all'
  const want = pageParam(query.page, Number.MAX_SAFE_INTEGER)
  const load = (p: number) => loadLedger(tenant.id, show, PAGE_SIZE, (p - 1) * PAGE_SIZE)
  let data = await load(want)
  const page = pageParam(String(want), Math.ceil(data.count / PAGE_SIZE))
  if (page !== want) data = await load(page)
  const { billing, rows, count } = data
  const t = await getTranslations('controller.ecom')
  const locale = await getLocale()
  const { totals } = billing
  return (
    <>
      <PageHeader eyebrow={t('ledger.eyebrow')} title={t('ledger.title')} description={t('ledger.description')} />
      <div className="space-y-6 max-md:space-y-4">
        <WidgetArea area="portal.ledger.summary" kind="blocks" cols={1} className="max-md:space-y-4">
          <MoneyHero key="balance">
            <HeroLabel>{t('ledger.settlementBalance')}</HeroLabel>
            <p className={`mt-2 ${heroFigure}`}><Money value={billing.balance} /></p>
            <HeroStats>
              <HeroStat label={t('transactions.tiles.gross')}><Money value={totals.gross} /></HeroStat>
              <HeroStat label={t('transactions.tiles.earnings')}><Money value={totals.tenantShare} /></HeroStat>
              <HeroStat label={t('transactions.tiles.fees')}><Money value={totals.commission + totals.fees} /></HeroStat>
            </HeroStats>
          </MoneyHero>
        </WidgetArea>
        {billing.ledgerCount === 0 ? (
          <EmptyState icon={BookOpen} title={t('ledger.emptyTitle')} action={salesNextStep(t, tenant)}>
            {t('ledger.emptyText')}
          </EmptyState>
        ) : (
          <div className="space-y-3">
            {/* i18n-keys: controller.ecom.ledger.filter.* */}
            <FilterChips label={t('ledger.filter.label')} base="/dashboard/ledger" active={show} options={LEDGER_SHOW.map(value => ({ value, label: t(`ledger.filter.${value}`) }))} />
            <ListBusy>
              {rows.length === 0 ? (
                <EmptyState icon={BookOpen} title={t('ledger.filter.none')} />
              ) : (
                <MoneyTable
                  minWidth="min-w-[500px]"
                  cards={rows.map((e, i) => {
                    const amount = Number(e.amount)
                    return (
                      <Rise as="li" key={`${show}:${page}:${e.id}`} i={i} className="flex items-start justify-between gap-3 px-4 py-3">
                        <div className="min-w-0">
                          <span className={`inline-block max-w-full break-words rounded-full px-2.5 py-0.5 text-xs font-medium ${toneFill(amount)}`}>{ledgerEntryLabel(t, e.entry_type)}</span>
                          <p className="mt-1 text-xs text-foreground-muted">{fmtDate(e.occurred_at, locale, TIME_ZONE)}</p>
                          {e.note && <p className="mt-0.5 text-xs text-foreground-secondary [overflow-wrap:anywhere]">{e.note}</p>}
                        </div>
                        <span className={`shrink-0 text-sm font-semibold tabular-nums ${tone(amount)}`}>{signed(amount)}</span>
                      </Rise>
                    )
                  })}
                  cardsTotal={
                    <>
                      <span className="font-semibold text-foreground-secondary">{t('ledger.settlementBalance')}</span>
                      <span className={`font-bold tabular-nums ${tone(billing.balance)}`}>{signed(billing.balance)}</span>
                    </>
                  }
                  // i18n-keys: controller.ecom.ledger.col.*
                  columns={['date', 'type', 'amount', 'note'].map(h => ({ label: t(`ledger.col.${h}`), right: h === 'amount' }))}
                  footer={
                    <tr>
                      <td className="px-4 py-3 font-semibold text-foreground-secondary" colSpan={2}>{t('ledger.settlementBalance')}</td>
                      <td className={`whitespace-nowrap px-4 py-3 text-end font-bold tabular-nums ${tone(billing.balance)}`}>{signed(billing.balance)}</td>
                      <td />
                    </tr>
                  }
                >
                  {rows.map((e, i) => {
                    const amount = Number(e.amount)
                    return (
                      <Rise as="tr" key={`${show}:${page}:${e.id}`} i={i} className={ROW}>
                        <td className="whitespace-nowrap px-4 py-3 text-foreground-secondary">{fmtDate(e.occurred_at, locale, TIME_ZONE)}</td>
                        <td className="px-4 py-3"><span className={`whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-medium ${toneFill(amount)}`}>{ledgerEntryLabel(t, e.entry_type)}</span></td>
                        <td className={`whitespace-nowrap px-4 py-3 text-end font-semibold tabular-nums ${tone(amount)}`}>{signed(amount)}</td>
                        <td className="px-4 py-3 text-xs text-foreground-secondary"><span className="block min-w-[10rem] [overflow-wrap:anywhere]">{e.note ?? '—'}</span></td>
                      </Rise>
                    )
                  })}
                </MoneyTable>
              )}
            </ListBusy>
            <PageLinks page={page} total={count} base="/dashboard/ledger" params={{ show: show === 'all' ? undefined : show }} />
          </div>
        )}
      </div>
    </>
  )
}
