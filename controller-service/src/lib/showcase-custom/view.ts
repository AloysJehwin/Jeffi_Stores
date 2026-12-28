import { CUSTOM_PRICE_INR } from './switch'
import { WORKING_STAGES, type CustomDesign, type CustomView } from './types'

/** What the owner's page shows of a design. */
export function customView(d: CustomDesign | null): CustomView | null {
  if (!d) return null
  const changes = d.custom.changes
  const taken = d.stage === 'taken' || (d.stage === 'changing' && changes?.from === 'taken')
  return {
    id: d.id,
    stage: d.stage,
    working: WORKING_STAGES.includes(d.stage),
    wishes: d.wishes,
    priceInr: CUSTOM_PRICE_INR,
    paidInr: d.chargedInr,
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
