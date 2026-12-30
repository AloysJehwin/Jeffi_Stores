import { queryMany } from '@/lib/shared/db'
import { optionDelivery, NO_OPTION_DELIVERY, type OptionDelivery } from '@/lib/shipping/option-delivery'

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

type Line = { variantId?: string | null; subVariantId?: string | null }
type Row = { id: string; vd: number | null; vc: string | null; sd: number | null; sc: string | null }

/** Each line's option extras, read from the database (never from the caller), in the lines' order. */
export async function loadOptionDelivery(lines: Line[]): Promise<OptionDelivery[]> {
  const subIds = [...new Set(lines.map(l => l.subVariantId).filter((id): id is string => !!id && UUID.test(id)))]
  const varIds = [...new Set(lines.filter(l => !l.subVariantId).map(l => l.variantId).filter((id): id is string => !!id && UUID.test(id)))]
  if (!subIds.length && !varIds.length) return lines.map(() => NO_OPTION_DELIVERY)
  const [subs, vars] = await Promise.all([
    subIds.length
      ? queryMany<Row>(
          `SELECT sv.id::text AS id, sv.extra_delivery_days AS sd, sv.extra_delivery_charge AS sc,
                  pv.extra_delivery_days AS vd, pv.extra_delivery_charge AS vc
           FROM product_sub_variants sv LEFT JOIN product_variants pv ON pv.id = sv.variant_id
           WHERE sv.id = ANY($1::uuid[])`,
          [subIds]
        )
      : [],
    varIds.length
      ? queryMany<Row>(
          `SELECT id::text AS id, extra_delivery_days AS vd, extra_delivery_charge AS vc, NULL::int AS sd, NULL::numeric AS sc
           FROM product_variants WHERE id = ANY($1::uuid[])`,
          [varIds]
        )
      : [],
  ])
  const bySub = new Map((subs ?? []).map(r => [r.id, r]))
  const byVar = new Map((vars ?? []).map(r => [r.id, r]))
  return lines.map(l => {
    const r = l.subVariantId ? bySub.get(l.subVariantId) : l.variantId ? byVar.get(l.variantId) : undefined
    if (!r) return NO_OPTION_DELIVERY
    return optionDelivery({ extra_delivery_days: r.vd, extra_delivery_charge: r.vc }, { extra_delivery_days: r.sd, extra_delivery_charge: r.sc })
  })
}
