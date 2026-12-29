import { beforeEach, describe, expect, it, vi } from 'vitest'

const pool = vi.hoisted(() => ({ query: vi.fn<(...a: any[]) => any>() }))
vi.mock('@/lib/tenant-registry', () => ({ controlPlanePool: () => pool }))

import { allowWhatsAppNews, moveWhatsAppNews, stopWhatsAppNews } from '@controller/lib/ecom/whatsapp-opt-in'

beforeEach(() => {
  pool.query.mockReset().mockResolvedValue({ rows: [{}] })
})

describe('the yes to WhatsApp news', () => {
  it('is kept for one proper number, and lifts an earlier STOP only when that number is proven', async () => {
    expect(await allowWhatsAppNews('o-1', '98765 43210')).toBe('+919876543210')
    expect(pool.query.mock.calls.map(c => c[1])).toEqual([['o-1', '+919876543210'], ['o-1', '+919876543210']])
    expect(pool.query.mock.calls[1][0]).toMatch(/phone_verified_at IS NOT NULL/)
    pool.query.mockClear()
    expect(await allowWhatsAppNews('o-1', '12')).toBeNull()
    expect(pool.query).not.toHaveBeenCalled()
  })

  it('moves along with a new number', async () => {
    await moveWhatsAppNews('o-1', '+919876543210', '+919876543211')
    expect(pool.query.mock.calls[0][1]).toEqual(['o-1', '+919876543210', '+919876543211'])
    pool.query.mockClear()
    await moveWhatsAppNews('o-1', null, '+919876543211')
    expect(pool.query).not.toHaveBeenCalled()
  })

  it('ends with STOP: on the unsubscribe list and off for every owner with that number', async () => {
    await stopWhatsAppNews('+919876543210')
    expect(pool.query.mock.calls[0][0]).toMatch(/INSERT INTO ecom_marketing_suppressions/)
    expect(pool.query.mock.calls[0][1]).toEqual(['phone', '+919876543210', 'unsubscribed', 'whatsapp', null])
    expect(pool.query.mock.calls[1][0]).toMatch(/whatsapp_opt_in_at = NULL/)
  })
})
