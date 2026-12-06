import { useTranslations } from 'next-intl'
import { LoadingChart, LoadingKpis, LoadingLines, LoadingSection, LoadingTable } from '@/components/admin/kit/skeleton'

/** The Inventory overview body (below the period and filter bars) while its data loads. */
export default function InventoryOverviewSkeleton() {
  const t = useTranslations('admin.commerce')
  const reorderNumeric = [t('inventory.overview.onHand'), t('inventory.overview.soldPerDay'), t('inventory.overview.daysOfCover'), t('inventory.overview.leadTime'), t('inventory.overview.reorderQty'), t('inventory.overview.estCost')]
  return (
    <>
      <LoadingSection title={t('inventory.overview.needsAttention')} lines={3} />
      <div className="space-y-3">
        <LoadingKpis labels={[t('inventory.overview.stockAtCost'), t('inventory.overview.atSellingPrice'), t('inventory.overview.unitsOnHand'), t('inventory.overview.skusLowOut'), t('inventory.overview.openPos'), t('inventory.overview.overduePos')]} />
        <LoadingKpis labels={[t('inventory.overview.unitsSold'), t('inventory.overview.cogs'), t('inventory.overview.turnover'), t('inventory.overview.daysOfCover'), t('inventory.overview.unitsIn'), t('inventory.overview.unitsOut')]} />
      </div>
      <LoadingSection title={t('inventory.overview.reorder')}>
        <LoadingTable bare rows={5} columns={['SKU', ...reorderNumeric, t('inventory.overview.supplier')]} numeric={reorderNumeric} />
      </LoadingSection>
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        <LoadingChart title={t('inventory.charts.stockByCategory')} />
        <LoadingSection title={t('inventory.charts.topSkus')} lines={6} />
      </div>
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        <LoadingChart title={t('inventory.charts.movements')} />
        <LoadingChart title={t('inventory.charts.poTrend')} />
      </div>
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        <LoadingSection title={t('inventory.overview.deadStock')}>
          <LoadingTable bare rows={4} columns={['SKU', t('inventory.overview.onHand'), t('inventory.overview.valueAtCost'), t('inventory.overview.lastSale')]} numeric={[t('inventory.overview.onHand'), t('inventory.overview.valueAtCost')]} />
        </LoadingSection>
        <LoadingSection title={t('inventory.overview.expiringSoon')}>
          <LoadingTable bare rows={4} columns={[t('inventory.overview.batch'), t('inventory.overview.qty'), t('inventory.overview.expiry'), t('inventory.overview.value')]} numeric={[t('inventory.overview.qty'), t('inventory.overview.value')]} />
        </LoadingSection>
      </div>
      <LoadingSection title={t('inventory.overview.recent')}>
        <LoadingLines lines={5} />
      </LoadingSection>
    </>
  )
}
