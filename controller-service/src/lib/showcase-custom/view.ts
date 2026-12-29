import { WORKING_STAGES, type CustomDesign, type CustomView, type Price } from './types'

/** What the owner's page shows of a design: the price it was confirmed at, else (and while the wishes are open) `price`,
 *  what it costs now. */
export function customView(d: CustomDesign | null, price: Price | null): CustomView | null {
  if (!d) return null
  const changes = d.custom.changes
  const taken = d.stage === 'taken' || (d.stage === 'changing' && changes?.from === 'taken')
  return {
    id: d.id,
    stage: d.stage,
    working: WORKING_STAGES.includes(d.stage),
    wishes: d.wishes,
    price: d.stage === 'wishes' ? price : (d.custom.price ?? price),
    paid: d.charged,
    refunded: !!d.refundedAt,
    openings: (d.custom.openings ?? []).map(o => ({ name: o.name, idea: o.idea })),
    chosen: typeof d.custom.chosen === 'number' ? d.custom.chosen : null,
    changesLeft: changes?.done ? 0 : 1,
    changes: changes?.wishes ?? [],
    live: taken ? (d.custom.live ?? 'new') : null,
    look: d.custom.look ? { checked: d.custom.look.checked, repaired: d.custom.look.repaired.length } : null,
    code: d.error,
    createdAt: d.createdAt,
    readyAt: d.readyAt,
  }
}
