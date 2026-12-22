import { hasScope } from '@/lib/auth/scopes'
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
]

const measures: Measure[] = [
  ...orderMeasures,
  ...lineMeasures,
  ...marketplaceMeasures,
  ...productMeasures,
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
]

export const CATALOG: Catalog = {
  cubes: Object.fromEntries(cubes.map((c) => [c.id, c])),
  measures: Object.fromEntries(measures.map((m) => [m.id, m])),
}

export const measureScope = (m: Measure) => m.scope ?? CATALOG.cubes[m.cube].scope

export function canUseMeasure(role: string, scopes: string[], id: string): boolean {
  const m = CATALOG.measures[id]
  return !!m && hasScope(role, scopes, measureScope(m))
}

export function canUseDim(role: string, scopes: string[], cube: string, dim: string): boolean {
  const d = CATALOG.cubes[cube]?.dims[dim]
  return !!d && (!d.scope || hasScope(role, scopes, d.scope))
}

/** What the caller may pick: measures their scopes allow, and the dimensions of those measures' cubes. */
export function catalogMeta(role: string, scopes: string[]): CatalogMeta {
  const allowed = measures.filter((m) => hasScope(role, scopes, measureScope(m)))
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
    })),
    cubes: cubes
      .filter((c) => cubeIds.has(c.id))
      .map((c) => ({
        id: c.id,
        dims: Object.entries(c.dims)
          .filter(([, d]) => !d.scope || hasScope(role, scopes, d.scope))
          .map(([id, d]) => ({ id, kind: d.kind, label: d.label, ...(d.values ? { values: d.values } : {}) })),
      })),
  }
}
