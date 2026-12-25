import { useTranslations } from 'next-intl'
import { ConsoleLoading, FinanceTableLoading } from '../_components/Skeleton'
import { HeroLoading } from '../wallet/MoneyHero'

export default function Loading() {
  const t = useTranslations('controller.ecom')
  // i18n-keys: controller.ecom.transactions.col.*
  const columns = ['orderRef', 'date', 'gross', 'share', 'commission', 'gatewayFee', 'method', 'status', 'paidOut']
  return (
    <ConsoleLoading eyebrow={t('transactions.eyebrow')} title={t('transactions.title')} description={t('transactions.description')}>
      <div className="space-y-6 max-md:space-y-4">
        <HeroLoading label={t('transactions.tiles.earnings')} stats={[t('transactions.tiles.gross'), t('transactions.tiles.fees')]} />
        <FinanceTableLoading columns={columns.map(c => t(`transactions.col.${c}`))} />
      </div>
    </ConsoleLoading>
  )
}
