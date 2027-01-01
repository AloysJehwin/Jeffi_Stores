import { hasScope } from '@/lib/auth/scopes'
import { choicesAbroad } from '@/lib/export/region'
import type { CatalogMeta } from '../types'
import type { Catalog, Cube, Dim, Measure } from './types'
import { lineMeasures, linesCube, marketplaceCube, marketplaceMeasures, orderMeasures, ordersCube } from './sales'
import {
  cartMeasures,
  cartsCube,
  moveMeasures,
  movesCube,
  productMeasures,
  productsCube,
  purchaseMeasures,
  purchasesCube,
  receiptMeasures,
  receiptsCube,
  replacementsCube,
  returnMeasures,
  returnsCube,
  supplierMeasures,
  suppliersCube,
  viewMeasures,
  viewsCube,
  wishlistCube,
  wishlistMeasures,
} from './stock'
import {
  aiCube,
  aiMeasures,
  cashSaleMeasures,
  cashSalesCube,
  channelPayoutMeasures,
  channelPayoutsCube,
  disputeMeasures,
  disputesCube,
  expenseMeasures,
  expensesCube,
  paymentMeasures,
  paymentsCube,
  refundMeasures,
  refundsCube,
  settlementMeasures,
  settlementsCube,
} from './money'
import {
  couponMeasures,
  couponsCube,
  customerMeasures,
  customersCube,
  emailMeasures,
  emailsCube,
  loyaltyCube,
  loyaltyMeasures,
  referralMeasures,
  referralsCube,
  reviewMeasures,
  reviewsCube,
  searchCube,
  searchMeasures,
  subscriptionMeasures,
  subscriptionsCube,
  textMeasures,
  textsCube,
  trafficCube,
  trafficMeasures,
} from './growth'
import {
  amazonAdsCube,
  amazonAdsMeasures,
  googleAdsCube,
  googleAdsMeasures,
  marketplaceAds,
  metaAdsCube,
  metaAdsMeasures,
  quotationMeasures,
  quotationsCube,
  rfqMeasures,
  rfqsCube,
  supportCube,
  supportMeasures,
  taskMeasures,
  tasksCube,
} from './ops'
import { pageCubes, pageMeasures } from './pages'
import { costChangeMeasures, costChangesCube, priceChangeMeasures, priceChangesCube } from './prices'

export type { Catalog, Cube, Dim, Measure } from './types'

/** Picker order of the measure groups. */
export const GROUPS = [
  'orders',
  'revenue',
  'buyers',
  'fulfilment',
  'cod',
  'profit',
  'products',
  'prices',
  'stock',
  'purchasing',
  'returns',
  'payments',
  'refunds',
  'settlements',
  'expenses',
  'invoices',
  'gst',
  'marketplaces',
  'customers',
  'traffic',
  'funnel',
  'coupons',
  'programs',
  'messages',
  'reviews',
  'subscriptions',
  'ads',
  'support',
  'tasks',
  'quotes',
  'ai',
]

const cubes: Cube[] = [
  ordersCube,
  linesCube,
  marketplaceCube,
  productsCube,
  priceChangesCube,
  costChangesCube,
  viewsCube,
  cartsCube,
  wishlistCube,
  movesCube,
  purchasesCube,
  receiptsCube,
  suppliersCube,
  returnsCube,
  replacementsCube,
  paymentsCube,
  refundsCube,
  disputesCube,
  settlementsCube,
  channelPayoutsCube,
  expensesCube,
  cashSalesCube,
  aiCube,
  customersCube,
  trafficCube,
  searchCube,
  couponsCube,
  emailsCube,
  textsCube,
  loyaltyCube,
  referralsCube,
  reviewsCube,
  subscriptionsCube,
  googleAdsCube,
  metaAdsCube,
  amazonAdsCube,
  ...marketplaceAds.map((a) => a.cube),
  supportCube,
  tasksCube,
  quotationsCube,
  rfqsCube,
  ...pageCubes,
]

