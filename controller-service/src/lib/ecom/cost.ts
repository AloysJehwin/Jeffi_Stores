import 'server-only'
import { DEFAULT_SETTINGS, computePlans, getCatalog } from '@controller/lib/compute/catalog'
import { monthlyTotal, pausedInrHour, quoteSpec } from '@controller/lib/compute/pricing'
import { normalizeSpec, type Catalog, type ComputeSpec } from '@/lib/compute/spec'
import { controlPlanePool } from '@/lib/tenant-registry'

// What a store costs us and its owner, from what it runs (tenant_compute.applied) and its plan.

export interface CostPlan {
  monthlyPriceInr: number
  /** plans.infra_margin; unset falls back to the catalog's margin. */
  infraMargin?: number
  /** plans.rds_margin, for a database on RDS; unset uses infraMargin. */
  rdsMargin?: number
}

export interface StoreCost {
  /** The owner's monthly total: plan fee + infra at the plan's margin + GST on the infra. */
  priceMonth: number | null
  /** Infra per hour at the plan's margin, no GST or plan fee (what tenant_compute.rate_inr_hour holds). */
  priceHour: number | null
  /** AWS's bill for it per month, in INR (no margin). */
  awsMonth: number | null
  /** What Jeffi keeps per month: the infra markup plus the plan fee net of GST. */
  marginMonth: number | null
  /** Infra billed this month so far (IST): priceHour, or the paused rate, × hours since max(appliedAt, month start). */
  mtdEstimate: number | null
  // Set only for a tenant with no applied compute but real bills in platform_costs (Jeffi Stores): what its infrastructure
  // actually costs us, apart from priceMonth (the plan fee it is charged). priceMonth, awsMonth and mtdEstimate keep their meaning.
  /** Billed this month so far, INR (UTC days up to the last one with data). */
  actualMtd?: number
  /** actualMtd ÷ days covered × days in the month. */
  actualMonth?: number
  /** Month to date per billed line, largest first. */
  actualByService?: { service: string; provider: string; inr: number }[]
  /** Bill sources the rows came from (azure, aws, ...). */
  actualSources?: string[]
}

const NONE: StoreCost = { priceMonth: null, priceHour: null, awsMonth: null, marginMonth: null, mtdEstimate: null }
const round2 = (n: number) => Math.round(n * 100) / 100
const IST_MS = 330 * 60_000

/** Start of the current calendar month in India. */
export function istMonthStart(now = new Date()): Date {
  const ist = new Date(now.getTime() + IST_MS)
  return new Date(Date.UTC(ist.getUTCFullYear(), ist.getUTCMonth(), 1) - IST_MS)
}

/** All null without a spec or when a part has no price; no plan prices at the catalog margin with no fee. */
export function storeCost(args: {
  spec: ComputeSpec | null
  plan: CostPlan | null
  appliedAt: string | Date | null
  status: string | null
  catalog: Catalog
  now?: Date
}): StoreCost {
  const { spec, plan, catalog } = args
  if (!spec) return { ...NONE }
  const margin = plan && (plan.infraMargin != null || plan.rdsMargin != null) ? { infraMargin: plan.infraMargin, rdsMargin: plan.rdsMargin } : undefined
  let quote: ReturnType<typeof quoteSpec>
  try {
    quote = quoteSpec(spec, catalog, margin)
  } catch {
    return { ...NONE }
  }
  const fee = plan?.monthlyPriceInr ?? 0
  const gst = catalog.settings.gstRate
  let mtdEstimate: number | null = null
  if (args.appliedAt) {
    const now = args.now ?? new Date()
    const from = Math.max(new Date(args.appliedAt).getTime(), istMonthStart(now).getTime())
    const hours = Math.max(0, (now.getTime() - from) / 3_600_000)
    let rate: number | null = quote.inrHour
    if (args.status === 'paused') {
      try {
        rate = pausedInrHour(spec, catalog, margin)
      } catch {
        rate = null
      }
    }
    mtdEstimate = rate == null ? null : round2(rate * hours)
  }
  return {
    priceMonth: monthlyTotal(quote, fee, gst).total,
    priceHour: quote.inrHour,
    awsMonth: quote.awsInrMonth,
    marginMonth: round2(quote.marginInrMonth + fee / (1 + gst)),
    mtdEstimate,
  }
}

interface ActualRow {
  tenant_id: string
  source: string
  provider: string
  service: string
  inr: number | string
  last_day: string
}

