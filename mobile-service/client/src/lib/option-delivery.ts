// A variant / sub-variant's extra delivery days and charge (the web's store-core lib/shipping/option-delivery):
// the sub-variant's own value wins, then its variant's. The charge counts once per order line.

type Fields = { extra_delivery_days?: number | string | null; extra_delivery_charge?: number | string | null }

export interface OptionDelivery {
  extraDays: number
  extraCharge: number
}

function value(v: unknown): number | null {
  if (v == null || v === '') return null
  const n = Number(v)
  return Number.isFinite(n) ? Math.max(0, n) : null
}

export function optionDelivery(variant?: Fields | null, subVariant?: Fields | null): OptionDelivery {
  const days = value(subVariant?.extra_delivery_days) ?? value(variant?.extra_delivery_days) ?? 0
  const charge = value(subVariant?.extra_delivery_charge) ?? value(variant?.extra_delivery_charge) ?? 0
  return { extraDays: Math.round(days), extraCharge: Math.round(charge * 100) / 100 }
}
