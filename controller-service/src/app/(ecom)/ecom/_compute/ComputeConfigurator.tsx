'use client'

import { useEffect, useId, useMemo, useRef, useState, type ReactNode } from 'react'
import { useTranslations } from 'next-intl'
import { Store } from 'lucide-react'
import AdminSelect from '@/components/admin/AdminSelect'
import { formatPlatformMoney } from '@/hooks/usePlatformMoney'
import { ChoiceCards, Segmented, fieldCls } from '../_ui'
import { fieldRow } from '../onboard/ui'
import { BASIC_DB_CLASSES, DEDICATED_PRESETS, PRESET_DB_CLASS, TRAFFIC_BANDS, presetOf, presetSpec, recommendedPresetKey, specKey, withDedicatedDb, withHighAvailability } from '@/lib/compute/presets'
import { linesInclGst, monthlyTotal, quoteSpec, type Quote } from '@controller/lib/compute/pricing'
import { chargedMonthInr, planSizes, sizeSpec } from '@controller/lib/region/plan-price-book'
import { LIMITS, fitOf, fittingServers, nodeTier, planCompatibilityError, serverFitErrors, validateSpec, type Fit, type Validation } from '@/lib/compute/validate'
import { activeServices, cloneSpec, type Catalog, type ComputeSpec, type PodSize, type PresetKey, type ServiceName } from '@/lib/compute/spec'
import { useIndiaStore } from '@controller/components/ecom/StoreRegion'
import { ConfiguratorLoading } from './ConfiguratorLoading'
import { dbSize, plainQuoteLine, presetLabel } from './labels'
import { EmptyState } from '../dashboard/_components/EmptyState'
import type { QuoteCoupon } from '@controller/lib/billing/coupon-preview'
import { listPrice } from '@controller/lib/region/list-price'
import ListPrice from '../_ui/ListPrice'

export interface ComputePlan {
  slug: string
  name: string
  monthlyPriceInr: number
  /** False for a retired plan (Starter): offered only to a store already on it. */
  active?: boolean
  defaultPreset: PresetKey | null
  minPlacement: 'pool' | 'dedicated'
  advanced: boolean
  minPreset?: PresetKey
  infraMargin?: number
  /** The margin with the database on RDS; unset uses infraMargin. */
  rdsMargin?: number
}

export interface ComputeChoice {
  spec: ComputeSpec
  quote: Quote | null
  total: ReturnType<typeof monthlyTotal> | null
  valid: boolean
  preset: PresetKey | 'custom'
  planSlug: string
  visitorsPerMonth: number
}

type DbMode = 'node' | 'dedicated'

const SIZE_KEY: Record<PodSize, string> = { S: 'small', M: 'medium', L: 'large' }
const SIZE_COLUMNS: Record<number, string> = { 1: 'grid-cols-1', 2: 'grid-cols-1 sm:grid-cols-2', 3: 'grid-cols-1 sm:grid-cols-2 xl:grid-cols-3', 4: 'grid-cols-1 sm:grid-cols-2 xl:grid-cols-4' }

const inr = (n: number) => formatPlatformMoney(n, { fractionDigits: 0 })
const fmtVisitors = (n: number) => n >= 1_000_000 ? `${n / 1_000_000}M` : n >= 1_000 ? `${n / 1_000}k` : `${n}`
const numberCls = `w-full rounded-xl border bg-surface px-3 py-2 max-md:h-control text-sm text-foreground ${fieldCls}`
const checkRowCls = 'flex cursor-pointer items-start gap-3 rounded-xl border border-border-default bg-surface p-4 text-sm text-foreground transition-colors hover:bg-surface-secondary'
const checkCls = 'mt-0.5 h-4 w-4 shrink-0 rounded accent-accent-600'
const range = (from: number, to: number) => Array.from({ length: Math.max(0, to - from + 1) }, (_, i) => from + i)
const gb = (mib: number | null) => Math.round((mib ?? 0) / 1024)
const servers = (count: number, type: string) => `${count > 1 ? `${count} × ` : ''}${type}`
const SERVICES_GRID = 'sm:grid-cols-[minmax(0,1.3fr)_repeat(3,minmax(0,1fr))]'

const dbModeOf = (s: ComputeSpec): DbMode => (s.db.mode === 'dedicated' ? 'dedicated' : 'node')
/** High availability: a second server, plus a standby database when it is on RDS. */
const haOf = (s: ComputeSpec) => s.node.count > 1 && (s.db.mode !== 'dedicated' || s.db.multiAz)

