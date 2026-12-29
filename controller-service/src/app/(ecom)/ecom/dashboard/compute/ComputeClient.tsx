'use client'

import { useState, type ReactNode } from 'react'
import { useRouter } from 'next/navigation'
import { useLocale, useTranslations } from 'next-intl'
import { formatPlatformMoney } from '@/hooks/usePlatformMoney'
import { WidgetArea } from '@/components/admin/widgets/WidgetArea'
import { Segmented } from '../../_ui'
import { ComputeConfigurator, type ComputeChoice } from '../../_compute/ComputeConfigurator'
import { specSummary as summary } from '../../_compute/labels'
import { describeChange } from '@controller/lib/compute/changes'
import { presetOf, specKey } from '@/lib/compute/presets'
import { localMonthly, minorDigits, ownPlanPrice, type CountryPriceRule } from '@jeffi/pricing'
import { fmtIn } from '../_components/finance'
import { LIMITS } from '@/lib/compute/validate'
import type { ComputeSpec } from '@/lib/compute/spec'
import { useIndiaStore } from '@controller/components/ecom/StoreRegion'
import { usdText } from '@controller/lib/ecom/usd'
import { Card } from '../_components/Card'
import { primaryBtn } from '../../onboard/ui'
import { CountUp } from '../../_ui/motion'
import MoneyHero, { HeroLabel, HeroStat, HeroStats } from '../wallet/MoneyHero'
import Meter from '../billing/Meter'
import { PlanCouponLine } from '../../_ui/CouponBill'
import type { QuoteCoupon } from '@controller/lib/billing/coupon-preview'
type ComparisonRow = { group: string; label: string; scopeKey: string | null }

type ApplyMode = 'window' | 'now'
type Interval = 'monthly' | 'yearly'

const inr = (n: number) => formatPlatformMoney(n, { fractionDigits: 0 })

const STATUSES = ['pending', 'applying', 'failed', 'paused', 'scheduled']

/** Features gained/lost moving from one plan to another, from the comparison rows + feature matrix. */
function planDelta(from: string, to: string, matrix: Record<string, string[]>, rows: ComparisonRow[]): { gained: string[]; lost: string[] } {
  if (from === to) return { gained: [], lost: [] }
  const fromKeys = new Set(matrix[from] ?? [])
  const toKeys = new Set(matrix[to] ?? [])
  const gained: string[] = []
  const lost: string[] = []
  for (const row of rows) {
    if (!row.scopeKey) continue
    const inFrom = fromKeys.has(row.scopeKey)
    const inTo = toKeys.has(row.scopeKey)
    if (inTo && !inFrom) gained.push(row.label)
    else if (inFrom && !inTo) lost.push(row.label)
  }
  return { gained, lost }
}

