import { describe, it, expect, vi, beforeEach } from 'vitest'
import { INDIA_REGION } from '@jeffi/i18n'

vi.mock('@jeffi/tenancy', async orig => ({ ...(await orig<any>()), query: vi.fn(), queryOne: vi.fn() }))
vi.mock('../../src/lib/store-region', () => ({ getStoreRegion: vi.fn(async () => INDIA_REGION) }))
vi.mock('../../src/lib/brand', async orig => ({ ...(await orig<any>()), currentAdminBaseUrlAsync: vi.fn(async () => 'https://admin.shop.test') }))
vi.mock('../../src/lib/mail', () => ({ sendStoreMail: vi.fn(async () => ({ ok: true })) }))

import { notifyStore } from '../../src/lib/po-shipment-notify'
import { query, queryOne } from '@jeffi/tenancy'
import { sendStoreMail } from '../../src/lib/mail'

const ref = { poId: 'po1', poNumber: 'PO/7', supplierName: 'Supplier Co', shipmentId: 's1', seq: 2, expectedOn: '2026-12-24' }

beforeEach(() => vi.clearAllMocks())

describe('notifyStore', () => {
  it('puts a notice in the admin and mails the store, in the store language', async () => {
    vi.mocked(queryOne).mockResolvedValueOnce({ locale: 'hi', email: 'owner@shop.test' })
    vi.mocked(query).mockResolvedValueOnce({ rowCount: 1, rows: [{ id: 'n1' }] } as any)
    await notifyStore('sent', ref)
    const [sql, params] = vi.mocked(query).mock.calls[0] as [string, unknown[]]
    expect(sql).toContain('INSERT INTO admin_notifications')
    expect(params[0]).toBe('po_shipment_sent')
    expect(params[1]).toBe('Supplier Co ने PO/7 के लिए माल भेजा')
    expect(params[3]).toBe('/admin/purchase-orders?tab=orders&po=po1')
    expect(sendStoreMail).toHaveBeenCalledWith('owner@shop.test', 'hi', params[1], params[2], 'https://admin.shop.test/admin/purchase-orders?tab=orders&po=po1', 'po_shipment_sent', { poNumber: 'PO/7', seq: 2 })
  })

  it('while the same notice is unread, another change sends no mail', async () => {
    vi.mocked(queryOne).mockResolvedValueOnce({ locale: 'en', email: 'owner@shop.test' })
    vi.mocked(query).mockResolvedValueOnce({ rowCount: 0, rows: [] } as any)
    await notifyStore('changed', ref)
    expect(sendStoreMail).not.toHaveBeenCalled()
  })

  it('a delivery is a notice only, and a failure never throws', async () => {
    vi.mocked(queryOne).mockResolvedValueOnce({ locale: 'en', email: 'owner@shop.test' })
    await notifyStore('delivered', ref)
    expect(sendStoreMail).not.toHaveBeenCalled()
    vi.mocked(queryOne).mockRejectedValueOnce(new Error('db down'))
    await expect(notifyStore('late', ref)).resolves.toBeUndefined()
  })
})