/** A size card's spec with the chosen database and high availability (Basic: its database only). A disk never shrinks, so a running store keeps a bigger one. */
function shapeOf(k: PresetKey, mode: DbMode, ha: boolean, current?: ComputeSpec | null): ComputeSpec {
  const sized = k !== 'basic' && k !== 'shared'
  let s = presetSpec(k)
  if (k !== 'shared' && mode === 'dedicated') s = withDedicatedDb(s, k)
  if (sized && ha) s = withHighAvailability(s)
  if (current && current.db.mode === s.db.mode && current.db.storageGb > s.db.storageGb) s.db.storageGb = current.db.storageGb
  if (k === 'basic' && s.db.mode === 'dedicated' && current?.db.mode === 'dedicated' && BASIC_DB_CLASSES.includes(current.db.class ?? '')) s.db.class = current.db.class
  return s
}

interface ComputeOption<T extends string | number> {
  value: T
  label: string
  hint?: string
  disabled?: boolean
}

/** AdminSelect (themed by ecom.css) over numeric or string values, with a hint and a disabled state per option. */
function ComputeSelect<T extends string | number>({ id, label, labelCls = '', value, options, onChange }: {
  id: string
  label: string
  labelCls?: string
  value: T
  options: ComputeOption<T>[]
  onChange: (v: T) => void
}) {
  return (
    <div className="min-w-0">
      <label htmlFor={id} className={`mb-1 block text-xs text-foreground-secondary ${labelCls}`}>{label}</label>
      <AdminSelect
        id={id}
        sm
        value={String(value)}
        options={options.map(o => ({ value: String(o.value), label: o.label, hint: o.hint, disabled: o.disabled }))}
        onChange={v => {
          const o = options.find(x => String(x.value) === v)
          if (o) onChange(o.value)
        }}
      />
    </div>
  )
}

/**
 * Picks a plan and server size for a store. Owners pick a plan card (price shown "from" the plan's floor),
 * then a traffic estimate on non-basic plans, which drives a recommended size. Customise exposes every knob.
 */