export default function ComputeClient({
  tenantId,
  planSlug,
  billingInterval,
  current,
  change,
  priceInrMonth,
  paymentRequired,
  paused,
  plans,
  featureMatrix,
  comparisonRows,
  yearlyMonths,
  usdRate = null,
  own = null,
}: {
  tenantId: string
  planSlug: string
  billingInterval: Interval
  current: ComputeSpec
  change: { desired: ComputeSpec; status: string; error: string | null; applyMode: ApplyMode } | null
  /** What the running servers cost on the current plan, per month (plan fee and GST included). */
  priceInrMonth: number | null
  /** Mandatory store: plan changes go through its subscription. Optional: they apply now, unbilled. */
  paymentRequired: boolean
  paused: boolean
  plans: { slug: string; name: string }[]
  featureMatrix: Record<string, string[]>
  comparisonRows: ComparisonRow[]
  /** Months a yearly subscription bills (lib/billing/lines YEARLY_MULTIPLIER, which is server-only). */
  yearlyMonths: number
  /** Rupees to the dollar: abroad the new price also reads in dollars, as a guide. */
  usdRate?: number | null
  /** A store billed in its own currency: its version's rule and the running plan's price in its smallest unit. */
  own?: { rule: CountryPriceRule; priceMinor: number } | null
}) {
  const router = useRouter()
  const t = useTranslations('controller.ecom')
  const locale = useLocale()
  const india = useIndiaStore()
  const [choice, setChoice] = useState<ComputeChoice | null>(null)
  // What the plan's coupon gives back at the new price (server's numbers).
  const [coupon, setCoupon] = useState<QuoteCoupon | null>(null)
  const [nextPlan, setNextPlan] = useState<string>(planSlug)
  const [interval, setInterval] = useState<Interval>(billingInterval)
  const [applyMode, setApplyMode] = useState<ApplyMode>(change?.applyMode ?? 'window')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const busy = change?.status === 'applying'
  const next = choice?.spec ?? null
  const specChanged = !!next && specKey(next) !== specKey(current)
  const planChanged = nextPlan !== planSlug
  const intervalChanged = interval !== billingInterval
  const changed = specChanged || planChanged || intervalChanged
  const what = next && specChanged ? describeChange(current, next, applyMode) : null
  const delta = planChanged ? planDelta(planSlug, nextPlan, featureMatrix, comparisonRows) : { gained: [], lost: [] }
  const planName = (slug: string) => plans.find(p => p.slug === slug)?.name ?? slug
  // i18n-keys: controller.ecom.compute.status.*
  const statusLabel = (s: string) => (STATUSES.includes(s) ? t(`compute.status.${s}`) : s)
  // i18n-keys: controller.ecom.compute.interval.*
  const intervalWord = (i: Interval) => t(`compute.interval.${i}`)
  const bold = (chunks: ReactNode) => <span className="font-medium text-foreground">{chunks}</span>
  const boldCap = (chunks: ReactNode) => <span className="font-medium capitalize text-foreground">{chunks}</span>
  const label = 'text-xs font-semibold text-foreground-muted'
  // The configurator prices what is picked; compare it with what runs.
  const total = choice?.total ? Math.round(choice.total.total) : null
  const dearer = total != null && priceInrMonth != null ? total - Math.round(priceInrMonth) : null
  // Billed in its own currency: a pick is priced as its bill would price it (the size's own price first), never added to rupees.
  const unit = own ? 10 ** minorDigits(own.rule.currency) : 100
  const inOwn = (n: number) => fmtIn(n, own?.rule.currency, locale)
  const heroOwn = own ? own.priceMinor / unit : null
  const sizeOf = (s: ComputeSpec | null) => {
    try {
      return s ? presetOf(s) : 'custom'
    } catch {
      return 'custom'
    }
  }
  const pickSize = sizeOf(next)
  const ownTotal = own && total != null ? (pickSize !== 'custom' && ownPlanPrice(own.rule, nextPlan, pickSize)) || localMonthly(own.rule, total) : null
  const ownDearer = ownTotal != null && heroOwn != null ? Math.round((ownTotal - heroOwn) * unit) / unit : null
  const diff = ownDearer ?? dearer
  const storefront = next?.services.storefront

  // A plan or billing change goes through the subscription (/api/ecom/plan); a resize on the same plan is a compute change.
  async function apply() {
    if (!next) return
    setSaving(true)
    setError(null)
    const viaPlan = planChanged || intervalChanged
    const r = await fetch(viaPlan ? '/api/ecom/plan' : '/api/ecom/compute', {
      method: viaPlan ? 'POST' : 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(viaPlan ? { tenantId, planSlug: nextPlan, spec: next, billingInterval: interval, applyMode } : { tenantId, spec: next, applyMode }),
    }).catch(() => null)
    const d = await r?.json().catch(() => null)
    setSaving(false)
    if (!r?.ok) return setError(d?.error || t('compute.saveFailed'))
    if (d?.checkoutUrl) return void (window.location.href = d.checkoutUrl)
    router.refresh()
  }

  return (
    <div className="space-y-6 max-md:space-y-4">
      <WidgetArea area="portal.compute.summary" kind="blocks" cols={1} className="max-md:space-y-4">
        <MoneyHero key="running">
          <HeroLabel as="h2">{t('compute.running')}</HeroLabel>
          <div className="mt-3 font-display text-3xl font-black [overflow-wrap:anywhere]">{planName(planSlug)}</div>
          <p className="mt-1 break-words text-sm opacity-75">{summary(t, current)}</p>
          <HeroStats>
            <HeroStat label={t('compute.row.billing')}>
              <span className="font-sans text-base font-semibold capitalize">{intervalWord(billingInterval)}</span>
            </HeroStat>
            {priceInrMonth != null && (
              <HeroStat label={t('compute.row.cost')}>
                <span className="font-sans text-base font-semibold">
                  {billingInterval === 'yearly'
                    ? india
                      ? t('compute.cost.withYearly', { price: inr(priceInrMonth), yearly: inr(priceInrMonth * yearlyMonths) })
                      : heroOwn != null
                        ? t('compute.cost.withYearlyAbroad', { price: inOwn(heroOwn), yearly: inOwn((own!.priceMinor * yearlyMonths) / unit) })
                        : t('compute.cost.withYearlyAbroad', { price: inr(priceInrMonth), yearly: inr(priceInrMonth * yearlyMonths) })
                    : india
                      ? t('compute.cost.monthly', { price: inr(priceInrMonth) })
                      : t('billing.priceMonth', { amount: heroOwn != null ? inOwn(heroOwn) : inr(priceInrMonth) })}
                </span>
              </HeroStat>
            )}
          </HeroStats>
          {change && (
            <p className="mt-4 text-sm [overflow-wrap:anywhere]">
              <span className="opacity-75">{t('compute.row.change')}: </span>
              <span className={change.status === 'failed' ? 'org-rose org-burgundy-text rounded px-1.5' : undefined}>
                {statusLabel(change.status)}: {summary(t, change.desired)}
                {change.error ? ` (${change.error})` : ''}
              </span>
            </p>
          )}
        </MoneyHero>
      </WidgetArea>

      <Card title={t('compute.changeTitle')}>
        {paused ? (
          <p className="text-sm text-foreground-secondary">{t('compute.paused')}</p>
        ) : busy ? (
          <p className="text-sm text-foreground-secondary">{t('compute.busy')}</p>
        ) : (
          <div className="space-y-6 max-md:space-y-4">
            <ComputeConfigurator
              planSlug={nextPlan}
              onPlanChange={setNextPlan}
              value={choice?.spec ?? change?.desired ?? current}
              onChange={setChoice}
              current={current}
              coupon={{ interval, tenantId, onCoupon: setCoupon }}
            />
            {next && storefront && (
              <div data-card="" className="grid gap-6 max-md:gap-4 rounded-2xl max-md:rounded-xl border border-border-default bg-surface p-5 max-md:p-4 sm:grid-cols-2">
                {total != null && (
                  <div aria-live="polite" className="min-w-0">
                    <p className={label}>{t('compute.live.title')}</p>
                    <p className="org-burgundy-text mt-2 font-display text-3xl font-black tabular-nums [overflow-wrap:anywhere] min-[400px]:text-4xl">{ownTotal != null ? <bdi>{inOwn(ownTotal)}</bdi> : <CountUp value={total} format="inr" duration={0.6} />}</p>
                    <p className="text-xs text-foreground-muted">
                      {india ? t('compute.live.perMonth') : t('compute.live.perMonthAbroad')}
                      {interval === 'yearly' && ` · ${t('compute.live.yearly', { price: ownTotal != null ? inOwn((Math.round(ownTotal * unit) * yearlyMonths) / unit) : inr(total * yearlyMonths) })}`}
                      {ownTotal == null && !india && !!usdRate && ` · ${t('pricing.usd.approx', { amount: usdText(total, usdRate, locale) })}`}
                    </p>
                    {diff != null && (
                      <p className={`mt-2 text-sm font-medium ${diff > 0 ? 'org-burgundy-text' : 'org-sage-text'}`}>
                        {diff === 0 ? t('compute.live.same') : t(diff > 0 ? 'compute.live.more' : 'compute.live.less', { amount: ownDearer != null ? inOwn(Math.abs(ownDearer)) : inr(Math.abs(diff)) })}
                      </p>
                    )}
                    <PlanCouponLine coupon={coupon} className="mt-2 text-foreground-secondary" />
                  </div>
                )}
                <div className="min-w-0 space-y-3">
                  <p className={label}>{t('compute.spec.title')}</p>
                  {next.node.placement === 'dedicated' && <Meter label={t('compute.row.servers')} detail={`${next.node.count} / ${LIMITS.maxNodes}`} pct={(next.node.count / LIMITS.maxNodes) * 100} />}
                  <Meter label={`${t('compute.service.storefront')} · ${t('compute.col.copies')}`} detail={`${[...new Set([storefront.replicas, storefront.maxReplicas])].join('–')} / ${LIMITS.maxReplicas}`} pct={(storefront.maxReplicas / LIMITS.maxReplicas) * 100} />
                  {next.db.mode !== 'shared' && <Meter label={t('compute.database')} detail={`${next.db.storageGb} / ${LIMITS.maxStorageGb} GB`} pct={(next.db.storageGb / LIMITS.maxStorageGb) * 100} />}
                </div>
              </div>
            )}
            <div>
              <div className="mb-1 text-sm font-medium text-foreground">{t('compute.row.billing')}</div>
              <Segmented<Interval>
                ariaLabel={t('compute.billing.label')}
                size="sm"
                wrap="fill"
                value={interval}
                onChange={setInterval}
                options={[{ value: 'monthly', label: t('compute.billing.monthly') }, { value: 'yearly', label: t('compute.billing.yearly'), ...(yearlyMonths < 12 ? { count: t('pricing.book.saveMonths', { count: 12 - yearlyMonths }) } : {}) }]}
              />
            </div>

            {changed && (
              <div className="space-y-3 rounded-2xl max-md:rounded-xl border border-border-default p-4">
                <p className="text-sm font-medium text-foreground">{t('compute.diff.title')}</p>
                {planChanged && (
                  <div className="text-sm text-foreground-secondary">
                    {t.rich('compute.diff.plan', { from: planName(planSlug), to: planName(nextPlan), b: bold })}
                  </div>
                )}
                {intervalChanged && (
                  <div className="text-sm text-foreground-secondary">
                    {t.rich('compute.diff.billing', { from: intervalWord(billingInterval), to: intervalWord(interval), b: boldCap })}
                  </div>
                )}
                {delta.gained.length > 0 && (
                  <div>
                    <p className="text-xs font-semibold text-foreground-muted">{t('compute.diff.gained')}</p>
                    <ul className="mt-1 list-disc space-y-0.5 ps-5 text-sm text-foreground-secondary">
                      {delta.gained.map(f => <li key={`g:${f}`}>{f}</li>)}
                    </ul>
                  </div>
                )}
                {delta.lost.length > 0 && (
                  <div>
                    <p className="text-xs font-semibold text-foreground-muted">{t('compute.diff.lost')}</p>
                    <ul className="mt-1 list-disc space-y-0.5 ps-5 text-sm text-foreground-secondary">
                      {delta.lost.map(f => <li key={`l:${f}`}>{f}</li>)}
                    </ul>
                  </div>
                )}
                {what?.notes.length ? (
                  <ul className="list-disc space-y-1 ps-5 text-sm text-foreground-secondary">
                    {what.notes.map(n => <li key={n}>{n}</li>)}
                  </ul>
                ) : null}
                {what?.classChange && (
                  <Segmented
                    ariaLabel={t('compute.when.label')}
                    wrap="fill"
                    options={[
                      { value: 'window', label: t('compute.when.window') },
                      { value: 'now', label: t('compute.when.now') },
                    ]}
                    value={applyMode}
                    onChange={setApplyMode}
                  />
                )}
                <p className="text-xs text-foreground-muted">
                  {paymentRequired ? t('compute.note.billed') : t('compute.note.applied')}{' '}
                  {what?.classChange && applyMode !== 'now' ? t('compute.note.serverWindow') : t('compute.note.serverNow')}
                </p>
              </div>
            )}

            {error && <p className="org-burgundy-text break-words text-sm">{error}</p>}
            <button
              type="button"
              disabled={!changed || !choice?.valid || saving}
              onClick={apply}
              className={primaryBtn}
            >
              {saving ? t('compute.saving') : t('compute.apply')}
            </button>
          </div>
        )}
      </Card>
    </div>
  )
}
