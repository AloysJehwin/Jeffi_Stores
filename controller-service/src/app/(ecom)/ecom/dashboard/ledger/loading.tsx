import { useTranslations } from 'next-intl'
import { ConsoleLoading, FinanceTableLoading, TilesLoading } from '../_components/Skeleton'

export default function Loading() {
  const t = useTranslations('controller.ecom')
  const tiles = [t('ledger.settlementBalance'), t('transactions.tiles.gross'), t('transactions.tiles.earnings'), t('transactions.tiles.fees')]
  return (
    <ConsoleLoading eyebrow={t('ledger.eyebrow')} title={t('ledger.title')} description={t('ledger.description')}>
      <div className="space-y-6">
        <TilesLoading labels={tiles} />
        <FinanceTableLoading columns={[t('ledger.col.date'), t('ledger.col.type'), t('ledger.col.amount'), t('ledger.col.note')]} minWidth="min-w-[500px]" />
      </div>
    </ConsoleLoading>
  )
}
