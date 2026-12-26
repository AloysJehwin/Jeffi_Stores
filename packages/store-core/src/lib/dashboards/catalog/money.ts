import { MARKETPLACE_SOURCES, payoutStoreFactor } from '@/lib/marketplace/sources'
import type { Cube, Measure } from './types'

// Payments, refunds, disputes, settlements, expenses, cash sales and AI spend.

const m = (cube: string, id: string, group: string, expr: string, format: Measure['format'], time: string | null, extra: Partial<Measure> = {}): Measure => ({
  id: `${cube}.${id}`,
  cube,
  group,
  expr,
  format,
  time,
  ...extra,
})

const CAPTURED = `pay.status IN ('captured', 'paid', 'success', 'completed', 'split')`

export const paymentsCube: Cube = {
  id: 'payments',
  scope: 'financial:read',
  from: 'payments pay',
  time: { created: { sql: 'COALESCE(pay.captured_at, pay.created_at)', type: 'ts' } },
  dims: {
    status: { sql: `COALESCE(pay.status, 'unknown')`, kind: 'text', label: 'paymentResult' },
    method: { sql: `COALESCE(NULLIF(pay.gateway_method, ''), NULLIF(pay.payment_method, ''), 'unknown')`, kind: 'text', label: 'paymentMethod' },
    gateway: { sql: `COALESCE(NULLIF(pay.payment_gateway, ''), 'manual')`, kind: 'text', label: 'gateway' },
    card_network: { sql: `COALESCE(NULLIF(pay.card_network, ''), '-')`, kind: 'text', label: 'cardNetwork' },
    bank: { sql: `COALESCE(NULLIF(pay.bank, ''), '-')`, kind: 'text', label: 'bank' },
    wallet: { sql: `COALESCE(NULLIF(pay.wallet, ''), '-')`, kind: 'text', label: 'wallet' },
  },
}

export const paymentMeasures: Measure[] = [
  m('payments', 'count', 'payments', 'COUNT(*)', 'count', 'created'),
  m('payments', 'collected', 'payments', `COALESCE(SUM(pay.amount) FILTER (WHERE ${CAPTURED}), 0)`, 'money', 'created'),
  m('payments', 'failed', 'payments', `COUNT(*) FILTER (WHERE pay.status = 'failed')`, 'count', 'created', { better: 'down' }),
  m('payments', 'success_rate', 'payments', `(COUNT(*) FILTER (WHERE ${CAPTURED}))::numeric / NULLIF(COUNT(*), 0)`, 'pct', 'created'),
  m('payments', 'fees', 'payments', 'COALESCE(SUM(pay.fee), 0)', 'money', 'created', { better: 'down' }),
  m('payments', 'fee_tax', 'payments', 'COALESCE(SUM(pay.tax), 0)', 'money', 'created', { better: 'down' }),
]

export const refundsCube: Cube = {
  id: 'refunds',
  scope: 'financial:read',
  from: 'payment_refunds rf',
  time: { created: { sql: 'rf.created_at', type: 'ts' }, processed: { sql: 'rf.processed_at', type: 'ts' } },
  dims: {
    status: { sql: 'rf.status', kind: 'enum', label: 'refundStatus', values: ['pending', 'processed', 'failed'] },
    purpose: { sql: `COALESCE(NULLIF(rf.purpose, ''), 'other')`, kind: 'text', label: 'purpose' },
    speed: { sql: `COALESCE(NULLIF(rf.speed_processed, ''), NULLIF(rf.speed_requested, ''), 'normal')`, kind: 'text', label: 'speed' },
  },
}

export const refundMeasures: Measure[] = [
  m('refunds', 'count', 'refunds', 'COUNT(*)', 'count', 'created', { better: 'down' }),
  m('refunds', 'amount', 'refunds', `COALESCE(SUM(rf.amount) FILTER (WHERE rf.status = 'processed'), 0)`, 'money', 'processed', { better: 'down' }),
  m('refunds', 'pending', 'refunds', `COUNT(*) FILTER (WHERE rf.status = 'pending')`, 'count', null, { better: 'down' }),
  m('refunds', 'failed', 'refunds', `COUNT(*) FILTER (WHERE rf.status = 'failed')`, 'count', 'created', { better: 'down' }),
]

export const disputesCube: Cube = {
  id: 'disputes',
  scope: 'financial:read',
  from: 'payment_disputes pd',
  time: { created: { sql: 'pd.created_at', type: 'ts' } },
  dims: {
    status: { sql: `COALESCE(pd.status, 'open')`, kind: 'text', label: 'disputeStatus' },
    phase: { sql: `COALESCE(pd.phase, '-')`, kind: 'text', label: 'phase' },
    reason: { sql: `COALESCE(NULLIF(pd.reason_code, ''), 'Unknown')`, kind: 'text', label: 'reason' },
  },
}

export const disputeMeasures: Measure[] = [
  m('disputes', 'count', 'refunds', 'COUNT(*)', 'count', 'created', { better: 'down' }),
  m('disputes', 'amount', 'refunds', 'COALESCE(SUM(pd.amount), 0)', 'money', 'created', { better: 'down' }),
  m('disputes', 'deducted', 'refunds', 'COALESCE(SUM(pd.amount_deducted), 0)', 'money', 'created', { better: 'down' }),
  m('disputes', 'open', 'refunds', `COUNT(*) FILTER (WHERE pd.closed_at IS NULL)`, 'count', null, { better: 'down' }),
]

