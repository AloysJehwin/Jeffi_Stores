// The tax of a store outside India that charges one (regime `simple`): one rule for the checkout, the order and its
// papers. Pure. Indian GST has its own functions (index.ts), and a store whose regime is `none` never comes here.
import { countryInfo, currencyDigits, roundMoney } from '@jeffi/i18n'

export const TAX_CLASSES = ['standard', 'reduced', 'zero', 'exempt'] as const
export type TaxClass = (typeof TAX_CLASSES)[number]
export const taxClassOf = (v: unknown): TaxClass => TAX_CLASSES.find(c => c === v) ?? 'standard'

export interface TaxRate {
  /** As the shopper reads it: "VAT", "MwSt.", "Sales tax". */
  name: string
  country: string
  /** A state's or province's code; null for the whole country. */
  region: string | null
  /** Its name: an address may hold either. */
  regionName?: string | null
  taxClass: 'standard' | 'reduced'
  /** Percent. */
  rate: number
  /** A region's rate that comes on top of the country's (Quebec's QST), not in its place. */
  onTop: boolean
  onShipping: boolean
}

export interface TaxLine {
  name: string
  rate: number
  taxable: number
  amount: number
}

export interface TaxInput {
  /** What each line costs after its own discount, as the store prices it (with or without the tax). */
  parts: { amount: number; taxClass: string | null | undefined }[]
  /** Taken off the whole order; it lowers every line in proportion. */
  discount?: number
  shipping?: number
  rates: TaxRate[]
  /** Where the order goes: the country's code, and the state as the address has it (a code or a name). */
  to: { country: string; region?: string | null }
  /** The store's own country. */
  home: string
  pricesIncludeTax: boolean
  currency: string
}

export interface OrderTax {
  lines: TaxLine[]
  /** What the tax is worked out on, shipping included. */
  taxable: number
  total: number
  /** What comes on top of the prices: 0 when they include the tax. */
  added: number
  /** Per line of the input, shipping left out; `rate` null where the store charges no tax. */
  parts: { rate: number | null; taxable: number; tax: number }[]
}

/** The tax a saved order, counter sale or quotation carries, as its papers print it. */
export interface PaperTax {
  lines: TaxLine[]
  included: boolean
  /** What it added to the total: 0 when the prices hold it. */
  added: number
}

/** Null for a paper under GST, and for one of a store that charged no tax. */
export function paperTax(row: { tax_lines?: unknown; prices_include_tax?: unknown }): PaperTax | null {
  const lines = Array.isArray(row.tax_lines) ? (row.tax_lines as TaxLine[]) : []
  if (!lines.length) return null
  const included = row.prices_include_tax !== false
  return { lines, included, added: included ? 0 : Math.round(lines.reduce((s, l) => s + l.amount, 0) * 1e4) / 1e4 }
}

const code = (v: string | null | undefined) => (v ?? '').trim().toUpperCase()
const fold = (v: string | null | undefined) => (v ?? '').normalize('NFD').replace(/\p{M}/gu, '').trim().toLowerCase()
const inEu = (country: string) => countryInfo(country)?.eu === true

/**
 * The rates for a class at a place. A region's rate stands in for the country's unless it comes on top. A class without
 * a rate of its own takes the standard one. Inside the EU a country without rates takes the store's own (the rule for a
 * small seller); anywhere else no rate means no tax.
 */
export function ratesFor(rates: TaxRate[], to: TaxInput['to'], home: string, taxClass: 'standard' | 'reduced'): TaxRate[] {
  const all = (country: string) => rates.filter(r => code(r.country) === country)
  let country = code(to.country)
  if (!all(country).length && country !== code(home) && inEu(country) && inEu(code(home))) country = code(home)
  const own = (list: TaxRate[]) => (list.some(r => r.taxClass === taxClass) ? list.filter(r => r.taxClass === taxClass) : list.filter(r => r.taxClass === 'standard'))
  const here = all(country)
  const state = country === code(to.country) ? fold(to.region) : ''
  const regional = state ? own(here.filter(r => r.region && (fold(r.region) === state || fold(r.regionName) === state))) : []
  return regional.some(r => !r.onTop) ? regional : [...own(here.filter(r => !r.region)), ...regional]
}

/** Splits an amount in proportion, to the minor unit, so that the shares add up to it. */
export function spread(total: number, weights: number[], currency: string): number[] {
  const unit = 10 ** currencyDigits(currency)
  const all = weights.reduce((s, w) => s + w, 0)
  if (!all) return weights.map(() => 0)
  const goal = Math.round(total * unit)
  const exact = weights.map(w => (goal * w) / all)
  const share = exact.map(Math.floor)
  const order = exact.map((e, i) => [e - share[i], i]).sort((a, b) => b[0] - a[0] || a[1] - b[1])
  for (let k = 0, left = goal - share.reduce((s, x) => s + x, 0); k < left; k++) share[order[k][1]]++
  return share.map(s => s / unit)
}

/** spread with no share above its cap: what is over goes to the shares that still have room, by their room; all of it at most the caps. */
export function spreadWithin(total: number, weights: number[], caps: number[], currency: string): number[] {
  const unit = 10 ** currencyDigits(currency)
  const room = caps.map(c => Math.max(0, Math.round(c * unit)))
  const whole = room.reduce((s, r) => s + r, 0)
  const share = spread(Math.min(Math.round(total * unit), whole) / unit, weights, currency).map(s => Math.round(s * unit))
  const over = share.reduce((s, x, i) => s + Math.max(0, x - room[i]), 0)
  if (!over) return share.map(s => s / unit)
  const kept = share.map((x, i) => Math.min(x, room[i]))
  const more = spread(over / unit, room.map((r, i) => r - kept[i]), currency).map(s => Math.round(s * unit))
  return kept.map((x, i) => (x + more[i]) / unit)
}

