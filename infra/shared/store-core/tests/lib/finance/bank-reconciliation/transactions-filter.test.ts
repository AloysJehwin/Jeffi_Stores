import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('server-only', () => ({}))
vi.mock('@/lib/shared/db', () => ({ query: vi.fn(), queryOne: vi.fn(async () => ({ n: '0', c: '0', d: '0' })), queryMany: vi.fn(async () => []), withTransaction: vi.fn() }))
vi.mock('@/lib/finance/bank-reconciliation/sources', () => ({ loadRecords: vi.fn(async () => new Map()) }))

import { queryMany } from '@/lib/shared/db'
import { listTransactions } from '@/lib/finance/bank-reconciliation/transactions'

const sent = () => ({ sql: String(vi.mocked(queryMany).mock.calls[0][0]), params: vi.mocked(queryMany).mock.calls[0][1] })

describe('the bank lines filter', () => {
  beforeEach(() => vi.clearAllMocks())

  it('reads several match states and channels, open standing for its three states', async () => {
    await listTransactions({ status: 'open|matched', channel: 'upi,neft' })
    const { sql, params } = sent()
    expect(sql).toContain('t.match_status = ANY($1::text[])')
    expect(sql).toContain('t.channel = ANY($2::text[])')
    expect(params).toEqual([['unmatched', 'suggested', 'partial', 'matched'], ['upi', 'neft']])
  })

  it('reads one value as before and drops what it does not know', async () => {
    await listTransactions({ status: 'suggested|done', channel: 'swift' })
    const { sql, params } = sent()
    expect(params).toEqual([['suggested']])
    expect(sql).not.toContain('t.channel = ')
  })
})
