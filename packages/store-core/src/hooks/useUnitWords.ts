'use client'

import { useLocale, useTranslations } from 'next-intl'
import { ltrText, ownWayText } from '@jeffi/i18n'
import { unitSymbol } from '@jeffi/api-contracts'
import { sellingUnitPrice } from '@jeffi/api-contracts/src/selling-units'
import { useUnitWord } from '@/components/shared/UnitLabel'
import { useStoreFormatters } from '@/hooks/useStoreFormatters'
import { useStoreIsIndia } from '@/hooks/useStoreIsIndia'
import type { ProductUnitRow } from '@/lib/catalog/option-units'
import { normUnit } from '@/lib/catalog/selling-unit'
import { getUnitDef, siBaseUnit, type Dimension } from '@/lib/catalog/units'

const WITH_PLURAL = ['pc', 'box', 'pack', 'set', 'pair', 'roll', 'sheet', 'bundle', 'case', 'kit', 'dozen']
const SHORT_FOR_PIECE = /^(pcs?|nos?|ea)\.?$/i

const dimensionOf = (u: ProductUnitRow) => (u.dimension && u.dimension !== 'custom' ? u.dimension : 'count') as Dimension

/** The measured unit of the list it is (m, kg, m2); null for a counted one, and for a typed one such as a roll of 25 m. */
function measured(u: ProductUnitRow): string | null {
  const dim = dimensionOf(u)
  if (dim === 'count' || u.conversion_meta?.custom_unit) return null
  return [u.unit, normUnit(u.unit)].find(k => getUnitDef(dim, k)) ?? null
}

/** Whether a name has the number in it: "Box of 100", "Roll 25 m", "Sheet 4x8 ft"; not the 10 of "M10". */
const says = (name: string, n: number) =>
  [...name.replace(/(^|[^\p{L}\p{M}])x(?=\d)/giu, '$1 ').matchAll(/(?:^|[^\p{L}\p{M}\d.,])(\d+(?:[.,]\d+)*)/gu)].some(
    ([, x]) => Number(x.replace(/,/g, '')) === n || Number(x.replace(',', '.')) === n
  )

/**
 * A selling unit in words, the same wherever staff meet one: what it is and holds, its price, how many can be bought, how
 * much of it is in stock, its rules. Prices are per piece, metre, m², litre or kg, as they are typed on a product.
 */
