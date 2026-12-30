import { describe, it, expect } from 'vitest'
import { fingerprintLines, lineKey, sha256Hex } from '@/lib/finance/bank-reconciliation/fingerprint'
import type { BankStatementLine } from '@/lib/finance/bank-statements/types'

const line = (o: Partial<BankStatementLine> = {}): BankStatementLine => ({
  index: 0,
  txnDate: '2026-12-01',
  valueDate: null,
  description: 'UPI/412345678901/RAVI KUMAR/ravi@okaxis/Payment',
  reference: null,
  debitPaise: 0,
  creditPaise: 125000,
  balancePaise: 990000,
  channel: 'upi',
  utr: null,
  counterparty: 'RAVI KUMAR',
  counterpartyVpa: 'ravi@okaxis',
  counterpartyKind: 'person_or_business',
  counterpartyBrand: null,
  raw: {},
  ...o,
})

describe('fingerprintLines', () => {
  it('keeps identical lines in one file apart', () => {
    const [a, b] = fingerprintLines([line(), line()])
    expect(a).not.toBe(b)
  })

  it('gives the same lines in an overlapping statement the same fingerprints', () => {
    const l1 = line({ txnDate: '2026-12-01', creditPaise: 1000 })
    const l2 = line({ txnDate: '2026-12-02', creditPaise: 2000 })
    const l3 = line({ txnDate: '2026-12-03', creditPaise: 3000 })
    const l4 = line({ txnDate: '2026-12-04', creditPaise: 4000 })
    const first = fingerprintLines([l1, l2, l3])
    const second = fingerprintLines([l2, l3, l4])
    expect(second[0]).toBe(first[1])
    expect(second[1]).toBe(first[2])
    expect(first).not.toContain(second[2])
  })

  it('keys on the UTR when there is one, so narration differences between exports do not matter', () => {
    const csv = line({ utr: 'AXISN52026120100123', description: 'NEFT-AXISN52026120100123-RAZORPAY SOFTWARE PVT LTD' })
    const pdf = line({ utr: 'axisn5202612 0100123', description: 'NEFT RAZORPAY SOFTWARE', balancePaise: null })
    expect(fingerprintLines([csv])).toEqual(fingerprintLines([pdf]))
  })

  it('ignores the balance and narration past its start', () => {
    const a = line({ description: 'ATM WDL 0001 MG ROAD BRANCH CHENNAI 600001 CARD XX12', balancePaise: 1 })
    const b = line({ description: 'ATM WDL 0001 MG ROAD BRANCH CHENNAI 600001 CARD XX12 (CONTD)', balancePaise: null })
    expect(lineKey(a)).toBe(lineKey(b))
  })

  it('tells a debit from a credit of the same amount and day', () => {
    expect(lineKey(line({ creditPaise: 500 }))).not.toBe(lineKey(line({ creditPaise: 0, debitPaise: 500 })))
  })

  it('separates different days and amounts', () => {
    const keys = new Set([line(), line({ txnDate: '2026-12-02' }), line({ creditPaise: 125001 })].map(lineKey))
    expect(keys.size).toBe(3)
  })

  it('returns hex sha256', () => {
    expect(fingerprintLines([line()])[0]).toMatch(/^[0-9a-f]{64}$/)
    expect(sha256Hex(Buffer.from('abc'))).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad')
  })
})