/** Takes a business discount off the lines it is agreed for (a percentage each); off all of them when none has one. */
export function lessBusiness(amounts: number[], percents: number[], discount: number, currency: string): number[] {
  const agreed = amounts.map((a, i) => a * (percents[i] || 0))
  const off = spreadWithin(discount, agreed.some(w => w > 0) ? agreed : amounts, amounts, currency)
  return amounts.map((a, i) => roundMoney(a - off[i], currency))
}

/**
 * Each goods line's part of an order's discounts, adding up to them: the business discount as lessBusiness takes it, the
 * coupon by what is left. No line's share is more than the line. A returned line gives back what was paid for it less this
 * share; an order change carries it.
 */
export function discountShares(amounts: number[], coupon: number, business: number, currency: string, percents: number[] = []): number[] {
  const left = lessBusiness(amounts, percents, business, currency)
  const off = spreadWithin(coupon, left, left, currency)
  return amounts.map((a, i) => roundMoney(a - left[i] + off[i], currency))
}

export function workOutTax({ parts, discount = 0, shipping = 0, rates, to, home, pricesIncludeTax, currency }: TaxInput): OrderTax {
  const money = (n: number) => roundMoney(n, currency)
  const off = spreadWithin(discount, parts.map(p => p.amount), parts.map(p => p.amount), currency)
  const left = parts.map((p, i) => money(p.amount - off[i]))
  const carriage = spread(shipping, left, currency)
  const standard = ratesFor(rates, to, home, 'standard')

  // Lines that share their rates are worked out together, so the tax is rounded once per rate and not once per line.
  const groups = new Map<string, { rates: { name: string; rate: number; onShipping: boolean }[]; at: number[] }>()
  parts.forEach((p, i) => {
    const cls = taxClassOf(p.taxClass)
    if (!standard.length || cls === 'exempt') return
    const own = cls === 'zero' ? [{ name: standard[0].name, rate: 0, onShipping: true }] : ratesFor(rates, to, home, cls)
    const key = own.map(r => `${r.name}|${r.rate}|${r.onShipping}`).join('+')
    const g = groups.get(key) ?? { rates: own, at: [] }
    g.at.push(i)
    groups.set(key, g)
  })

  const out: OrderTax = { lines: [], taxable: 0, total: 0, added: 0, parts: parts.map(() => ({ rate: null, taxable: 0, tax: 0 })) }
  const sum = (at: number[], of: number[]) => at.reduce((s, i) => s + of[i], 0)
  for (const g of groups.values()) {
    const goods = sum(g.at, left)
    const freight = sum(g.at, carriage)
    const onGoods = g.rates.reduce((s, r) => s + r.rate, 0) / 100
    const onFreight = g.rates.reduce((s, r) => s + (r.onShipping ? r.rate : 0), 0) / 100
    const netGoods = pricesIncludeTax ? goods / (1 + onGoods) : goods
    const netFreight = pricesIncludeTax ? freight / (1 + onFreight) : freight
    const amounts = g.rates.map(r => money((netGoods + (r.onShipping ? netFreight : 0)) * (r.rate / 100)))
    const tax = amounts.reduce((s, a) => s + a, 0)
    g.rates.forEach((r, k) => {
      const base = r.onShipping ? goods + freight : goods
      // With the tax in the price, a lone rate's base and tax add up to what is paid.
      const taxable = pricesIncludeTax ? (g.rates.length === 1 ? money(base - amounts[k]) : money(netGoods + (r.onShipping ? netFreight : 0))) : money(base)
      const line = out.lines.find(l => l.name === r.name && l.rate === r.rate)
      if (line) {
        line.taxable = money(line.taxable + taxable)
        line.amount = money(line.amount + amounts[k])
      } else out.lines.push({ name: r.name, rate: r.rate, taxable, amount: amounts[k] })
    })
    const goodsTax = money(netGoods * onGoods)
    const shares = spread(goodsTax, g.at.map(i => left[i]), currency)
    g.at.forEach((i, k) => {
      out.parts[i] = { rate: percent(onGoods * 100), taxable: money(pricesIncludeTax ? left[i] - shares[k] : left[i]), tax: shares[k] }
    })
    out.total = money(out.total + tax)
    out.taxable = money(out.taxable + (pricesIncludeTax ? goods + freight - tax : goods + freight))
  }
  out.lines.sort((a, b) => b.rate - a.rate)
  out.added = pricesIncludeTax ? 0 : out.total
  return out
}

/** A percentage without floating point dust: 5 + 9.975 = 14.975. */
const percent = (n: number) => Math.round(n * 1e4) / 1e4

export const TAX_RATES_SQL = `SELECT id::text AS id, name, country, region, region_name, tax_class, rate, on_top, on_shipping
  FROM tax_rates ORDER BY sort_order, created_at, id`

export const taxRateFromRow = (r: Record<string, unknown>): TaxRate & { id: string } => ({
  id: String(r.id),
  name: String(r.name),
  country: String(r.country),
  region: r.region ? String(r.region) : null,
  regionName: r.region_name ? String(r.region_name) : null,
  taxClass: r.tax_class === 'reduced' ? 'reduced' : 'standard',
  rate: Number(r.rate),
  onTop: r.on_top === true,
  onShipping: r.on_shipping !== false,
})
