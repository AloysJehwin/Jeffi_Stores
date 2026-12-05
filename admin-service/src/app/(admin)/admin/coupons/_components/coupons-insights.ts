import { useTranslations } from 'next-intl'
import { insightsLoader, weekdaySection, weeklySection, type InsightsConfig } from '@/components/admin/insights'
import { seriesStats } from '../../_insights/stats'

const load = insightsLoader('/api/admin/coupons/insights')

export function useCouponsInsights(): InsightsConfig {
  const t = useTranslations('admin.commerce')
  return {
    title: t('coupons.insights.title'),
    // The export file keeps its English name.
    exportName: 'Coupon redemptions',
    copy: { subject: t('coupons.insights.title'), unit: t('coupons.insights.unit'), noun: t('coupons.insights.noun'), empty: t('coupons.insights.empty') },
    load,
    stats: seriesStats(),
    sections: [weekdaySection(), weeklySection({ title: t('coupons.insights.weekly') })],
  }
}
