import { describe, it, expect, vi, beforeEach } from 'vitest'

const db = vi.hoisted(() => ({ user: {} as Record<string, unknown>, shared: false, sql: [] as string[] }))
const client = {
  query: vi.fn(async (sql: string) => {
    db.sql.push(sql)
    if (sql.includes('SELECT 1 FROM users WHERE id <>')) return { rows: [], rowCount: db.shared ? 1 : 0 }
    if (sql.includes('DELETE FROM message_logs WHERE user_id')) return { rows: [], rowCount: 2 }
    if (sql.includes('DELETE FROM message_logs WHERE to_number')) return { rows: [], rowCount: 3 }
    return { rows: [{ n: 0 }], rowCount: 0 }
  }),
}
vi.mock('@/lib/shared/db', () => ({
  queryOne: vi.fn(async (sql: string) => (sql.includes('FROM users WHERE id') ? db.user : { n: 0 })),
  queryMany: vi.fn(async () => []),
  withTransaction: vi.fn(async (fn: (c: typeof client) => unknown) => fn(client)),
}))
vi.mock('@/lib/auth/auth-sessions', () => ({ revokeAllForPrincipal: vi.fn(async () => {}) }))
vi.mock('@/lib/auth/otp', () => ({ deleteOTP: vi.fn(async () => {}), resetSendOtpCounter: vi.fn(async () => {}) }))
vi.mock('@/lib/auth/shop-code-key', () => ({ shopCodeKey: (e: string, k: string) => `${k}:${e}` }))
vi.mock('@/lib/shared/s3', () => ({ deleteObjectKey: vi.fn(async () => {}), deleteObjectsUnder: vi.fn(async () => {}) }))

import { deleteCustomerAccount } from '@/lib/account/delete-account'

const byNumber = () => db.sql.some(s => s.includes('DELETE FROM message_logs WHERE to_number'))

beforeEach(() => {
  db.sql = []
  db.shared = false
  db.user = { id: 'u1', email: 'a@b.in', phone: '+919876543210', phone_verified: true, user_type: 'customer', avatar_s3_key: null, deleted_at: null }
})

// A number can be typed into a profile unconfirmed: the log rows sent to it may be another person's.
describe('deleteCustomerAccount: message log rows', () => {
  it('deletes by number when it is confirmed and no other account holds it', async () => {
    const r = await deleteCustomerAccount('u1', { via: 'web' })
    expect(byNumber()).toBe(true)
    expect(r).toMatchObject({ ok: true, summary: { message_logs: 5 } })
  })

  it('keeps rows sent to an unconfirmed number, deleting only the account’s own', async () => {
    db.user.phone_verified = false
    const r = await deleteCustomerAccount('u1', { via: 'web' })
    expect(byNumber()).toBe(false)
    expect(r).toMatchObject({ ok: true, summary: { message_logs: 2 } })
  })

  it('keeps rows sent to a number another account also holds', async () => {
    db.shared = true
    const r = await deleteCustomerAccount('u1', { via: 'web' })
    expect(byNumber()).toBe(false)
    expect(r).toMatchObject({ ok: true, summary: { message_logs: 2 } })
  })
})