export function useUnitWords() {
  const t = useTranslations('admin.commerce')
  const locale = useLocale()
  const f = useStoreFormatters()
  const india = useStoreIsIndia()
  const unitWord = useUnitWord()

  const num = (n: number) => f.number(n, { maximumFractionDigits: 4 })
  // Worked out from the sides or another measure, so rounded: 4 × 8 ft is 2.97 m².
  const total = (n: number, dim: Dimension) => `${f.number(n, { maximumFractionDigits: n < 1 ? 4 : 2 })} ${unitSymbol(siBaseUnit(dim)?.key, dim)}`
  const measure = (key: string, dim: Dimension) => (key === 'm' ? t('unitWords.metre') : key === 'L' ? t('unitWords.litre') : unitSymbol(key, dim))
  const pieces = (n: number) => t('unitWords.counted.pc', { count: n, quantity: num(n) })

  /** One of it, inside a sentence: "box", "piece", "metre". */
  const one = (u: ProductUnitRow) => {
    const key = measured(u)
    if (key) return measure(key, dimensionOf(u))
    return SHORT_FOR_PIECE.test(u.unit.trim()) ? t('unitWords.piece') : ownWayText(unitWord(u.unit.trim(), u.dimension), locale)
  }

  /** So many of it: "2 boxes", "0.5 m", "3 × Jumbo". */
  const amount = (n: number, u: ProductUnitRow) => {
    const key = measured(u)
    if (key) return ltrText(`${num(n)} ${unitSymbol(key, u.dimension)}`, locale)
    const word = normUnit(u.unit)
    // i18n-keys: admin.commerce.unitWords.counted.*
    return WITH_PLURAL.includes(word)
      ? t(`unitWords.counted.${word}`, { count: n, quantity: num(n) })
      : t('unitWords.counted.other', { quantity: num(n), unit: ownWayText(u.unit, locale) })
  }

  /** What it is and what it holds: "Box of 10 pieces". The merchant's own name wins; what it says already isn't said twice. */
  const name = (u: ProductUnitRow): string => {
    const label = u.display_label?.trim() ?? ''
    const own = SHORT_FOR_PIECE.test(label) ? '' : label
    const [raw, dim, factor] = [own || u.unit.trim(), dimensionOf(u), Number(u.factor) || 1]
    const key = measured(u)
    if (key) {
      const unit = measure(key, dim)
      if (!own) return t('unitWords.per', { unit })
      const named = own.toLowerCase().split(/[^\p{L}\p{M}\d²³]+/u).some(w => normUnit(w) === normUnit(key) || w === unit.toLowerCase())
      return named ? ownWayText(own, locale) : `${ownWayText(own, locale)} (${t('unitRules.perUnit', { unit })})`
    }
    const typed = one(u)
    const word = own ? ownWayText(own, locale) : typed.charAt(0).toLocaleUpperCase(locale) + typed.slice(1)
    const holds = (content: string) =>
      /\d|[^\p{L}\p{M}]$/u.test(raw) || ['pc', 'pair', 'dozen'].includes(normUnit(raw)) ? `${word} (${content})` : t('unitWords.of', { name: word, content })

    const size = u.conversion_meta?.custom_unit ? u.conversion_meta : null
    const sides = size ? [size.length, size.width, size.height].map(Number).filter(n => n > 0) : []
    if (!sides.length) {
      if (factor === 1 || says(raw, factor)) return word
      return holds(dim === 'count' ? pieces(factor) : ltrText(total(factor, dim), locale))
    }
    const measures = ltrText(`${sides.map(num).join(' × ')} ${unitSymbol(size!.dim_unit)}`, locale)
    const inAll = ltrText(total(factor, dim), locale)
    const named = sides.every(n => says(raw, n))
    if (sides.length > 1) {
      if (says(raw, Number(factor.toFixed(2)))) return named ? word : `${word} (${measures})`
      return `${word}${named ? '' : ` ${measures}`} (${inAll})`
    }
    const also = size!.dim_unit === siBaseUnit(dim)?.key ? '' : ` (${inAll})`
    return (named ? word : holds(measures)) + also
  }

  /** What a typed price is for, inside a sentence: the unit itself when it holds one, else "piece", "metre", "m²". */
  const basis = (u: ProductUnitRow) => {
    const dim = dimensionOf(u)
    if (Number(u.factor) === 1) return one(u)
    return dim === 'count' ? t('unitWords.piece') : measure(siBaseUnit(dim)!.key, dim)
  }

  /** "₹236.00 per box", and what one piece of it costs when it holds several. */
  const price = (u: ProductUnitRow, perOne: number) => {
    const say = (n: number, unit: string) => t('unitWords.price', { price: f.money(n), unit })
    return {
      unit: say(sellingUnitPrice(perOne, u.factor), one(u)),
      one: Number(u.factor) === 1 ? null : say(perOne, basis(u)),
    }
  }

  /** For under the price of one piece: what the unit costs, "₹236.00 per box". Null when it holds only one, or has no price. */
  const packPrice = (u: ProductUnitRow | undefined, perOne: unknown, from = false): string | null => {
    if (!u || Number(u.factor) === 1 || !(Number(perOne) > 0)) return null
    const { unit } = price(u, Number(perOne))
    return from ? t('products.abroad.fromPrice', { price: unit }) : unit
  }

  /** Least, most and steps; nothing where there is no limit. */
  const limits = (u: ProductUnitRow): string[] => {
    const [min, step] = [Number(u.min_qty ?? 1), Number(u.qty_step ?? 1)]
    return [
      min !== step && t('unitWords.atLeast', { amount: amount(min, u) }),
      u.max_qty != null && t('unitWords.atMost', { amount: amount(Number(u.max_qty), u) }),
      step !== 1 && t('unitWords.steps', { amount: amount(step, u) }),
    ].filter((x): x is string => !!x)
  }

  /** The stock in packs, for beside its number: "= 24 boxes", "less than 1 box". Null for single pieces and measured units. */
  const packs = (u: ProductUnitRow | undefined, quantity: number): string | null => {
    const factor = Number(u?.factor) || 1
    if (!u || !(quantity > 0) || factor <= 1 || dimensionOf(u) !== 'count') return null
    const whole = Math.floor(quantity / factor + 1e-9)
    if (!whole) return t('unitWords.lessThanOne', { unit: one(u) })
    const rest = Number((quantity - whole * factor).toFixed(4))
    return `= ${rest > 0 ? t('unitWords.rest', { packs: amount(whole, u), pieces: pieces(rest) }) : amount(whole, u)}`
  }

  /** "240 pieces = 24 boxes". Stock counts pieces for counted units, and the unit itself for measured ones: "40 rolls". */
  const stock = (u: ProductUnitRow, quantity: number): string | null => {
    if (quantity > 0 && dimensionOf(u) !== 'count') return amount(quantity, u)
    const inPacks = packs(u, quantity)
    return inPacks && `${pieces(quantity)} ${quantity < Number(u.factor) ? `(${inPacks})` : inPacks}`
  }

  /** The rules switched on, one sentence each. A tier's price is typed before GST in India. */
  const rules = (u: ProductUnitRow): string[] =>
    (u.rules ?? [])
      .filter(r => r.is_active !== false)
      .flatMap(r => {
        if (r.rule_type === 'bonus_qty' && r.config?.buy) return [t('unitWords.bonus', { buy: amount(Number(r.config.buy), u), extra: num(Number(r.config.get_extra)) })]
        if (r.rule_type !== 'tiered_price' || !Array.isArray(r.config?.tiers)) return []
        return [...r.config.tiers]
          .sort((a, b) => a.min_qty - b.min_qty)
          .map(tier =>
            t(india ? 'unitWords.tierExGst' : 'unitWords.tier', {
              amount: amount(Number(tier.min_qty), u),
              price: t('unitWords.price', { price: f.money(Number(tier.price)), unit: one(u) }),
            })
          )
      })

  return { name, one, amount, basis, price, packPrice, limits, packs, stock, rules }
}
