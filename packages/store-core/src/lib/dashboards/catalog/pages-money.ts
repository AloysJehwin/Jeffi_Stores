import type { Cube, Measure } from './types'

// Finance tab values (COD remittance, disputes) the catalog had no measure for.

const m = (cube: string, id: string, group: string, expr: string, format: Measure['format'], time: string | null, extra: Partial<Measure> = {}): Measure => ({
  id: `${cube}.${id}`,
  cube,
  group,
  expr,
  format,
  time,
  ...extra,
})

// COD orders by where their cash is (LIVE_COD and DAY of lib/finance/cod-remittance): ordered, collected at the door, with the store.
const COLLECTED_ON = 'COALESCE(o.delivered_at, o.created_at)'

export const codCube: Cube = {
  id: 'cod',
  scope: 'financial:read',
  from: 'orders o',
  where: `o.payment_mode = 'cod' AND o.status NOT IN ('cancelled', 'returned', 'draft')`,
  time: {
    ordered: { sql: 'o.created_at', type: 'ts' },
    collected: { sql: COLLECTED_ON, type: 'ts' },
    remitted: { sql: `COALESCE(o.cod_remitted_at, o.paid_at, ${COLLECTED_ON})`, type: 'ts' },
  },
  dims: {},
}

const codMeasures: Measure[] = [
  m('cod', 'pending', 'cod', `COALESCE(SUM(o.total_amount) FILTER (WHERE o.payment_status = 'cod_pending'), 0)`, 'money', 'ordered'),
  m('cod', 'collected', 'cod', `COALESCE(SUM(o.total_amount) FILTER (WHERE o.payment_status = 'cod_collected'), 0)`, 'money', 'collected'),
  m('cod', 'remitted', 'cod', `COALESCE(SUM(o.total_amount) FILTER (WHERE o.payment_status = 'paid'), 0)`, 'money', 'remitted'),
]

// Disputes tab (lib/finance/disputes): totals over every dispute, whatever the period.
const disputePageMeasures: Measure[] = [
  m('disputes', 'open_amount', 'refunds', `COALESCE(SUM(pd.amount) FILTER (WHERE pd.status IN ('open', 'under_review')), 0)`, 'money', null, { better: 'down' }),
  m('disputes', 'due_soon', 'refunds', `COUNT(*) FILTER (WHERE pd.status = 'open' AND pd.respond_by < NOW() + INTERVAL '3 days')`, 'count', null, { better: 'down' }),
  m('disputes', 'lost_amount', 'refunds', `COALESCE(SUM(COALESCE(NULLIF(pd.amount_deducted, 0), pd.amount)) FILTER (WHERE pd.status = 'lost'), 0)`, 'money', null, { better: 'down' }),
  m('disputes', 'won', 'refunds', `COUNT(*) FILTER (WHERE pd.status = 'won')`, 'count', null),
]

export const moneyPageCubes: Cube[] = [codCube]

export const moneyPageMeasures: Measure[] = [...codMeasures, ...disputePageMeasures]
