import type { useTranslations } from 'next-intl'
import { insightsLoader, weekdaySection, weeklySection, type InsightsConfig } from '@/components/admin/insights'
import { shareStats } from '@admin/app/(admin)/admin/_insights/stats'

export function suppliersInsights(t: ReturnType<typeof useTranslations>): InsightsConfig {
  return {
    title: t('suppliers.insights.title'),
    exportName: 'Supplier activity',
    copy: { subject: t('suppliers.insights.subject'), unit: t('suppliers.insights.unit'), noun: t('suppliers.insights.noun'), empty: t('suppliers.insights.empty') },
    load: insightsLoader('/api/admin/suppliers/insights'),
    filter: { label: t('suppliers.insights.document'), options: [{ value: 'orders', label: t('suppliers.insights.purchaseOrders') }, { value: 'receipts', label: t('suppliers.insights.goodsReceipts') }] },
    stats: (s, copy) => shareStats(s, copy, [{ key: 'open' }, { key: 'received' }, { key: 'cancelled' }]),
    sections: [weekdaySection(), weeklySection({ title: t('suppliers.insights.weekly') })],
  }
}
