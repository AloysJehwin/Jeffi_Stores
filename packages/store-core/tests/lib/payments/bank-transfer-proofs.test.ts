import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('server-only', () => ({}))
vi.mock('@/lib/shared/db', () => ({ query: vi.fn(), queryOne: vi.fn(async () => ({ n: 1 })), queryMany: vi.fn(async () => []) }))

import { queryMany } from '@/lib/shared/db'
import { listProofs } from '@/lib/payments/bank-transfer/proofs'

describe('listProofs', () => {
  beforeEach(() => vi.clearAllMocks())

  it('shows what an approved transfer brought, as its payment recorded it, and the order total only while one waits', async () => {
    await listProofs({ status: null, limit: 20, offset: 0 })
    const sql = String(vi.mocked(queryMany).mock.calls[0][0])
    expect(sql).not.toMatch(/o\.total_amount,/)
    expect(sql).toMatch(
      /CASE WHEN p\.status = 'approved'\s+THEN COALESCE\(\(SELECT pm\.amount FROM payments pm WHERE pm\.order_id = p\.order_id AND pm\.gateway_response->>'proof_id' = p\.id::text/
    )
    expect(sql).toMatch(/, p\.amount\)\s+ELSE o\.total_amount END AS total_amount/)
  })
})
