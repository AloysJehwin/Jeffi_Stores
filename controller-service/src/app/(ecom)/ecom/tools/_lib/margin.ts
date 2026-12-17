// Per-unit profit for a seller. The selling price is what the customer pays, GST included; every fee is typed by the seller.

export interface MarginInput {
  cost: number
  price: number
  commissionPct: number
  fixedFee: number
  shipping: number
  gatewayPct: number
  gstPct: number
}

export interface MarginResult {
  gst: number
  netRevenue: number
  commission: number
  gateway: number
  profit: number
  marginPct: number
}

const ok = (...n: number[]) => n.every(x => Number.isFinite(x) && x >= 0)

export function calcMargin(i: MarginInput): MarginResult | null {
  if (!ok(i.cost, i.price, i.commissionPct, i.fixedFee, i.shipping, i.gatewayPct, i.gstPct) || i.price === 0) return null
  const netRevenue = i.price / (1 + i.gstPct / 100)
  const commission = (i.price * i.commissionPct) / 100
  const gateway = (i.price * i.gatewayPct) / 100
  const profit = netRevenue - i.cost - commission - gateway - i.fixedFee - i.shipping
  return { gst: i.price - netRevenue, netRevenue, commission, gateway, profit, marginPct: netRevenue > 0 ? (profit / netRevenue) * 100 : 0 }
}

/** The GST-inclusive selling price that leaves `targetPct` of the pre-GST price as profit; null when the fees leave no room. */
export function priceForMargin(i: Omit<MarginInput, 'price'>, targetPct: number): number | null {
  if (!ok(i.cost, i.commissionPct, i.fixedFee, i.shipping, i.gatewayPct, i.gstPct) || !Number.isFinite(targetPct) || targetPct < 0 || targetPct >= 100) return null
  const room = (1 - targetPct / 100) / (1 + i.gstPct / 100) - (i.commissionPct + i.gatewayPct) / 100
  return room > 0 ? (i.cost + i.fixedFee + i.shipping) / room : null
}