/** This month's bills per tenant from platform_costs (credits left out). Empty on any error: actuals are an extra, not a dependency. */
export async function actualCosts(ids: string[], now = new Date()): Promise<Record<string, Pick<StoreCost, 'actualMtd' | 'actualMonth' | 'actualByService' | 'actualSources'>>> {
  if (!ids.length) return {}
  const ist = new Date(now.getTime() + IST_MS)
  const y = ist.getUTCFullYear()
  const m = ist.getUTCMonth()
  const first = `${y}-${String(m + 1).padStart(2, '0')}-01`
  const daysInMonth = new Date(Date.UTC(y, m + 1, 0)).getUTCDate()
  let rows: ActualRow[]
  try {
    rows = (
      await controlPlanePool().query<ActualRow>(
        `SELECT tenant_id::text AS tenant_id, source, provider, service, sum(amount_inr) AS inr, max(day)::text AS last_day
           FROM platform_costs
          WHERE tenant_id = ANY($1::uuid[]) AND day >= $2::date AND category <> 'credits'
          GROUP BY tenant_id, source, provider, service`,
        [ids, first]
      )
    ).rows
  } catch {
    return {}
  }
  const out: Record<string, Pick<StoreCost, 'actualMtd' | 'actualMonth' | 'actualByService' | 'actualSources'>> = {}
  for (const id of new Set(rows.map(r => r.tenant_id))) {
    const mine = rows.filter(r => r.tenant_id === id)
    const mtd = round2(mine.reduce((n, r) => n + Number(r.inr), 0))
    const lastDay = mine.map(r => r.last_day).sort().at(-1)!
    const covered = Math.max(1, Math.round((Date.parse(`${lastDay}T00:00:00Z`) - Date.parse(`${first}T00:00:00Z`)) / 86_400_000) + 1)
    out[id] = {
      actualMtd: mtd,
      actualMonth: round2((mtd / covered) * daysInMonth),
      actualByService: mine.map(r => ({ service: r.service || 'Other', provider: r.provider, inr: round2(Number(r.inr)) })).sort((a, b) => b.inr - a.inr),
      actualSources: [...new Set(mine.map(r => r.source))].sort(),
    }
  }
  return out
}

/** Costs for many stores (e.g. listTenants rows), keyed by tenant id; the catalog and plans are read once. Never throws. */
export async function costsFor(
  rows: {
    id: string
    plan: string | null
    applied: ComputeSpec | null
    applied_at: string | Date | null
    compute_status: string | null
    /** tenant_compute.price_inr_month; a store without one (applied before prices were stored) pays the plan fee. */
    price_inr_month?: number | null
  }[],
  now = new Date()
): Promise<Record<string, StoreCost>> {
  const [catalog, plans] = await Promise.all([
    getCatalog().catch((): Catalog => ({ prices: [], settings: DEFAULT_SETTINGS })),
    computePlans({ includeInactive: true }).catch(() => []),
  ])
  const bySlug = new Map(plans.map(p => [p.slug, p]))
  const actuals = await actualCosts(rows.filter(r => !r.applied).map(r => r.id), now)
  const out: Record<string, StoreCost> = {}
  for (const r of rows) {
    const p = r.plan ? bySlug.get(r.plan) : undefined
    const c = storeCost({
      spec: r.applied ? normalizeSpec(r.applied) : null,
      plan: p ? { monthlyPriceInr: p.monthlyPriceInr, infraMargin: p.infraMargin, rdsMargin: p.rdsMargin } : null,
      appliedAt: r.applied_at,
      status: r.compute_status,
      catalog,
      now,
    })
    // Only the plan fee is billed (no hourly infra): price and margin from the fee, no month-to-date infra.
    if (r.price_inr_month === null && p && c.awsMonth != null) {
      const fee = p.monthlyPriceInr
      c.priceMonth = fee
      c.marginMonth = round2(fee / (1 + catalog.settings.gstRate) - c.awsMonth)
      c.mtdEstimate = null
    }
    // Nothing applied (no tenant_compute row: Jeffi Stores, or a store not built yet): the plan fee is the price.
    if (!r.applied && p && p.monthlyPriceInr > 0) {
      c.priceMonth = p.monthlyPriceInr
      c.marginMonth = round2(p.monthlyPriceInr / (1 + catalog.settings.gstRate))
    }
    // No compute to price but real bills (Jeffi Stores): show what it costs; the margin is the plan fee net of GST less that.
    const a = !r.applied ? actuals[r.id] : undefined
    if (a) {
      Object.assign(c, a)
      c.marginMonth = round2((p?.monthlyPriceInr ?? 0) / (1 + catalog.settings.gstRate) - a.actualMonth!)
    }
    out[r.id] = c
  }
  return out
}
