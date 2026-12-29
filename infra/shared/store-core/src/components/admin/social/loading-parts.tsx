'use client'

import { useTranslations } from 'next-intl'
import { LoadingKpis, LoadingSection, LoadingTable, Sk } from '@/components/admin/kit/skeleton'
import { useStoreConfig } from '@/contexts/StoreConfigContext'
import { WEEKDAYS, postsWeek } from './shared'

/** Stacked post or comment cards while a tab's list loads. */
export function CardsLoading({ count = 4 }: { count?: number }) {
  return (
    <div className="space-y-2">
      {Array.from({ length: count }).map((_, i) => (
        <Sk key={i} className="h-20 w-full rounded-lg" />
      ))}
    </div>
  )
}

/** The month grid with its weekday headings while the month's posts load; stacked rows on phones. */
export function CalendarGridLoading() {
  const t = useTranslations('admin.marketing')
  const week = postsWeek(useStoreConfig().region)
  return (
    <>
      <div className="md:hidden">
        <CardsLoading />
      </div>
      <div className="overflow-x-auto max-md:hidden">
        <div className="grid grid-cols-7 border-s border-t border-border-default sm:min-w-[700px]">
          {week.map(d => (
            <div key={d} className="min-w-0 border-b border-e border-border-default bg-surface-secondary px-1 py-1 text-center text-xs text-foreground-muted sm:px-2 sm:text-start">
              {/* i18n-keys: admin.marketing.socialPosts.weekdays.* */}
              {t(`socialPosts.weekdays.${WEEKDAYS[d]}`)}
            </div>
          ))}
          {Array.from({ length: 35 }).map((_, i) => (
            <div key={i} className="min-h-[52px] border-b border-e border-border-default p-1 sm:min-h-[92px]">
              <Sk className="h-3 w-4" />
            </div>
          ))}
        </div>
      </div>
    </>
  )
}

/** The Insights tab body while its metrics load. */
export function InsightsLoading() {
  const t = useTranslations('admin.marketing')
  const posts = t('socialPosts.insights.posts')
  const impressions = t('socialPosts.insights.impressions')
  const reach = t('socialPosts.insights.reach')
  const engagement = t('socialPosts.insights.engagement')
  const clicks = t('socialPosts.insights.clicks')
  const orders = t('socialPosts.insights.orders')
  const revenue = t('socialPosts.insights.revenue')
  const byNetwork = [posts, impressions, reach, engagement, clicks]
  const top = [impressions, engagement, clicks, orders, revenue]
  return (
    <>
      <LoadingKpis labels={[posts, impressions, reach, engagement, clicks, revenue]} />
      <LoadingSection title={t('socialPosts.insights.byNetwork')}>
        <LoadingTable columns={[t('socialPosts.insights.network'), ...byNetwork]} numeric={byNetwork} rows={4} bare />
      </LoadingSection>
      <LoadingSection title={t('socialPosts.insights.topPosts')}>
        <LoadingTable columns={[t('socialPosts.insights.post'), ...top]} numeric={top} rows={5} bare />
      </LoadingSection>
    </>
  )
}
