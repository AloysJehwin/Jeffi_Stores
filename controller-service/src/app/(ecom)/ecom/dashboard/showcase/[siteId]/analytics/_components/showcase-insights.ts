import { insightsLoader, weekdaySection, weeklySection, type InsightsConfig } from '@/components/admin/insights'
import { pageStats } from '@/components/admin/insights-pages/stats'
import type { T } from './shared'

/** The insights sheet for one Showcase: page views against the enquiries it received. `t` is 'controller.ecom'. */
export function showcaseInsights(t: T, siteId: string, tenantSlug: string): InsightsConfig {
  return {
    title: t('showcase.analytics.insights.title'),
    copy: {
      subject: t('showcase.analytics.insights.subject'),
      unit: t('showcase.analytics.insights.unit'),
      noun: t('showcase.analytics.insights.noun'),
      empty: t('showcase.analytics.insights.empty'),
    },
    load: insightsLoader(`/api/ecom/showcase/${siteId}/analytics/insights?tenant=${encodeURIComponent(tenantSlug)}`),
    stats: s => pageStats(s, { rate: { label: t('showcase.analytics.insights.rate'), of: 1, over: 0 } }),
    sections: [weekdaySection({ title: t('showcase.analytics.insights.byWeekday') }), weeklySection({ title: t('showcase.analytics.insights.weekly'), half: true })],
  }
}