export const settlementsCube: Cube = {
  id: 'settlements',
  scope: 'financial:read',
  from: 'razorpay_settlements rs',
  time: { settled: { sql: 'rs.settled_at', type: 'ts' } },
  dims: {
    status: { sql: `COALESCE(rs.status, '-')`, kind: 'text', label: 'settlementStatus' },
    account: { sql: `COALESCE(rs.account, 'main')`, kind: 'text', label: 'account' },
  },
}

export const settlementMeasures: Measure[] = [
  m('settlements', 'count', 'settlements', 'COUNT(*)', 'count', 'settled'),
  m('settlements', 'amount', 'settlements', 'COALESCE(SUM(rs.amount), 0)', 'money', 'settled'),
  m('settlements', 'fees', 'settlements', 'COALESCE(SUM(rs.fees), 0)', 'money', 'settled', { better: 'down' }),
  m('settlements', 'tax', 'settlements', 'COALESCE(SUM(rs.tax), 0)', 'money', 'settled', { better: 'down' }),
]

export const channelPayoutsCube: Cube = {
  id: 'channel_payouts',
  scope: 'financial:read',
  from: 'marketplace_settlements ms',
  time: { settled: { sql: 'COALESCE(ms.settled_on, ms.period_end)', type: 'date' } },
  dims: { channel: { sql: 'ms.channel', kind: 'enum', label: 'channel', values: [...MARKETPLACE_SOURCES] } },
}

// In the store's currency; a payout in another one without its value there adds nothing.
const F = payoutStoreFactor('ms')

export const channelPayoutMeasures: Measure[] = [
  m('channel_payouts', 'gross', 'settlements', `COALESCE(SUM(ms.gross * ${F}), 0)`, 'money', 'settled'),
  m('channel_payouts', 'commission', 'settlements', `COALESCE(SUM(ms.commission * ${F}), 0)`, 'money', 'settled', { better: 'down' }),
  m('channel_payouts', 'fees', 'settlements', `COALESCE(SUM(ms.fees * ${F}), 0)`, 'money', 'settled', { better: 'down' }),
  m('channel_payouts', 'refunds', 'settlements', `COALESCE(SUM(ms.refunds * ${F}), 0)`, 'money', 'settled', { better: 'down' }),
  m('channel_payouts', 'net', 'settlements', `COALESCE(SUM(ms.net_amount * ${F}), 0)`, 'money', 'settled'),
]

export const expensesCube: Cube = {
  id: 'expenses',
  scope: 'financial:read',
  from: 'expenses ex',
  time: { dated: { sql: 'ex.expense_date', type: 'date' }, due: { sql: 'ex.due_date', type: 'date' } },
  dims: {
    status: { sql: `COALESCE(ex.status, 'unpaid')`, kind: 'text', label: 'expenseStatus' },
    supplier: { sql: `COALESCE(NULLIF(ex.supplier_name, ''), 'Unknown')`, kind: 'text', label: 'supplier' },
  },
}

export const expenseMeasures: Measure[] = [
  m('expenses', 'count', 'expenses', 'COUNT(*)', 'count', 'dated'),
  m('expenses', 'amount', 'expenses', 'COALESCE(SUM(ex.total_amount), 0)', 'money', 'dated', { better: 'down' }),
  m('expenses', 'tax', 'expenses', 'COALESCE(SUM(ex.tax_amount), 0)', 'money', 'dated'),
  m('expenses', 'due', 'expenses', `COALESCE(SUM(ex.total_amount) FILTER (WHERE ex.status IS DISTINCT FROM 'paid'), 0)`, 'money', 'due', { better: 'down' }),
]

export const cashSalesCube: Cube = {
  id: 'cash_sales',
  scope: 'invoices:read',
  from: 'cash_sales cs',
  where: `cs.status IS DISTINCT FROM 'cancelled'`,
  time: { created: { sql: 'COALESCE(cs.invoice_date, cs.created_at)', type: 'ts' } },
  dims: {
    payment_mode: { sql: `COALESCE(NULLIF(cs.payment_mode, ''), 'cash')`, kind: 'text', label: 'paymentMode' },
    payment_status: { sql: `COALESCE(NULLIF(cs.payment_status, ''), 'paid')`, kind: 'text', label: 'paymentStatus' },
  },
}

export const cashSaleMeasures: Measure[] = [
  m('cash_sales', 'count', 'invoices', 'COUNT(*)', 'count', 'created'),
  m('cash_sales', 'value', 'invoices', 'COALESCE(SUM(cs.total_amount), 0)', 'money', 'created'),
  m('cash_sales', 'tax', 'gst', 'COALESCE(SUM(cs.tax_amount), 0)', 'money', 'created', { scope: 'gst:read' }),
  m('cash_sales', 'avg_value', 'invoices', 'AVG(cs.total_amount)', 'money', 'created'),
]

export const aiCube: Cube = {
  id: 'ai',
  scope: 'financial:read',
  from: 'ai_usage au',
  time: { created: { sql: 'au.created_at', type: 'ts' } },
  dims: {
    feature: { sql: `COALESCE(NULLIF(au.feature, ''), 'other')`, kind: 'text', label: 'feature' },
    capability: { sql: `COALESCE(NULLIF(au.capability, ''), 'text')`, kind: 'text', label: 'capability' },
    status: { sql: `COALESCE(NULLIF(au.status, ''), 'ok')`, kind: 'text', label: 'callStatus' },
  },
}

export const aiMeasures: Measure[] = [
  m('ai', 'calls', 'ai', 'COUNT(*)', 'count', 'created'),
  m('ai', 'spend', 'ai', 'COALESCE(SUM(au.price_inr), 0)', 'charge', 'created', { better: 'down' }),
  m('ai', 'latency', 'ai', 'AVG(au.latency_ms)', 'number', 'created', { better: 'down' }),
]
