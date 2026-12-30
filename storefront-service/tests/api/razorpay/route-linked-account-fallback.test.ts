import { describe, it, expect } from 'vitest'
import fs from 'fs'
import path from 'path'

/**
 * A re-provisioned tenant's Razorpay linked account survives only on the owner-scoped
 * tenant_bank_accounts row (it cascades off owners, not tenants), so the tenant row can be
 * 'active' with a NULL razorpay_linked_account_id while the acc_xxx lives on the bank row.
 * The billing read resolves it via COALESCE(bank, tenant); the transfer path must too, or the
 * capture records the gross with no split and never moves the seller's money. This is the exact
 * bug that left an ₹11.80 order unsplit.
 *
 * The linked-account resolution lives in ONE place — lib/payments/payout-account — which
 * resolvePayoutTarget in route-settlement (every capture path: verify, webhook, subscription cycle,
 * via recordCapturedPayment) and the subscription checkout both call. This test guards that rule.
 */
const RESOLVER = 'infra/shared/store-core/src/lib/payments/route-settlement.ts'
const RULE = 'infra/shared/store-core/src/lib/payments/payout-account.ts'

const read = (f: string) => fs.readFileSync(path.join(process.cwd(), f), 'utf8')

function ruleQuery(): string {
  const m = read(RULE).match(/const ACCOUNT_SQL = `([\s\S]*?)`/)
  expect(m, `${RULE} defines the payout account query`).not.toBeNull()
  return m![1]
}

describe('Route transfer resolves the linked account with the owner-bank fallback', () => {
  it('the payout rule coalesces the bank rows before the tenant column', () => {
    const q = ruleQuery()
    expect(q).toContain('COALESCE')
    expect(q).toContain('tenant_bank_accounts')
    expect(q).toContain('owner_tenants')
    expect(q).toContain('t.razorpay_linked_account_id')
    // A bank row pinned to the store is read by the store, before any owner's row.
    expect(q.indexOf('b.tenant_id = t.id')).toBeLessThan(q.indexOf('owner_tenants'))
  })

  it('resolvePayoutTarget and the subscription checkout both read the shared rule', () => {
    const src = read(RESOLVER)
    const start = src.indexOf('export async function resolvePayoutTarget')
    expect(start, `${RESOLVER} defines resolvePayoutTarget`).toBeGreaterThanOrEqual(0)
    expect(src.slice(start, src.indexOf('\n}\n', start))).toContain('payoutAccount(')
    expect(src).not.toMatch(/SELECT\s+razorpay_linked_account_id,\s*daily_payout\s+FROM\s+tenants\s+WHERE\s+id\s*=\s*\$1/)
    expect(read('infra/shared/store-core/src/lib/subscriptions/create.ts')).toContain('payoutAccount(')
  })

  it('gates the linked account on an active store (a suspended account must stay inert)', () => {
    const src = fs.readFileSync(path.join(process.cwd(), RESOLVER), 'utf8')
    expect(src).toMatch(/status === 'active'/)
  })

  it('every capture path goes through recordCapturedPayment, not a hand-rolled transfer', () => {
    for (const f of ['infra/shared/store-core/src/lib/payments/capture.ts', 'infra/shared/store-core/src/lib/subscriptions/cycle.ts']) {
      const src = fs.readFileSync(path.join(process.cwd(), f), 'utf8')
      expect(src, `${f} uses recordCapturedPayment`).toContain('recordCapturedPayment')
      expect(src, `${f} no longer calls transferToLinkedAccount directly`).not.toContain('transferToLinkedAccount')
    }
    for (const f of [
      'storefront-service/src/app/api/(public)/razorpay/verify/route.ts',
      'infra/shared/store-core/src/lib/payments/razorpay-events/payments.ts',
    ]) {
      const src = fs.readFileSync(path.join(process.cwd(), f), 'utf8')
      expect(src, `${f} goes through lib/payments/capture`).toContain('@/lib/payments/capture')
      expect(src, `${f} no longer calls transferToLinkedAccount directly`).not.toContain('transferToLinkedAccount')
    }
  })
})
