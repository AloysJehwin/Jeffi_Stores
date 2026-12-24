import { describe, it, expect, vi, beforeEach } from 'vitest'
import { defaultsForCountry } from '@/lib/region/store-region'

// Every declaration reaches the store's admins by email as well as the bell and the task, and a mail that fails
// never fails the declaration.

const m = vi.hoisted(() => ({
  queryOne: vi.fn(),
  redis: { incr: vi.fn(), ttl: vi.fn(), set: vi.fn() },
  confirm: vi.fn(),
  staff: vi.fn(),
  notify: vi.fn(),
  task: vi.fn(),
  activity: vi.fn(),
}))
vi.mock('@/lib/shared/db', () => ({ queryOne: m.queryOne, queryMany: vi.fn(async () => []), query: vi.fn() }))
vi.mock('@/lib/shared/redis', () => ({ default: m.redis }))
vi.mock('@/lib/email/withdrawal', () => ({ sendWithdrawalConfirmation: m.confirm, sendWithdrawalStaffMail: m.staff }))
vi.mock('@/lib/shared/admin-notify', () => ({ createAdminNotification: m.notify }))
vi.mock('@/lib/shared/auto-tasks', () => ({ createAutoTask: m.task }))
vi.mock('@/lib/shared/activity', () => ({ logActivity: m.activity }))

import { recordWithdrawal } from '@/lib/orders/withdrawal'

const GERMANY = defaultsForCountry('DE')
const ORDER = { id: 'order-1', order_number: '1042', user_id: 'user-9' }
const DECLARATION = { name: 'Asha Rao', order: '#1042', items: 'The blue mug', email: 'asha@example.com', locale: 'en' }
// The order lookup answers `match`; the insert returns the new row.
const seed = (match: typeof ORDER | null) =>
  m.queryOne.mockImplementation(async (sql: string) =>
    /INSERT INTO withdrawal_requests/.test(sql) ? { id: 'w-1', received_at: new Date('2026-12-24T20:30:00Z') } : match
  )
const staffMail = () => m.staff.mock.calls[0][0]

beforeEach(() => {
  vi.clearAllMocks()
  m.redis.incr.mockResolvedValue(1)
  m.redis.ttl.mockResolvedValue(-1)
  m.redis.set.mockResolvedValue('OK')
  m.confirm.mockResolvedValue(undefined)
  m.staff.mockResolvedValue(undefined)
  m.notify.mockResolvedValue(undefined)
  m.task.mockResolvedValue('task-1')
  m.activity.mockResolvedValue(undefined)
})

describe('recordWithdrawal: the staff mail', () => {
  it('carries the facts of a declaration that matched an order, and its received time in any language', async () => {
    seed(ORDER)
    const receipt = await recordWithdrawal(DECLARATION, GERMANY)
    expect(m.staff).toHaveBeenCalledTimes(1)
    expect(staffMail()).toMatchObject({
      id: 'w-1',
      name: 'Asha Rao',
      email: 'asha@example.com',
      order: '#1042',
      items: 'The blue mug',
      match: { id: 'order-1', number: '1042' },
    })
    expect(staffMail().received('en')).toBe(receipt.received)
    expect(staffMail().received('hi')).not.toBe(receipt.received)
  })

  it('goes out for one that matched no order, without a link', async () => {
    seed(null)
    await recordWithdrawal({ ...DECLARATION, items: null }, GERMANY)
    expect(staffMail()).toMatchObject({ order: '#1042', items: null, match: null })
  })

  it('goes out even when the shopper’s address has had its five confirmations today', async () => {
    m.redis.incr.mockResolvedValue(6)
    m.redis.ttl.mockResolvedValue(3000)
    seed(null)
    await recordWithdrawal(DECLARATION, GERMANY)
    expect(m.confirm).not.toHaveBeenCalled()
    expect(m.staff).toHaveBeenCalledTimes(1)
  })

  it('never fails the declaration when it fails', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {})
    m.staff.mockRejectedValue(new Error('smtp down'))
    seed(ORDER)
    await expect(recordWithdrawal(DECLARATION, GERMANY)).resolves.toMatchObject({ id: 'w-1' })
    expect(m.notify).toHaveBeenCalled()
    expect(m.task).toHaveBeenCalled()
    expect(log).toHaveBeenCalledWith('[withdrawal] staff mail', expect.any(Error))
    log.mockRestore()
  })
})
