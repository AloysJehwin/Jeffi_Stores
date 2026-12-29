import type { AreaDefs, CardDef } from './types'

// Finance (overview, P&L, cash flow, payables, receivables, settlements, COD, disputes, AI and message costs), GST returns,
// invoices and the store's wallet.

const LIST: CardDef = { page: 'list' }
const DERIVED: CardDef = { page: 'derived' }
const EXTERNAL: CardDef = { page: 'external' }

export const MONEY_DEFS: AreaDefs = {
  'financial.ai_costs.kpis': { i0: DERIVED, i1: DERIVED, i3: DERIVED, i4: DERIVED },
  'financial.ai_costs.charts': { i0_wide: DERIVED, i0_narrow: DERIVED },
  'financial.bank.kpis': { i0: DERIVED, i1: DERIVED, i2: DERIVED, i3: DERIVED, i4: DERIVED },
  'financial.cashflow.kpis': { i0: DERIVED, i1: DERIVED, i2: DERIVED, i3: DERIVED, i4: DERIVED },
  'financial.cashflow.charts': { i0_wide: DERIVED, i0_narrow: DERIVED },
  // COD cash by where it is: ordered, collected at the door, with the store.
  'financial.cod_remittance.kpis': { i0: { m: 'cod.collected' }, i1: { m: 'cod.pending' }, i2: { m: 'cod.remitted' } },
  'financial.cod_remittance.charts': { i0_wide: DERIVED, i0_narrow: DERIVED },
  // Every dispute, whatever the period.
  'financial.disputes.kpis': {
    i0: { m: 'disputes.open_amount' },
    i1: { m: 'disputes.due_soon' },
    i2: { m: 'disputes.lost_amount' },
    i3: { m: 'disputes.won' },
  },
  'financial.marketplace_settlements.kpis': { i0: DERIVED, i1: DERIVED, i2: DERIVED, i3: DERIVED },
  'financial.messaging.kpis': { i0: DERIVED, i1: DERIVED, i2: DERIVED, i3: DERIVED, i4: DERIVED, i5: DERIVED },
  'financial.messaging.charts': { i0_wide: DERIVED, i0_narrow: DERIVED },
  // Sums across orders, cash sales, expenses, refunds and the ledger worked out in code.
  'financial.overview.kpis': {
    i0: DERIVED,
    i1: DERIVED,
    i2: DERIVED,
    i3: DERIVED,
    i4: DERIVED,
    i5: DERIVED,
    i6: DERIVED,
    i7: DERIVED,
    i8: DERIVED,
    i9: DERIVED,
    i10: DERIVED,
  },
  'financial.overview.attention': { i0: LIST },
  'financial.overview.trend': { i0_wide: DERIVED, i0_narrow: DERIVED },
  'financial.overview.aging': { i0: DERIVED, i1: DERIVED },
  'financial.overview.charts': { i0: DERIVED, i1: DERIVED, i2: DERIVED },
  'financial.overview.top_payables': { i0: LIST },
  // Profit and loss from several sources (sales, cost of goods, expenses), worked out in code.
  'financial.pl.kpis': { i0: DERIVED, i1: DERIVED, i2: DERIVED, i3: DERIVED, i4: DERIVED, i5: DERIVED, i6: DERIVED, i7: DERIVED },
  'financial.pl.charts': { i0_wide: DERIVED, i0_narrow: DERIVED },
  'financial.pl.monthly': { i0: DERIVED },
  'financial.pl.kpis_2': { i0: DERIVED, i1: DERIVED, i2: DERIVED, i3: DERIVED, i4: DERIVED, i5: DERIVED, i6: DERIVED, i7: DERIVED },
  'financial.pl.charts_2': { i0: DERIVED },
  'financial.payables.kpis': { i0: DERIVED, i1: DERIVED, i2: DERIVED, i3: DERIVED, i4: DERIVED },
  'financial.payables.charts': { i0_wide: DERIVED, i0_narrow: DERIVED },
  // Settled and fees by settlement date; awaiting and transfers come from other tables.
  'financial.razorpay_settlements.kpis': { i0: { m: 'settlements.amount' }, i1: { m: 'settlements.fees' }, i2: DERIVED, i3: DERIVED },
  'financial.receivables.kpis': { i0: DERIVED, i1: DERIVED, i2: DERIVED, i3: DERIVED },
  'financial.receivables.charts': { i0_wide: DERIVED, i0_narrow: DERIVED },
  'financial.route_payouts.kpis': { i0: DERIVED, i1: DERIVED, i2: DERIVED, i3: DERIVED, i4: DERIVED, i5: DERIVED },
  'financial.transactions.kpis': { i0: DERIVED, i1: DERIVED, i2: DERIVED, i3: DERIVED },
  'financial.transactions.charts': { i0_wide: DERIVED, i0_narrow: DERIVED },
  'financial.payables.detail.kpis': { i0: DERIVED, i1: DERIVED, i2: DERIVED },
  // GST return figures (GSTR-1, GSTR-3B, input credit) built in code from invoices and bills.
  'gst.returns.kpis': { i0: DERIVED, i1: DERIVED, i2: DERIVED, i3: DERIVED, i4: DERIVED, i5: DERIVED },
  'gst.returns.kpis_2': { i0: DERIVED, i1: DERIVED, i2: DERIVED, i3: DERIVED },
  'gst.returns.kpis_3': { i0: DERIVED, i1: DERIVED, i2: DERIVED, i3: DERIVED },
  'gst.returns.kpis_4': { i0: DERIVED, i1: DERIVED, i2: DERIVED, i3: DERIVED },
  // Order and cash-sale invoices together: no one cube holds both.
  'invoices.overview.kpis': {
    i0: DERIVED,
    i1: DERIVED,
    i2: DERIVED,
    i3: DERIVED,
    i4: DERIVED,
    i5: DERIVED,
    i6: DERIVED,
    i7: DERIVED,
    i8: DERIVED,
    i9: DERIVED,
  },
  'invoices.overview.attention': { i0: LIST, i1: LIST },
  'invoices.overview.trend': { i0: DERIVED },
  'invoices.overview.charts': { i0: DERIVED, i1: DERIVED, i2: DERIVED },
  'invoices.overview.lists': { i0: LIST, i1: LIST },
  // The store's wallet with the platform: the platform's ledger, not the store's own tables.
  'wallet.overview.kpis': { i0: EXTERNAL, i1: EXTERNAL, i2: EXTERNAL },
}
