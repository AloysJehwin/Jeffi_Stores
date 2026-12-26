import { useTranslations } from 'next-intl'
import { DashCard, DeltaChip, MetricList } from '@/components/admin/dashboard'
import { DonutSplit, TrendChart, type SeriesDef } from '@/components/admin/kit/charts'
import { rs, rsCompact } from '@/components/admin/kit/format'
import type { HomeRevenue, RevenueGroup } from '@controller/lib/overviews/controller-home'
import { GROUP_COLOR, GROUP_LABEL, SERIES_COLORS, asPct } from './palette'
import RevenueCompare from './RevenueCompare'
import { SectionLink } from './SectionLink'
import type { Translate } from '@controller/components/controller/infrastructure/format'

const GROUPS: RevenueGroup[] = ['subscriptions', 'usage', 'commission']

const STREAM_KEY: Record<string, string> = {
  store_plan: 'storePlan',
  showcase_site: 'showcaseSite',
  messaging_addon: 'messagingAddon',
  ad_free: 'adFree',
  showcase_multilingual: 'showcaseMultilingual',
  other_subscription: 'otherSubscription',
  messaging: 'messaging',
  documents: 'documents',
  ai: 'ai',
  servers: 'servers',
  domains: 'domains',
  site_design: 'siteDesign',
  commission: 'commission',
}

// i18n-keys: controller.console.overview.streams.*
// i18n-keys: controller.console.overview.revenueGroup.*
const streamText = (t: Translate, s: HomeRevenue['streams'][number]) => (STREAM_KEY[s.stream] ? t(`overview.streams.${STREAM_KEY[s.stream]}`) : s.label)
const groupText = (t: Translate, g: RevenueGroup) => (t.has(`overview.revenueGroup.${g}`) ? t(`overview.revenueGroup.${g}`) : GROUP_LABEL[g])

/** Revenue billed in the period against the previous one, with the subscriptions / usage / commission split. */
export function RevenueTrendCard({ revenue, className = '' }: { revenue: HomeRevenue; className?: string }) {
  const t = useTranslations('controller.console')
  const { total, groups, series, bucket } = revenue
  return (
    <DashCard className={className} title={t('overview.cards.platformRevenue')} hint={t('overview.revenue.hint')} action={<SectionLink href="/billing" label={t('nav.billing')} />}>
      <p className="text-[32px] font-semibold leading-10 tracking-tight tabular-nums text-foreground sm:text-[40px] sm:leading-[48px]">{rs(total.cur)}</p>
      <p className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] text-foreground-muted">
        <DeltaChip value={asPct(total.delta)} />
        <span>{t('overview.revenue.vsPrevious', { amount: rs(total.prev) })}</span>
      </p>
      <ul className="mt-3 flex flex-wrap gap-x-5 gap-y-1.5 text-xs" aria-label={t('overview.revenue.byGroup')}>
        {GROUPS.map(g => (
          <li key={g} className="flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 shrink-0 rounded-sm" style={{ background: GROUP_COLOR[g] }} />
            <span className="text-foreground-muted">{groupText(t, g)}</span>
            <span className="font-semibold tabular-nums text-foreground">{rs(groups[g].cur)}</span>
          </li>
        ))}
      </ul>
      <div className="mt-3">
        <RevenueCompare series={series} bucket={bucket} />
      </div>
    </DashCard>
  )
}

/** Each stream's share and its change. */
export function RevenueStreamsCard({ revenue }: { revenue: HomeRevenue }) {
  const t = useTranslations('controller.console')
  const live = revenue.streams.filter(s => s.cur > 0)
  return (
    <DashCard className="h-full" title={t('overview.cards.revenueByStream')} hint={t('overview.thisPeriod')} action={<SectionLink href="/pricing" label={t('nav.pricing')} />}>
      {revenue.streams.length === 0 ? (
        <p className="py-8 text-center text-xs text-foreground-muted">{t('overview.nothingBilled')}</p>
      ) : (
        <>
          {live.length > 0 && (
            <DonutSplit size={120} centerValue={rsCompact(revenue.total.cur)} centerLabel={t('overview.revenue.billed')} segments={live.map((s, i) => ({ label: streamText(t, s), value: s.cur, color: SERIES_COLORS[i % SERIES_COLORS.length] }))} />
          )}
          <MetricList
            className="mt-3"
            metrics={revenue.streams.map(s => ({ label: streamText(t, s), hint: groupText(t, s.group), value: rs(s.cur), delta: asPct(s.delta) }))}
          />
        </>
      )}
    </DashCard>
  )
}

const walletSeries = (t: Translate): SeriesDef[] => [
  { key: 'topups', label: t('overview.wallet.topups'), color: GROUP_COLOR.subscriptions, kind: 'bar', axis: 'money', on: true },
  { key: 'spend', label: t('overview.wallet.spend'), color: GROUP_COLOR.usage, kind: 'line', axis: 'money', on: true },
]

/** What stores loaded into their wallets against what they used. */
export function WalletFlowCard({ revenue }: { revenue: HomeRevenue }) {
  const t = useTranslations('controller.console')
  const w = revenue.wallet
  return (
    <DashCard className="h-full" title={t('overview.cards.walletVsSpend')} hint={t('overview.wallet.hint', { count: w.topup_count, balance: rs(w.balance) })} action={<SectionLink href="/billing" label={t('nav.billing')} />}>
      <dl className="mb-3 grid grid-cols-2 gap-3">
        {(
          [
            [t('overview.wallet.topups'), w.topups],
            [t('overview.wallet.spend'), w.spend],
          ] as const
        ).map(([label, v]) => (
          <div key={label} className="min-w-0">
            <dt className="text-[11px] text-foreground-muted">{label}</dt>
            <dd className="flex flex-wrap items-center gap-1.5">
              <span className="text-lg font-semibold tabular-nums text-foreground">{rs(v.cur)}</span>
              <DeltaChip value={asPct(v.delta)} />
            </dd>
          </div>
        ))}
      </dl>
      <TrendChart
        height={170}
        bucket={revenue.bucket}
        series={walletSeries(t)}
        ariaLabel={t('overview.wallet.chart')}
        points={w.series.map(p => ({ label: p.bucket, topups: p.topups, spend: p.spend }))}
      />
    </DashCard>
  )
}
