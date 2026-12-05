'use client'

import { useState, type ReactNode } from 'react'
import { useRouter } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { Segmented } from '../../_ui'
import { ComputeConfigurator, type ComputeChoice } from '../../_compute/ComputeConfigurator'
import { specSummary as summary } from '../../_compute/labels'
import { describeChange } from '@controller/lib/compute/changes'
import { specKey } from '@/lib/compute/presets'
import type { ComputeSpec } from '@/lib/compute/spec'
import { Card, Row } from '../_components/Card'
import { primaryBtn } from '../../onboard/ui'
type ComparisonRow = { group: string; label: string; scopeKey: string | null }

type ApplyMode = 'window' | 'now'
type Interval = 'monthly' | 'yearly'

const inr = (n: number) => `₹${Math.round(n).toLocaleString('en-IN')}`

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
}) {
  const router = useRouter()
  const t = useTranslations('controller.ecom')
  const [choice, setChoice] = useState<ComputeChoice | null>(null)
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
    <div className="space-y-6">
      <Card title={t('compute.running')}>
        <div className="space-y-2">
          <Row label={t('compute.row.plan')} value={planName(planSlug)} />
          <Row label={t('compute.row.servers')} value={summary(t, current)} />
          <Row label={t('compute.row.billing')} value={<span className="capitalize">{intervalWord(billingInterval)}</span>} />
          {priceInrMonth != null && (
            <Row
              label={t('compute.row.cost')}
              value={
                billingInterval === 'yearly'
                  ? t('compute.cost.withYearly', { price: inr(priceInrMonth), yearly: inr(priceInrMonth * 10) })
                  : t('compute.cost.monthly', { price: inr(priceInrMonth) })
              }
            />
          )}
          {change && (
            <Row
              label={t('compute.row.change')}
              value={
                <span className={change.status === 'failed' ? 'text-red-600 dark:text-red-400' : undefined}>
                  {statusLabel(change.status)}: {summary(t, change.desired)}
                  {change.error ? ` (${change.error})` : ''}
                </span>
              }
            />
          )}
        </div>
      </Card>

      <Card title={t('compute.changeTitle')}>
        {paused ? (
          <p className="text-sm text-foreground-secondary">{t('compute.paused')}</p>
        ) : busy ? (
          <p className="text-sm text-foreground-secondary">{t('compute.busy')}</p>
        ) : (
          <div className="space-y-6">
            <ComputeConfigurator
              planSlug={nextPlan}
              onPlanChange={setNextPlan}
              value={choice?.spec ?? change?.desired ?? current}
              onChange={setChoice}
              current={current}
            />
            <div>
              <div className="mb-1 text-sm font-medium text-foreground">{t('compute.row.billing')}</div>
              <Segmented<Interval>
                ariaLabel={t('compute.billing.label')}
                size="sm"
                value={interval}
                onChange={setInterval}
                options={[{ value: 'monthly', label: t('compute.billing.monthly') }, { value: 'yearly', label: t('compute.billing.yearly'), count: t('compute.billing.save') }]}
              />
            </div>

            {changed && (
              <div className="space-y-3 rounded-xl border border-border-default p-4">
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
                    <p className="text-xs font-semibold uppercase tracking-widest text-foreground-muted">{t('compute.diff.gained')}</p>
                    <ul className="mt-1 list-disc space-y-0.5 pl-5 text-sm text-foreground-secondary">
                      {delta.gained.map(f => <li key={`g:${f}`}>{f}</li>)}
                    </ul>
                  </div>
                )}
                {delta.lost.length > 0 && (
                  <div>
                    <p className="text-xs font-semibold uppercase tracking-widest text-foreground-muted">{t('compute.diff.lost')}</p>
                    <ul className="mt-1 list-disc space-y-0.5 pl-5 text-sm text-foreground-secondary">
                      {delta.lost.map(f => <li key={`l:${f}`}>{f}</li>)}
                    </ul>
                  </div>
                )}
                {what?.notes.length ? (
                  <ul className="list-disc space-y-1 pl-5 text-sm text-foreground-secondary">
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

            {error && <p className="text-sm text-red-600 dark:text-red-400">{error}</p>}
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
