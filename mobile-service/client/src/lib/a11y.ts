import { getTranslations } from '../i18n'
import { money } from './format'
import { cardPrice } from './pack'
import { currentRegion } from '../stores/regionStore'
import type { SoldPack } from '../../../../infra/shared/api-contracts/src/sold-as'

/** One spoken label for a product tile: "Drill, ₹1,499.00, MRP ₹1,999.00, 25% off, In stock" ("Was …" outside India). */
export function productLabel(p: {
  name: string
  price?: number | string | null
  from?: boolean
  pack?: SoldPack | null
  mrp?: number | string | null
  discountPct?: number
  stock?: string | null
  extra?: (string | null | false | undefined)[]
}): string {
  const price = p.price != null ? Number(p.price) : null
  const mrp = p.mrp != null ? Number(p.mrp) : null
  const tr = getTranslations('mobile.home')
  return [
    p.name,
    price != null ? cardPrice(price, { hasVariants: p.from, pack: p.pack }, text => tr('fromPrice', { price: text })) : null,
    mrp != null && price != null && mrp > price ? (currentRegion().isIndia ? tr('mrpPrice', { price: money(mrp) }) : tr('wasPrice', { price: money(mrp) })) : null,
    p.discountPct ? tr('percentOff', { percent: p.discountPct }) : null,
    p.stock,
    ...(p.extra ?? []),
  ]
    .filter(Boolean)
    .join(', ')
}
