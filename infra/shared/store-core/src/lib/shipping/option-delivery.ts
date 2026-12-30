// Extra delivery time and charge set on a variant or sub-variant (an "option"). Pure: the product page, cart,
// checkout and the server all read the rule from here. A sub-variant's own value wins, then its variant's.
// Days add to the product's extra_delivery_days; the charge is added once per order line after the store's
// delivery rules, so free delivery never waives it.

export interface OptionDeliveryFields {
  extra_delivery_days?: number | string | null
  extra_delivery_charge?: number | string | null
}

export interface OptionDelivery {
  extraDays: number
  extraCharge: number
}

export const NO_OPTION_DELIVERY: OptionDelivery = { extraDays: 0, extraCharge: 0 }

function value(v: unknown): number | null {
  if (v == null || v === '') return null
  const n = Number(v)
  return Number.isFinite(n) ? Math.max(0, n) : null
}

export function optionDelivery(variant?: OptionDeliveryFields | null, subVariant?: OptionDeliveryFields | null): OptionDelivery {
  const days = value(subVariant?.extra_delivery_days) ?? value(variant?.extra_delivery_days) ?? 0
  const charge = value(subVariant?.extra_delivery_charge) ?? value(variant?.extra_delivery_charge) ?? 0
  return { extraDays: Math.round(days), extraCharge: Math.round(charge * 100) / 100 }
}

/** The line's extra days: the product's own plus its option's. */
export function lineExtraDays(productDays: number | string | null | undefined, option: OptionDelivery | null | undefined): number {
  return Math.max(0, Number(productDays ?? 0) || 0) + (option?.extraDays ?? 0)
}

/** The order's option charge: each distinct variant / sub-variant counts once, whatever the quantity. */
export function orderOptionCharge(
  lines: Array<{ variantId?: string | null; subVariantId?: string | null; option: OptionDelivery | null | undefined }>
): number {
  const seen = new Map<string, number>()
  for (const l of lines) {
    const key = l.subVariantId ? `s:${l.subVariantId}` : l.variantId ? `v:${l.variantId}` : null
    if (key && l.option && l.option.extraCharge > 0) seen.set(key, l.option.extraCharge)
  }
  let sum = 0
  for (const c of seen.values()) sum += c
  return Math.round(sum * 100) / 100
}

/** Admin input: '' = none; days are whole 0-365, the charge 0 or more with two decimals. Undefined when invalid. */
export function parseOptionDays(raw: unknown): number | null | undefined {
  if (raw == null || String(raw).trim() === '') return null
  const n = Number(raw)
  return Number.isInteger(n) && n >= 0 && n <= 365 ? n : undefined
}

export function parseOptionCharge(raw: unknown): number | null | undefined {
  if (raw == null || String(raw).trim() === '') return null
  const n = Number(raw)
  if (!Number.isFinite(n) || n < 0 || n > 99999999.99) return undefined
  return Math.round(n * 100) / 100
}

/** A variant / sub-variant row's two fields as saved (null = none); null when either is out of range. */
export function optionDeliveryColumns(row: OptionDeliveryFields | null | undefined): { days: number | null; charge: number | null } | null {
  const days = parseOptionDays(row?.extra_delivery_days)
  const charge = parseOptionCharge(row?.extra_delivery_charge)
  return days === undefined || charge === undefined ? null : { days, charge }
}