const measures: Measure[] = [
  ...orderMeasures,
  ...lineMeasures,
  ...marketplaceMeasures,
  ...productMeasures,
  ...priceChangeMeasures,
  ...costChangeMeasures,
  ...viewMeasures,
  ...cartMeasures,
  ...wishlistMeasures,
  ...moveMeasures,
  ...purchaseMeasures,
  ...receiptMeasures,
  ...supplierMeasures,
  ...returnMeasures,
  ...paymentMeasures,
  ...refundMeasures,
  ...disputeMeasures,
  ...settlementMeasures,
  ...channelPayoutMeasures,
  ...expenseMeasures,
  ...cashSaleMeasures,
  ...aiMeasures,
  ...customerMeasures,
  ...trafficMeasures,
  ...searchMeasures,
  ...couponMeasures,
  ...emailMeasures,
  ...textMeasures,
  ...loyaltyMeasures,
  ...referralMeasures,
  ...reviewMeasures,
  ...subscriptionMeasures,
  ...googleAdsMeasures,
  ...metaAdsMeasures,
  ...amazonAdsMeasures,
  ...marketplaceAds.flatMap((a) => a.measures),
  ...supportMeasures,
  ...taskMeasures,
  ...quotationMeasures,
  ...rfqMeasures,
  ...pageMeasures,
]

export const CATALOG: Catalog = {
  cubes: Object.fromEntries(cubes.map((c) => [c.id, c])),
  measures: Object.fromEntries(measures.map((m) => [m.id, m])),
}

export const measureScope = (m: Measure) => m.scope ?? CATALOG.cubes[m.cube].scope

// What only a store in India has to count: cash on delivery, GST and its split, the marketplaces, Razorpay's settlements and
// disputes, the courier's returns to origin, its bill, its waybills (AWB) and pickups, texts.
const INDIA_GROUPS = new Set(['cod', 'gst', 'marketplaces', 'settlements'])
const INDIA_CUBES = new Set(['disputes', 'texts', 'pickups'])
const INDIA_MEASURES = new Set(['orders.rto', 'orders.rto_rate', 'orders.courier_cost', 'payments.fee_tax'])
const INDIA_DIMS = new Set(['b2b', 'interstate', 'gst_rate'])
const indiaOnly = (m: Measure) => INDIA_GROUPS.has(m.group) || INDIA_CUBES.has(m.cube) || INDIA_MEASURES.has(m.id) || m.id.startsWith('orders.awb_')
const dimValues = (id: string, values: string[], india: boolean) => (india ? values : choicesAbroad(id, values.map((value) => ({ value, label: value }))).map((o) => o.value))

/** `india`: whether the store is in India; abroad the measures only an Indian store has are not offered. */
export function canUseMeasure(role: string, scopes: string[], id: string, india = true): boolean {
  const m = CATALOG.measures[id]
  return !!m && (india || !indiaOnly(m)) && hasScope(role, scopes, measureScope(m))
}

export function canUseDim(role: string, scopes: string[], cube: string, dim: string): boolean {
  const d = CATALOG.cubes[cube]?.dims[dim]
  return !!d && (!d.scope || hasScope(role, scopes, d.scope))
}

/** A sum or a plain count: its parts add up to the whole. */
export const adds = (expr: string) => /^\s*(COALESCE\(\s*)?(SUM|COUNT)\((?!\s*DISTINCT)/i.test(expr) && !expr.includes('/')

/** What the caller may pick: measures their scopes allow, and the dimensions of those measures' cubes. */
export function catalogMeta(role: string, scopes: string[], india = true): CatalogMeta {
  const allowed = measures.filter((m) => canUseMeasure(role, scopes, m.id, india))
  const cubeIds = new Set(allowed.map((m) => m.cube))
  const used = new Set(allowed.map((m) => m.group))
  const groups = [...GROUPS.filter((g) => used.has(g)), ...[...used].filter((g) => !GROUPS.includes(g))]
  return {
    groups,
    measures: allowed.map((m) => ({
      id: m.id,
      cube: m.cube,
      group: m.group,
      format: m.format,
      better: m.better ?? 'up',
      snapshot: m.time === null,
      ...(adds(m.expr) && { adds: true as const }),
      ...(m.time && CATALOG.cubes[m.cube]?.time[m.time]?.type === 'date' && { daily: true as const }),
    })),
    cubes: cubes
      .filter((c) => cubeIds.has(c.id))
      .map((c) => ({
        id: c.id,
        dims: Object.entries(c.dims)
          .filter(([id, d]) => (india || !INDIA_DIMS.has(id)) && (!d.scope || hasScope(role, scopes, d.scope)))
          .map(([id, d]) => ({ id, kind: d.kind, label: d.label, ...(d.values ? { values: dimValues(id, d.values, india) } : {}), ...(d.label === 'state' && { geo: 'state' as const }) })),
      })),
  }
}
