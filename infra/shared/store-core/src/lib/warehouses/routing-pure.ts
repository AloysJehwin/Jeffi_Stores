import type { RoutingCandidate, RoutingLine, RoutingResult, RoutingSettings } from './types'

// Pure routing maths (no database): which candidate warehouse holds most of an order's lines.

/** A product-level assignment (null variant) covers all its variants; a variant row covers its own. */
export function holdsLine(c: RoutingCandidate, l: RoutingLine): { held: boolean; stock: number | null } {
  let held = false
  let stock: number | null = null
  for (const h of c.holds) {
    if (h.productId !== l.productId) continue
    const covers =
      h.variantId == null ||
      (h.variantId === l.variantId && (h.subVariantId == null || h.subVariantId === l.subVariantId))
    if (!covers) continue
    held = true
    if (h.stock != null) stock = Math.max(stock ?? 0, h.stock)
  }
  return { held, stock }
}

/** Longest shared leading digits, then the smaller numeric gap wins; no pincode on either side loses. */
export function pincodeCloseness(a: string | null, b: string | null): { shared: number; gap: number } {
  if (!a || !b) return { shared: -1, gap: Number.MAX_SAFE_INTEGER }
  let shared = 0
  while (shared < Math.min(a.length, b.length) && a[shared] === b[shared]) shared++
  return { shared, gap: Math.abs((parseInt(a, 10) || 0) - (parseInt(b, 10) || 0)) }
}

export function pickWarehouse(
  lines: RoutingLine[],
  candidates: RoutingCandidate[],
  shipToPincode: string | null,
  settings: RoutingSettings
): RoutingResult {
  const total = lines.length
  const def = candidates.find(c => c.isDefault) ?? null
  const perItem = lines.map(l => ({
    orderItemId: l.orderItemId,
    warehouseIds: candidates.filter(c => holdsLine(c, l).held).map(c => c.id),
  }))
  const counts = candidates.map(c => ({
    c,
    lines: lines.filter(l => holdsLine(c, l).held).length,
    covered: lines.filter(l => {
      const h = holdsLine(c, l)
      return h.held && (h.stock == null || h.stock >= l.quantity)
    }).length,
  }))
  const perWarehouse = counts.filter(x => x.lines > 0).map(x => ({ warehouseId: x.c.id, lines: x.lines }))
  const out = (id: string | null, n: number): RoutingResult => ({ warehouseId: id, lines: n, total, perWarehouse, perItem })

  if (settings.strategy === 'default') return def ? out(def.id, counts.find(x => x.c.id === def.id)?.lines ?? 0) : out(null, 0)

  const best = Math.max(0, ...counts.map(x => x.lines))
  if (best === 0) return settings.fallbackToDefault && def ? out(def.id, 0) : out(null, 0)
  let tied = counts.filter(x => x.lines === best)
  for (const rule of settings.tieBreakers) {
    if (tied.length < 2) break
    if (rule === 'stock') {
      const top = Math.max(...tied.map(x => x.covered))
      tied = tied.filter(x => x.covered === top)
    } else if (rule === 'pincode') {
      const scored = tied.map(x => ({ x, p: pincodeCloseness(x.c.pincode, shipToPincode) }))
      const share = Math.max(...scored.map(s => s.p.shared))
      const gap = Math.min(...scored.filter(s => s.p.shared === share).map(s => s.p.gap))
      tied = scored.filter(s => s.p.shared === share && s.p.gap === gap).map(s => s.x)
    } else if (rule === 'default') {
      const d = tied.filter(x => x.c.isDefault)
      if (d.length) tied = d
    }
  }
  return out(tied[0].c.id, best)
}