export function ComputeConfigurator({
  planSlug,
  value,
  onChange,
  current,
  planFeeInr,
  onPlanChange,
  india: indiaGiven,
  coupon,
}: {
  planSlug: string
  value: ComputeSpec | null
  onChange: (choice: ComputeChoice) => void
  /** The running spec, when resizing an existing store (storage can only grow). */
  current?: ComputeSpec | null
  /** The plan fee in the totals; defaults to the chosen plan's monthly fee (onboarding passes its yearly-billing equivalent). */
  planFeeInr?: number
  /** Caller controls planSlug (onboard switches the plan here instead of a separate step). */
  onPlanChange?: (slug: string) => void
  /** False for a store abroad: the same prices without a word on GST. Unset: as the console's store. */
  india?: boolean
  /** The owner's coupons on the server's price (sign-up: interval and add-ons; plan change: tenantId); `version` asks again. */
  coupon?: { interval: 'monthly' | 'yearly'; addons?: readonly string[]; tenantId?: string; version?: number; onCoupon: (c: QuoteCoupon | null) => void }
}) {
  const t = useTranslations('controller.ecom')
  const indiaConsole = useIndiaStore()
  const india = indiaGiven ?? indiaConsole
  // i18n-keys: controller.ecom.compute.service.*
  const serviceLabel = (k: ServiceName) => t(`compute.service.${k}`)
  // i18n-keys: controller.ecom.compute.podSize.*
  const sizeLabel = (z: PodSize) => t(`compute.podSize.${SIZE_KEY[z]}`)
  // i18n-keys: controller.ecom.compute.preset.*
  const presetBlurb = (k: PresetKey) => t(`compute.preset.${k}.blurb`)
  const perMonth = (n: number) => t('compute.perMonth', { price: inr(n) })
  const small = (chunks: ReactNode) => <span className="text-xs font-normal text-foreground-muted">{chunks}</span>
  const [catalog, setCatalog] = useState<Catalog | null>(null)
  const [plans, setPlans] = useState<ComputePlan[]>([])
  const [loadFailed, setLoadFailed] = useState(false)
  const [custom, setCustom] = useState(false)
  // true: the check itself failed with no message from the server.
  const [capacityError, setCapacityError] = useState<string | true | null>(null)
  const [visitorIdx, setVisitorIdx] = useState(2) // 5k default
  // A server change made so a choice fits, with the spec before it.
  const [notice, setNotice] = useState<{ text: string; undo: ComputeSpec } | null>(null)
  const uid = useId()
  // The plan the spec was last set for: a different one starts again from its default size.
  const shapedFor = useRef<string | null>(null)

  useEffect(() => {
    fetch('/api/ecom/compute/catalog')
      .then(r => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
      .then(d => {
        setCatalog(d.catalog)
        setPlans(d.plans)
      })
      .catch(() => setLoadFailed(true))
  }, [])

  const plan = plans.find(p => p.slug === planSlug) ?? null
  const choosable = plans.filter(p => p.active !== false || p.slug === planSlug)
  const isBasic = plan?.minPreset === 'basic'

  const visitorsPerMonth = TRAFFIC_BANDS[visitorIdx] ?? 5_000

  const evaluate = (spec: ComputeSpec, slug: string): ComputeChoice | null => {
    if (!catalog) return null
    const p = plans.find(x => x.slug === slug) ?? plan
    if (!p) return null
    const validation: Validation = validateSpec(spec, catalog, p, { current })
    let quote: Quote | null = null
    try {
      quote = quoteSpec(spec, catalog, p)
    } catch {
      validation.ok = false
    }
    const fee = planFeeInr ?? p.monthlyPriceInr
    return {
      spec, quote,
      total: quote ? monthlyTotal(quote, fee, catalog.settings.gstRate) : null,
      valid: validation.ok, preset: presetOf(spec), planSlug: slug, visitorsPerMonth,
    }
  }

  // The size card a server type belongs to (by its memory), for the selected card and the database class.
  const sizeOfNode = (type: string | null): PresetKey | null => {
    const tier = nodeTier(type, catalog)
    return tier > 0 ? DEDICATED_PRESETS[Math.min(tier, DEDICATED_PRESETS.length) - 1] : null
  }
  const defaultFor = (p: ComputePlan, mode: DbMode): ComputeSpec => {
    if (p.minPreset === 'basic') return shapeOf('basic', mode, false, current)
    if (p.minPlacement === 'pool') return presetSpec('shared')
    return shapeOf(planSizes(p).start, mode, false, current)
  }
  const isSizeCard = (s: ComputeSpec) => {
    const k = sizeOfNode(s.node.type)
    return !!k && specKey(shapeOf(k, dbModeOf(s), haOf(s), current)) === specKey(s)
  }

  // A saved choice the plan allows is kept when the configurator opens; Basic is always its fixed size (with
  // the database chosen), and a newly picked plan starts from its default size (keeping the database choice).
  useEffect(() => {
    if (!catalog || !plan) return
    const planChanged = shapedFor.current !== null && shapedFor.current !== planSlug
    shapedFor.current = planSlug
    const keep = !planChanged && !!value && plan.minPreset !== 'basic' && !planCompatibilityError(value, plan, catalog)
    const spec = keep && value ? value : defaultFor(plan, value ? dbModeOf(value) : 'node')
    const c = evaluate(spec, planSlug)
    if (c) onChange(c)
    setNotice(null)
    setCustom(keep && plan.minPlacement !== 'pool' && !isSizeCard(spec))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [catalog, planSlug])

  const spec = value
  const choice = useMemo(() => (spec ? evaluate(spec, planSlug) : null), [spec, catalog, plan, planFeeInr, visitorIdx]) // eslint-disable-line react-hooks/exhaustive-deps
  const validation = useMemo(() => (spec && catalog && plan ? validateSpec(spec, catalog, plan, { current }) : null), [spec, catalog, plan, current])

  // Server capacity (the vCPU quota) is only known to the server; so is what a coupon does to the price.
  const couponAsk = coupon ? { interval: coupon.interval, addons: coupon.addons ? [...coupon.addons] : undefined, tenantId: coupon.tenantId } : undefined
  const couponKey = couponAsk ? `${JSON.stringify(couponAsk)}:${coupon?.version ?? 0}` : ''
  const onCoupon = useRef(coupon?.onCoupon)
  onCoupon.current = coupon?.onCoupon
  useEffect(() => {
    if (!spec || !validation?.ok) {
      onCoupon.current?.(null)
      return setCapacityError(null)
    }
    const timer = setTimeout(() => {
      fetch('/api/ecom/compute/quote', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ planSlug, spec, ...(couponAsk ? { coupon: couponAsk } : {}) }) })
        .then(async r => {
          const d = await r.json().catch(() => null)
          onCoupon.current?.(r.ok ? (d?.coupon ?? null) : null)
          if (!r.ok) return setCapacityError(d?.error || true)
          setCapacityError(d?.capacityError ?? (d?.validation?.ok === false ? (d.validation.errors?.[0] ?? null) : null))
        })
        .catch(() => setCapacityError(null))
    }, 600)
    return () => clearTimeout(timer)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [spec, validation?.ok, planSlug, couponKey])

  if (loadFailed) return <p className="text-sm text-red-600">{t('compute.pricesFailed')}</p>
  if (!catalog) return <ConfiguratorLoading />
  // Prices loaded but no store plan to size (an API workspace's "services" plan): say so rather than load forever.
  if (!plan) {
    return (
      <EmptyState bare icon={Store} title={t('compute.noStore.title')} action={{ href: '/dashboard/add-store', label: t('compute.noStore.action') }}>
        {t('compute.noStore.text')}
      </EmptyState>
    )
  }
  if (!spec) return <ConfiguratorLoading />

  const set = (next: ComputeSpec) => {
    const c = evaluate(next, planSlug)
    if (c) onChange(c)
  }
  const fee = planFeeInr ?? plan.monthlyPriceInr
  const ha = haOf(spec)
  const dbMode = dbModeOf(spec)
  const fallbackKey = planSizes(plan).start
  const sizeKey = sizeOfNode(spec.node.type) ?? fallbackKey
  // What a month of a spec on this plan is charged (plan fee, infra, GST on infra), as the pricing page's book has it.
  const totalOf = (s: ComputeSpec) => chargedMonthInr(s, plan, catalog, fee)
  // Whether the services fit the servers (the same check validateSpec makes).
  const fitsNow = (s: ComputeSpec) => s.node.placement !== 'dedicated' || serverFitErrors(s, catalog, planSlug).length === 0
  // What a choice that doesn't fit the current servers needs; undefined when it fits.
  const needs = (s: ComputeSpec): string | undefined => {
    if (fitsNow(s)) return undefined
    const to = fittingServers(s, catalog, planSlug)
    return to ? t('compute.needs', { servers: servers(to.count > s.node.count ? to.count : 1, to.type) }) : t('compute.tooBigAny')
  }
  // Apply a choice; one that doesn't fit moves to the smallest server type (or more servers) it fits on.
  const choose = (next: ComputeSpec, what: string) => {
    let note: typeof notice = null
    if (next.node.placement === 'dedicated' && !fitsNow(next)) {
      const to = fittingServers(next, catalog, planSlug)
      if (to) {
        const before = totalOf(spec)
        next.node.type = to.type
        next.node.count = to.count
        const after = totalOf(next)
        const diff = before != null && after != null ? Math.round(after - before) : null
        const moved = { what, servers: servers(to.count, to.type) }
        const text =
          diff == null || diff === 0
            ? t('compute.notice.moved', moved)
            : t('compute.notice.movedPriced', { ...moved, price: `${diff > 0 ? '+' : '−'}${perMonth(Math.abs(diff))}` })
        note = { text, undo: spec }
      }
    }
    setNotice(note)
    set(next)
  }
  const edit = (fn: (s: ComputeSpec) => void, what?: string) => {
    const next = cloneSpec(spec)
    fn(next)
    if (what) return choose(next, what)
    setNotice(null)
    set(next)
  }
  const priceFor = (key: PresetKey, p: ComputePlan) => quoteSpec(presetSpec(key), catalog, p).inrMonth
  // A plan card's "from": its smallest size, as the pricing page shows it.
  const planFloorPrice = (p: ComputePlan) => chargedMonthInr(sizeSpec(planSizes(p).sizes[0]), p, catalog)
  const ec2 = catalog.prices.filter(p => p.kind === 'ec2' && p.sellable)
  const rds = catalog.prices.filter(p => p.kind === 'rds' && p.sellable)
  let fit: Fit | null = null
  try {
    fit = spec.node.placement === 'dedicated' ? fitOf(spec, catalog, planSlug) : null
  } catch {
    fit = null
  }
  // The servers that would fit (null: none does) when the services don't fit the current ones.
  const fix = validation && !validation.ok && spec.node.placement === 'dedicated' && !fitsNow(spec) ? fittingServers(spec, catalog, planSlug) : undefined
  const recKey = plan.minPreset !== 'basic' ? recommendedPresetKey(planSlug, visitorsPerMonth, plan) : null
  // Sizes below the plan's minimum are not offered.
  const sizes = planSizes(plan).sizes
  const basicTotal = isBasic ? totalOf(spec) : null
  const basicOnServer = isBasic ? totalOf(shapeOf('basic', 'node', false, current)) : null
  const basicWithRds = isBasic ? totalOf(shapeOf('basic', 'dedicated', false, current)) : null
  const basicRdsExtra = basicOnServer != null && basicWithRds != null ? basicWithRds - basicOnServer : null
  const setDbMode = (mode: DbMode) => {
    if (!custom) return set(shapeOf(sizeKey, mode, ha, current))
    edit(s => {
      const storageGb = Math.max(LIMITS.minStorageGb, s.db.storageGb)
      s.db =
        mode === 'dedicated'
          ? { mode: 'dedicated', class: PRESET_DB_CLASS[sizeOfNode(s.node.type) ?? 'small'] ?? 'db.t4g.micro', storageGb, multiAz: ha }
          : { mode: 'node', class: null, storageGb, multiAz: false }
    }, mode === 'node' ? t('compute.notice.what.nodeDb') : undefined)
  }
  const setHa = (on: boolean) => {
    if (!custom) return set(shapeOf(sizeKey, dbMode, on, current))
    edit(s => {
      s.node.count = on ? Math.max(2, s.node.count) : 1
      s.db.multiAz = on && s.db.mode === 'dedicated'
    })
  }
  const customising = custom && spec.node.placement === 'dedicated' && !isBasic
  // A copy of the spec with one change, for an option's hint.
  const variant = (fn: (s: ComputeSpec) => void) => {
    const s = cloneSpec(spec)
    fn(s)
    return s
  }
  const typeOptions: ComputeOption<string>[] = !customising ? [] : ec2.map(p => {
    const type = p.code.slice(4)
    const s = variant(x => void (x.node.type = type))
    const fits = fitsNow(s)
    const total = totalOf(s)
    return {
      value: type,
      label: type,
      hint: [`${p.vcpu} vCPU · ${gb(p.memoryMib)} GB`, total != null ? perMonth(total) : null, fits ? null : t('compute.tooSmall')].filter(Boolean).join(' · '),
      disabled: !fits && type !== spec.node.type,
    }
  })
  const countOptions: ComputeOption<number>[] = !customising ? [] : range(1, LIMITS.maxNodes).map(n => {
    const s = variant(x => void (x.node.count = n))
    const total = totalOf(s)
    return { value: n, label: String(n), hint: [total != null ? perMonth(total) : null, needs(s)].filter(Boolean).join(' · ') || undefined }
  })
  const classOptions: ComputeOption<string>[] = !customising ? [] : rds.map(p => {
    const c = p.code.slice(4)
    const total = totalOf(variant(x => void (x.db.class = c)))
    return { value: c, label: c, hint: [`${p.vcpu} vCPU · ${gb(p.memoryMib)} GB`, total != null ? perMonth(total) : null].filter(Boolean).join(' · ') }
  })

  return (
    <div className="space-y-5">
      {/* ── Plan cards ── */}
      {choosable.length > 0 && (
        <ChoiceCards<string>
          ariaLabel={t('compute.row.plan')}
          columns="grid-cols-2 xl:grid-cols-4"
          cardClassName="bg-surface-elevated p-4"
          value={planSlug}
          onChange={s => onPlanChange?.(s)}
          options={choosable.map(p => {
            const from = planFloorPrice(p)
            const list = from == null ? null : listPrice(from)
            return {
              value: p.slug,
              label: p.name,
              content: (
                <>
                  <div className="pe-6 font-semibold text-foreground">{p.name}</div>
                  {list != null && <ListPrice list={list} price={from!} money={inr} className="mt-1 text-foreground-muted" />}
                  <div className="mt-1 text-lg font-bold text-foreground">{from != null && t.rich('compute.card.from', { price: inr(from), small })}</div>
                  <div className="mt-1 text-xs text-foreground-secondary">{india ? t('compute.card.included') : t('compute.card.includedAbroad')}</div>
                </>
              ),
            }
          })}
        />
      )}

      {/* ── Basic: fixed server, database on it or on RDS ── */}
      {isBasic ? (
        <div className="rounded-2xl max-md:rounded-xl border border-border-default bg-surface-elevated p-4">
          <div className="font-semibold text-foreground">{presetLabel(t, 'basic')}</div>
          <p className="mt-1 text-sm text-foreground-secondary">
            {dbMode === 'dedicated' ? t('compute.basic.dedicated') : t('compute.basic.node')}
          </p>
          {basicTotal != null && <p className="mt-2 text-sm text-foreground">{india ? t('compute.basic.total', { price: inr(basicTotal) }) : perMonth(basicTotal)}</p>}
          <div className="mt-3">
            <div className="mb-1 text-sm font-medium text-foreground">{t('compute.database')}</div>
            <Segmented<DbMode>
              ariaLabel={t('compute.database')}
              size="sm"
              wrap="fill"
              value={dbMode}
              onChange={m => set(shapeOf('basic', m, false, current))}
              options={[
                { value: 'node', label: t('compute.db.onServerIncluded') },
                { value: 'dedicated', label: basicRdsExtra != null ? t('compute.db.separatePrice', { price: inr(basicRdsExtra) }) : t('compute.db.separate') },
              ]}
            />
            <p className="mt-1 text-xs text-foreground-muted">
              {dbMode === 'dedicated'
                ? t('compute.db.managedSized', { size: (dbSize(t, spec.db.class ?? PRESET_DB_CLASS.basic) ?? spec.db.class ?? '').toLowerCase(), gb: spec.db.storageGb })
                : t('compute.db.nightly')}
            </p>
          </div>
        </div>
      ) : plan.minPlacement === 'pool' ? (
        <div className="rounded-2xl max-md:rounded-xl border border-border-default bg-surface-elevated p-4">
          <div className="font-semibold text-foreground">{presetLabel(t, 'shared')}</div>
          <p className="mt-1 text-sm text-foreground-secondary">{presetBlurb('shared')}</p>
          <p className="mt-2 text-sm text-foreground">{t('compute.pool.price', { price: inr(priceFor('shared', plan) * (india ? 1 : 1 + catalog.settings.gstRate)) })}</p>
        </div>
      ) : (
        <>
          {/* ── Visitors slider ── */}
          <div>
            <div className="flex items-baseline justify-between mb-1">
              <label htmlFor="visitors-range" className="text-sm font-medium text-foreground">{t('compute.visitors')}</label>
              <span className="text-sm font-semibold text-foreground">{fmtVisitors(visitorsPerMonth)}</span>
            </div>
            <input
              id="visitors-range"
              type="range"
              min={0}
              max={TRAFFIC_BANDS.length - 1}
              step={1}
              value={visitorIdx}
              onChange={e => setVisitorIdx(Number(e.target.value))}
              className="w-full accent-foreground"
            />
            <div className="mt-1 flex justify-between text-[11px] text-foreground-muted">
              {TRAFFIC_BANDS.map((v, i) => <span key={i} className={i === visitorIdx ? 'text-foreground font-semibold' : ''}>{fmtVisitors(v)}</span>)}
            </div>
            <p className="mt-2 text-xs text-foreground-muted">{t('compute.recommendedNote')}</p>
          </div>

          {/* ── Size cards: each with its monthly total, database on the server or on its own ── */}
          <ChoiceCards<PresetKey>
            ariaLabel={t('compute.serverSizeLabel')}
            columns={SIZE_COLUMNS[sizes.length] ?? SIZE_COLUMNS[4]}
            cardClassName="bg-surface-elevated p-4"
            value={custom || !sizes.includes(sizeKey) ? null : sizeKey}
            onChange={k => {
              setCustom(false)
              setNotice(null)
              set(shapeOf(k, dbMode, ha, current))
            }}
            options={sizes.map(k => {
              const onServer = totalOf(shapeOf(k, 'node', ha, current))
              const withDb = totalOf(shapeOf(k, 'dedicated', ha, current))
              return {
                value: k,
                label: presetLabel(t, k),
                content: (
                  <>
                    <div className="flex items-center justify-between pe-6">
                      <div className="font-semibold text-foreground">{presetLabel(t, k)}</div>
                      {recKey === k && <span className="ms-1 shrink-0 rounded-full px-2 py-0.5 text-[10px] font-semibold org-sage org-sage-text">{t('compute.recommended')}</span>}
                    </div>
                    <div className="mt-2 space-y-0.5 text-sm">
                      {onServer != null && (
                        <div className={`flex justify-between gap-2 ${dbMode === 'node' ? 'font-bold text-foreground' : 'text-foreground-secondary'}`}>
                          <span>{t('compute.db.onServer')}</span><span>{t.rich('compute.card.price', { price: inr(onServer), small })}</span>
                        </div>
                      )}
                      {withDb != null && (
                        <div className={`flex justify-between gap-2 ${dbMode === 'dedicated' ? 'font-bold text-foreground' : 'text-foreground-secondary'}`}>
                          <span>{t('compute.db.separate')}</span><span>{t.rich('compute.card.price', { price: inr(withDb), small })}</span>
                        </div>
                      )}
                    </div>
                    <div className="mt-1 text-[10px] text-foreground-muted">{india ? t('compute.card.inclPlan', { plan: plan.name }) : t('compute.card.inclPlanAbroad', { plan: plan.name })}</div>
                    <div className="mt-1 text-xs text-foreground-secondary">{presetBlurb(k)}</div>
                  </>
                ),
              }
            })}
          />
          <label className={checkRowCls}>
            <input type="checkbox" className={checkCls} checked={ha} onChange={e => setHa(e.target.checked)} />
            <span>
              {t('compute.ha.title')}
              <span className="block text-xs text-foreground-muted">
                {dbMode === 'dedicated' ? t('compute.ha.dedicated') : t('compute.ha.node')}
              </span>
            </span>
          </label>
          {/* ── Database: on the store's server (default) vs its own RDS ── */}
          <div>
            <div className="mb-1 text-sm font-medium text-foreground">{t('compute.database')}</div>
            <Segmented<DbMode>
              ariaLabel={t('compute.database')}
              size="sm"
              wrap="fill"
              value={dbMode}
              onChange={setDbMode}
              options={[
                { value: 'node', label: t('compute.db.onServer') },
                { value: 'dedicated', label: t('compute.db.separate') },
              ]}
            />
            <p className="mt-1 text-xs text-foreground-muted">
              {dbMode === 'dedicated' ? t('compute.db.managed') : t('compute.db.nightly')}
            </p>
          </div>
          {plan.advanced && (
            <Segmented<'preset' | 'custom'>
              ariaLabel={t('compute.settings.label')}
              size="sm"
              value={custom ? 'custom' : 'preset'}
              onChange={v => {
                if (v === 'preset') set(shapeOf(sizes.includes(sizeKey) ? sizeKey : (sizes[0] ?? fallbackKey), dbMode, ha, current))
                setNotice(null)
                setCustom(v === 'custom')
              }}
              options={[{ value: 'preset', label: t('compute.settings.sizes') }, { value: 'custom', label: t('compute.settings.customise') }]}
            />
          )}
        </>
      )}

      {customising && (
        <div className="space-y-4 rounded-2xl max-md:rounded-xl border border-border-default bg-surface-elevated p-4">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <ComputeSelect id={`${uid}-type`} label={t('compute.field.server')} value={spec.node.type ?? ''} options={typeOptions}
              onChange={type => edit(s => void (s.node.type = type))} />
            <ComputeSelect id={`${uid}-count`} label={t('compute.field.servers')} value={spec.node.count} options={countOptions}
              onChange={n => edit(s => void (s.node.count = n), t('compute.notice.what.servers', { count: n }))} />
            {spec.db.mode === 'dedicated' ? (
              <ComputeSelect id={`${uid}-db`} label={t('compute.database')} value={spec.db.class ?? ''} options={classOptions}
                onChange={c => edit(s => void (s.db.class = c))} />
            ) : (
              <div className="min-w-0">
                <span className="mb-1 block text-xs text-foreground-secondary">{t('compute.database')}</span>
                <div className={`flex items-center rounded-xl border border-border-default bg-surface px-3 text-sm text-foreground-secondary ${fieldRow}`}>{t('compute.db.onServerIncluded')}</div>
              </div>
            )}
            <label className="block min-w-0">
              <span className="mb-1 block text-xs text-foreground-secondary">{spec.db.mode === 'dedicated' ? t('compute.field.dbStorage') : t('compute.field.dbDisk')}</span>
              <input
                type="number"
                inputMode="numeric"
                className={numberCls}
                min={current && current.db.storageGb && current.db.mode === spec.db.mode ? current.db.storageGb : LIMITS.minStorageGb}
                max={LIMITS.maxStorageGb}
                step={10}
                value={spec.db.storageGb}
                onChange={e => edit(s => void (s.db.storageGb = Math.round(Number(e.target.value) || 0)))}
              />
            </label>
            <label className="block min-w-0 sm:col-span-2">
              <span className="mb-1 block text-xs text-foreground-secondary">{t('compute.field.fileStorage')}</span>
              <input
                type="number"
                inputMode="numeric"
                className={numberCls}
                min={Math.max(10, current?.storage?.s3Gb ?? 10)}
                step={10}
                value={spec.storage?.s3Gb ?? 10}
                onChange={e => edit(s => {
                  const v = Math.round(Number(e.target.value) || 0)
                  s.storage = { s3Gb: Math.max(10, v) }
                })}
              />
            </label>
          </div>
          {spec.db.mode === 'dedicated' && (
            <label className={checkRowCls}>
              <input type="checkbox" className={checkCls} checked={spec.db.multiAz} onChange={e => edit(s => void (s.db.multiAz = e.target.checked))} />
              <span>{t('compute.field.standby')}</span>
            </label>
          )}
          <div>
            <div className={`hidden gap-2 pb-1 text-xs text-foreground-muted sm:grid ${SERVICES_GRID}`}>
              <span>{t('compute.col.service')}</span><span>{t('compute.col.copies')}</span><span>{t('compute.col.scaleUp')}</span><span>{t('compute.col.size')}</span>
            </div>
            <div className="divide-y divide-border-default/60">
              {activeServices(planSlug).map(k => {
                const sv = spec.services[k]
                const label = serviceLabel(k)
                const copies = range(1, LIMITS.maxReplicas).map(n => ({
                  value: n,
                  label: String(n),
                  hint: needs(variant(x => {
                    x.services[k].replicas = n
                    x.services[k].maxReplicas = Math.max(x.services[k].maxReplicas, n)
                  })),
                }))
                const scale = range(sv.replicas, LIMITS.maxReplicas).map(n => ({ value: n, label: String(n), hint: needs(variant(x => void (x.services[k].maxReplicas = n))) }))
                const sizesFor = (['S', 'M', 'L'] as PodSize[]).map(z => ({ value: z, label: sizeLabel(z), hint: needs(variant(x => void (x.services[k].size = z))) }))
                return (
                  <div key={k} className={`grid grid-cols-3 gap-2 py-2 sm:items-end ${SERVICES_GRID}`}>
                    <div className="col-span-3 text-sm text-foreground sm:col-span-1 sm:self-center">{label}</div>
                    <ComputeSelect id={`${uid}-${k}-copies`} label={t('compute.col.copies')} labelCls="sm:sr-only" value={sv.replicas} options={copies}
                      onChange={n => edit(s => {
                        s.services[k].replicas = n
                        s.services[k].maxReplicas = Math.max(s.services[k].maxReplicas, n)
                      }, t('compute.notice.what.copies', { service: label, count: n }))} />
                    <ComputeSelect id={`${uid}-${k}-scale`} label={t('compute.col.scaleUp')} labelCls="sm:sr-only" value={sv.maxReplicas} options={scale}
                      onChange={n => edit(s => void (s.services[k].maxReplicas = n), t('compute.notice.what.scaling', { service: label, count: n }))} />
                    <ComputeSelect id={`${uid}-${k}-size`} label={t('compute.col.size')} labelCls="sm:sr-only" value={sv.size} options={sizesFor}
                      onChange={z => edit(s => void (s.services[k].size = z), t('compute.notice.what.size', { service: label, size: sizeLabel(z) }))} />
                  </div>
                )
              })}
            </div>
          </div>
          {notice && (
            <div role="status" className="flex flex-wrap items-center justify-between gap-2 rounded-xl org-sand p-3 text-sm text-foreground">
              <span className="min-w-0">{notice.text}</span>
              <button type="button" className="shrink-0 font-semibold underline" onClick={() => { set(notice.undo); setNotice(null) }}>{t('compute.notice.undo')}</button>
            </div>
          )}
          {fit && (
            <div className="grid grid-cols-1 gap-2 text-xs sm:grid-cols-3">
              <Meter label={t('compute.meter.memory')} used={fit.memory.requestedMib} total={fit.memory.allocatableMib} unit="MB" hard={!validation?.ok} />
              <Meter label={t('compute.meter.cpu')} used={fit.cpu.requestedMilli / 1000} total={fit.cpu.allocatableMilli / 1000} unit="vCPU" hard={!validation?.ok} />
              <div className="rounded-xl bg-surface p-2 text-foreground-secondary">
                {t('compute.dbFit', { connections: fit.db.maxConnections, pool: fit.db.poolPerPod })}
              </div>
            </div>
          )}
        </div>
      )}

      {validation && !validation.ok && (
        <div className="rounded-xl border border-red-300 bg-red-50 p-3 text-sm text-red-800 dark:border-red-900 dark:bg-red-950/40 dark:text-red-200">
          {validation.errors.map(e => <p key={e}>{e}</p>)}
          {fix && (fix.type !== spec.node.type || fix.count !== spec.node.count) && (
            <button type="button" className="mt-2 underline" onClick={() => edit(s => {
              s.node.type = fix.type
              s.node.count = fix.count
            })}>{t('compute.useServers', { servers: servers(fix.count, fix.type) })}</button>
          )}
          {fix === null && (
            <p className="mt-2">{t('compute.tooBig', { count: LIMITS.maxNodes })}</p>
          )}
        </div>
      )}
      {capacityError && <p className="rounded-xl bg-amber-50 p-3 text-sm text-amber-900 dark:bg-amber-950/40 dark:text-amber-200">{capacityError === true ? t('compute.checkFailed') : capacityError}</p>}

      {choice?.quote && choice.total && (
        <div className="rounded-2xl max-md:rounded-xl border border-border-default bg-surface p-4 text-sm">
          {(india ? choice.quote.lines : linesInclGst(choice.quote, choice.total)).map(l => {
            const { label, detail } = plainQuoteLine(t, l)
            return (
              <div key={l.key} className="flex justify-between gap-3 py-0.5">
                <span className="text-foreground-secondary">{label} <span className="text-xs text-foreground-muted">· {detail}</span></span>
                <span className="text-foreground">{inr(l.inrMonth)}</span>
              </div>
            )
          })}
          {india && (
            <div className="mt-2 flex justify-between border-t border-border-default/60 pt-2 text-foreground-secondary">
              <span>{t('compute.quote.gst')}</span>
              <span>{inr(choice.total.gstOnInfra)}</span>
            </div>
          )}
          {choice.total.planFee > 0 && (
            <div className={`flex justify-between text-foreground-secondary${india ? '' : ' mt-2 border-t border-border-default/60 pt-2'}`}><span>{india ? t('compute.quote.planFee', { plan: plan.name }) : t('compute.quote.planFeeAbroad', { plan: plan.name })}</span><span>{inr(choice.total.planFee)}</span></div>
          )}
          <div className="mt-2 flex justify-between border-t border-border-default/60 pt-2 text-base font-bold">
            <span>{t('compute.quote.total')}</span>
            <span>{inr(choice.total.total)}</span>
          </div>
          <p className="mt-2 text-xs text-foreground-muted">
            {isBasic ? t('compute.quote.footBasic') : t('compute.quote.foot')}
          </p>
        </div>
      )}
    </div>
  )
}

/** `hard`: over the limit is an error (red); otherwise a tolerated squeeze (amber). */
function Meter({ label, used, total, unit, hard }: { label: string; used: number; total: number; unit: string; hard: boolean }) {
  const pct = total > 0 ? Math.min(100, Math.round((used / total) * 100)) : 0
  return (
    <div className="rounded-xl bg-surface p-2">
      <div className="flex justify-between text-foreground-secondary">
        <span>{label}</span>
        <span>{Math.round(used * 100) / 100} / {Math.round(total * 100) / 100} {unit}</span>
      </div>
      <div className="mt-1 h-1.5 rounded-full bg-border-default">
        <div className={`h-1.5 rounded-full ${used > total ? (hard ? 'bg-red-500' : 'bg-amber-500') : 'bg-foreground'}`} style={{ width: `${pct}%` }} />
      </div>
    </div>
  )
}
