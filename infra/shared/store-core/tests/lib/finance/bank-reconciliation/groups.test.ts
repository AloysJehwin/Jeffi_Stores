import { describe, it, expect } from 'vitest'
import { findGroup } from '@/lib/finance/bank-reconciliation/groups'
import { prepareLine, type MatchLine } from '@/lib/finance/bank-reconciliation/score'
import type { BankCandidate } from '@/lib/finance/bank-reconciliation/types'

const line = (o: Partial<MatchLine> = {}) =>
  prepareLine({
    txnDate: '2026-12-12',
    valueDate: null,
    description: 'NEFT DELHIVERY LIMITED COD REMITTANCE',
    reference: null,
    debitPaise: 0,
    creditPaise: 300000,
    channel: 'neft',
    utr: null,
    counterparty: null,
    counterpartyVpa: null,
    counterpartyKind: 'courier_cod',
    counterpartyBrand: null,
    matchedPaise: 0,
    ...o,
  })

let n = 0
const order = (paise: number, date: string, group: string, o: Partial<BankCandidate> = {}): BankCandidate => ({
  type: 'order',
  id: `o${++n}`,
  direction: 'credit',
  amountPaise: paise,
  remainingPaise: paise,
  date,
  windowBefore: 0,
  windowAfter: 20,
  utr: null,
  refs: [],
  party: null,
  vpa: null,
  brand: 'delhivery',
  method: 'neft',
  group,
  label: `ORD-${n}`,
  orderId: null,
  expenseId: null,
  ...o,
})

describe('findGroup', () => {
  it('matches COD orders the books marked remitted that day when they add up', () => {
    const remitted = { windowBefore: 3, windowAfter: 3 }
    const g = findGroup(line(), [
      order(100000, '2026-12-11', 'cod:delhivery:2026-12-11', remitted),
      order(200000, '2026-12-11', 'cod:delhivery:2026-12-11', remitted),
      order(50000, '2026-12-11', 'cod:bluedart:2026-12-11', { ...remitted, brand: 'bluedart' }),
    ])
    expect(g?.records.map(r => r.amountPaise).sort((a, b) => a - b)).toEqual([100000, 200000])
    expect(g?.reasons).toEqual(expect.arrayContaining(['group', 'amount', 'brand']))
  })

  it('finds a run of delivery days whose collected COD adds up to the remittance', () => {
    const g = findGroup(line(), [
      order(70000, '2026-12-01', 'codd:delhivery'),
      order(120000, '2026-12-05', 'codd:delhivery'),
      order(80000, '2026-12-06', 'codd:delhivery'),
      order(100000, '2026-12-06', 'codd:delhivery'),
      order(999, '2026-12-14', 'codd:delhivery'),
    ])
    expect(g?.records.map(r => r.date)).toEqual(['2026-12-05', '2026-12-06', '2026-12-06'])
  })

  it('finds nothing when no run adds up exactly', () => {
    expect(findGroup(line(), [order(100000, '2026-12-05', 'codd:delhivery'), order(150000, '2026-12-06', 'codd:delhivery')])).toBeNull()
  })

  it('adds up a cash deposit from consecutive sale days, not across a long gap', () => {
    const cash = (paise: number, date: string) => order(paise, date, 'cash', { type: 'cash_sale', brand: null, method: 'cash', windowAfter: 10 })
    const deposit = line({ description: 'CASH DEPOSIT BY SELF', channel: 'cash', counterpartyKind: 'unknown', creditPaise: 50000 })
    expect(findGroup(deposit, [cash(20000, '2026-12-10'), cash(30000, '2026-12-11')])?.records).toHaveLength(2)
    expect(findGroup(deposit, [cash(20000, '2026-11-20'), cash(30000, '2026-12-11')])).toBeNull()
  })

  it('needs at least two records and the same direction', () => {
    expect(findGroup(line(), [order(300000, '2026-12-11', 'codd:delhivery')])).toBeNull()
    expect(findGroup(line({ creditPaise: 0, debitPaise: 300000 }), [order(100000, '2026-12-11', 'codd:delhivery'), order(200000, '2026-12-11', 'codd:delhivery')])).toBeNull()
  })
})
