import { useTranslations } from 'next-intl'
import { ConsoleLoading, FinanceTableLoading } from '../_components/Skeleton'
import { HeroLoading } from '../wallet/MoneyHero'

export default function Loading() {
  const t = useTranslations('controller.ecom')
  return (
    <ConsoleLoading eyebrow={t('ledger.eyebrow')} title={t('ledger.title')} description={t('ledger.description')}>
      <div className="space-y-6 max-md:space-y-4">
        <HeroLoading label={t('ledger.settlementBalance')} stats={[t('transactions.tiles.gross'), t('transactions.tiles.earnings'), t('transactions.tiles.fees')]} />
        <FinanceTableLoading columns={[t('ledger.col.date'), t('ledger.col.type'), t('ledger.col.amount'), t('ledger.col.note')]} minWidth="min-w-[500px]" />
      </div>
    </ConsoleLoading>
  )
}
