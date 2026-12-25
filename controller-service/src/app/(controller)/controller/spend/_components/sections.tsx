import { useTranslations } from 'next-intl'
import { getTranslations } from 'next-intl/server'
import { EmptyState, ErrorState } from '@/components/admin/kit/states'
import type { Period } from '@/lib/overview/period'
import { WidgetArea } from '@/components/admin/widgets/WidgetArea'
import { SPEND_GAP_CATEGORIES, type SpendCategory } from '@controller/lib/overviews/tenant-spend-types'
import { filterSpendRows, isSpendCategory, spendTotals, tenantSpendView, type SpendFilters as Filters } from '@controller/lib/overviews/tenant-spend-view'
import { getTenantSpend } from './data'
import { categoryText } from './palette'
import SpendFilters from './SpendFilters'
import SpendTable from './SpendTable'
import {
  AiCapabilityCard,
  AiFeaturesCard,
  GapsCard,
  ItemsCard,
  SelfHostedCard,
  ServiceBarsCard,
  SharedSpendCard,
  SpendHero,
  SpendMixCard,
  SpendTrendCard,
  SplitCard,
  StoreDbsNote,
  StoreKpis,
} from './SpendCards'

const load = (period: Period) =>
  getTenantSpend(period.from, period.to).catch(err => {
    console.error('[controller spend] failed:', err)
    return null
  })

function Failed() {
  const t = useTranslations('controller.console')
  return <ErrorState title={t('overview.sectionError.title')} body={t('overview.sectionError.body')} />
}

/** The list: headline and mix, the filters, a row per store, what no store explains and what is not counted yet. */
export async function SpendListSection({ period, filters }: { period: Period; filters: Filters }) {
  const s = await load(period)
  if (!s) return <Failed />
  const totals = spendTotals(s)
  const category = isSpendCategory(filters.category) ? filters.category : null
  return (
    <>
      <WidgetArea area="console.spend.list.hero" kind="blocks" cols={2} className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <SpendHero key="spend" totals={totals} />
        <SpendMixCard key="mix" totals={totals} />
      </WidgetArea>
      <SpendFilters />
      <SpendTable rows={filterSpendRows(s.tenants, filters)} category={category} />
      <StoreDbsNote dbs={s.store_dbs} />
      <WidgetArea area="console.spend.list.shared" kind="blocks" cols={3} className="grid grid-cols-1 gap-4 xl:grid-cols-3">
        <SharedSpendCard key="shared" items={s.shared} margins={s.margins} className="xl:col-span-2" />
        <GapsCard key="gaps" />
      </WidgetArea>
    </>
  )
}

/** Why a category may be missing or short for this store: the gap, and its own courier account. */
// i18n-keys: controller.console.spend.gaps.*
function GapNote({ category, ownCourier }: { category: SpendCategory; ownCourier: boolean }) {
  const t = useTranslations('controller.console')
  return (
    <div className="rounded-xl border border-border-default bg-surface-secondary px-4 py-3 text-xs text-foreground-muted">
      <span className="font-medium text-foreground">{t('spend.gapNote', { category: categoryText(t, category) })}</span> {t(`spend.gaps.${category}`)}
      {category === 'delivery' && ownCourier && ` ${t('spend.ownCourier')}`}
    </div>
  )
}

/** One store's spend: all of it (overview) or one category's tab. */
export async function StoreSpendSection({ period, id, category, ownCourier }: { period: Period; id: string; category: SpendCategory | null; ownCourier: boolean }) {
  const s = await load(period)
  if (!s) return <Failed />
  const t = await getTranslations('controller.console')
  const v = tenantSpendView(s, id, category)
  const gap = category && SPEND_GAP_CATEGORIES.includes(category) ? <GapNote category={category} ownCourier={ownCourier} /> : null
  if (category && v.items.length === 0)
    return (
      <>
        {gap}
        <EmptyState
          title={t('spend.empty.title', { category: categoryText(t, category) })}
          body={SPEND_GAP_CATEGORIES.includes(category) ? t('spend.empty.gapBody') : t('spend.empty.body')}
        />
      </>
    )
  const ai = !category || category === 'ai'
  return (
    <>
      {gap}
      <StoreKpis v={v} />
      <WidgetArea area="console.spend.store.trend" kind="blocks" cols={3} className="grid grid-cols-1 gap-4 xl:grid-cols-3">
        <SpendTrendCard key="trend" v={v} className="xl:col-span-2" />
        <SplitCard key="split" v={v} />
      </WidgetArea>
      <WidgetArea area="console.spend.store.items" kind="blocks" cols={3} className="grid grid-cols-1 gap-4 xl:grid-cols-3">
        <ItemsCard key="items" v={v} margins={s.margins} className="xl:col-span-2" />
        <ServiceBarsCard key="services" v={v} />
      </WidgetArea>
      {ai && (v.byCapability.length > 0 || v.features.length > 0 || v.selfHosted.length > 0) && (
        <WidgetArea area="console.spend.store.ai" kind="blocks" cols={3} className="grid grid-cols-1 gap-4 xl:grid-cols-3">
          {category === 'ai' && <AiCapabilityCard key="capability" v={v} />}
          <AiFeaturesCard key="features" v={v} />
          <SelfHostedCard key="self_hosted" v={v} />
        </WidgetArea>
      )}
      {ai && <StoreDbsNote dbs={s.store_dbs} />}
      {!category && (
        <WidgetArea area="console.spend.store.gaps" kind="blocks" cols={1}>
          <GapsCard key="gaps" />
        </WidgetArea>
      )}
    </>
  )
}
