import { useTranslations } from 'next-intl'
import { insightsLoader, weekdaySection, weeklySection, type InsightsConfig } from '@/components/admin/insights'
import { shareStats } from '@admin/app/(admin)/admin/_insights/stats'

const load = insightsLoader('/api/admin/products/insights')

export function useProductsInsights(): InsightsConfig {
  const t = useTranslations('admin.commerce')
  return {
    title: t('products.insights.title'),
    // The export file keeps its English name.
    exportName: 'Products added',
    copy: { subject: t('products.insights.title'), unit: t('products.insights.unit'), noun: t('products.insights.noun'), empty: t('products.insights.empty') },
    load,
    filter: { label: t('products.insights.filterLabel'), options: [{ value: 'all', label: t('products.insights.all') }, { value: 'simple', label: t('products.insights.simple') }, { value: 'variants', label: t('products.insights.withVariants') }] },
    stats: (s, copy) => shareStats(s, copy, [{ key: 'live' }, { key: 'draft' }]),
    sections: [weekdaySection(), weeklySection({ title: t('products.insights.weekly') })],
  }
}
