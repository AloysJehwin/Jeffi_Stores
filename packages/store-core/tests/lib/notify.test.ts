import { describe, it, expect, vi, beforeEach } from 'vitest'

vi.mock('@/lib/shared/db', () => ({
  queryOne: vi.fn(),
}))

vi.mock('@/lib/shared/sms', () => ({
  sendOrderConfirmedSMS: vi.fn().mockResolvedValue(true),
  sendOrderShippedSMS: vi.fn().mockResolvedValue(true),
  sendOrderDeliveredSMS: vi.fn().mockResolvedValue(true),
  sendOrderCancelledSMS: vi.fn().mockResolvedValue(true),
  sendPaymentFailedSMS: vi.fn().mockResolvedValue(true),
  sendOutForDeliverySMS: vi.fn().mockResolvedValue(true),
  sendAccessGrantedSMS: vi.fn().mockResolvedValue(true),
}))

vi.mock('@/lib/shared/whatsapp', () => ({
  sendOrderConfirmedWhatsApp: vi.fn().mockResolvedValue(true),
  sendOrderShippedWhatsApp: vi.fn().mockResolvedValue(true),
  sendOrderDeliveredWhatsApp: vi.fn().mockResolvedValue(true),
  sendOrderCancelledWhatsApp: vi.fn().mockResolvedValue(true),
  sendPaymentFailedWhatsApp: vi.fn().mockResolvedValue(true),
  sendOutForDeliveryWhatsApp: vi.fn().mockResolvedValue(true),
  sendAccessGrantedWhatsApp: vi.fn().mockResolvedValue(false),
}))
vi.mock('@/lib/vault/links', () => ({ vaultLibraryUrl: vi.fn().mockResolvedValue('https://vault.example.com/library') }))
vi.mock('@/lib/push/notify', async importOriginal => ({ ...(await importOriginal<typeof import('@/lib/push/notify')>()), notifyPush: vi.fn() }))
vi.mock('@/lib/messaging/recipient-locale', async importOriginal => ({
  ...(await importOriginal<typeof import('@/lib/messaging/recipient-locale')>()),
  recipientLocale: vi.fn(async () => 'en'),
}))
vi.mock('@/lib/marketplace/buyer-contact', async importOriginal => ({
  ...(await importOriginal<typeof import('@/lib/marketplace/buyer-contact')>()),
  mayContactBuyer: () => true,
}))
vi.mock('@/lib/region/store-region-server', () => ({ getStoreRegion: vi.fn() }))

import {
  notifyOrderConfirmed,
  notifyOrderShipped,
  notifyOrderDelivered,
  notifyOrderCancelled,
  notifyOutForDelivery,
  notifyPaymentFailed,
  notifyAccessGranted,
} from '@/lib/shared/notify'
import { queryOne } from '@/lib/shared/db'
import * as sms from '@/lib/shared/sms'
import * as wa from '@/lib/shared/whatsapp'
import { notifyPush } from '@/lib/push/notify'
import { getStoreRegion } from '@/lib/region/store-region-server'
import { INDIA_REGION, defaultsForCountry } from '@/lib/region/store-region'

const mockQueryOne = vi.mocked(queryOne)

// Let queued microtasks (the whatsapp .then→sms fallback) settle.
const flush = () => new Promise(r => setTimeout(r, 0))

function recipient(channel: string | null, phone: string | null = '9876543210') {
  return { phone, notification_channel: channel } as any
}

beforeEach(() => {
  vi.clearAllMocks()
  ;(Object.values(sms) as any[]).forEach(f => f.mockResolvedValue?.(true))
  ;(Object.values(wa) as any[]).forEach(f => f.mockResolvedValue?.(true))
  vi.mocked(getStoreRegion).mockResolvedValue(INDIA_REGION)
})

describe('order push texts', () => {
  const order = (currency: string) => (sql: string) =>
    Promise.resolve(sql.includes('FROM orders') ? { id: 'o1', source: null, delivery_speed: null, delivery_promise_at: null, currency } : recipient('email'))

  it('words the total in rupees for an Indian order', async () => {
    mockQueryOne.mockImplementation(order('INR') as any)
    await notifyOrderConfirmed('u1', 'ORD1', 1234.5)
    await vi.waitFor(() => expect(notifyPush).toHaveBeenCalled())
    expect(vi.mocked(notifyPush).mock.calls[0][1].body).toContain('for ₹1,234.5 is confirmed')
  })

  it('words the total in the currency of an order abroad', async () => {
    vi.mocked(getStoreRegion).mockResolvedValue({ ...defaultsForCountry('DE'), country: 'DE', isIndia: false })
    mockQueryOne.mockImplementation(order('EUR') as any)
    await notifyOrderConfirmed('u1', 'ORD1', 1234.5)
    await vi.waitFor(() => expect(notifyPush).toHaveBeenCalled())
    expect(vi.mocked(notifyPush).mock.calls[0][1].body).toContain('€1,234.50')
  })
})

describe('notifyOrderConfirmed', () => {
  it("channel 'sms' calls SMS sender only", async () => {
    mockQueryOne.mockResolvedValue(recipient('sms'))
    await notifyOrderConfirmed('u1', 'ORD1', 500)
    await flush()
    expect(sms.sendOrderConfirmedSMS).toHaveBeenCalledWith(expect.objectContaining({ orderNumber: 'ORD1', total: 500 }))
    expect(wa.sendOrderConfirmedWhatsApp).not.toHaveBeenCalled()
  })

  it("channel 'whatsapp' calls WhatsApp sender", async () => {
    mockQueryOne.mockResolvedValue(recipient('whatsapp'))
    await notifyOrderConfirmed('u1', 'ORD1', 500)
    await flush()
    expect(wa.sendOrderConfirmedWhatsApp).toHaveBeenCalled()
    expect(sms.sendOrderConfirmedSMS).not.toHaveBeenCalled()
  })

  it('falls back to SMS when WhatsApp returns false', async () => {
    mockQueryOne.mockResolvedValue(recipient('whatsapp'))
    vi.mocked(wa.sendOrderConfirmedWhatsApp).mockResolvedValue(false)
    await notifyOrderConfirmed('u1', 'ORD1', 500)
    await flush()
    expect(sms.sendOrderConfirmedSMS).toHaveBeenCalled()
  })

  it('falls back to SMS when WhatsApp rejects', async () => {
    mockQueryOne.mockResolvedValue(recipient('whatsapp'))
    vi.mocked(wa.sendOrderConfirmedWhatsApp).mockRejectedValue(new Error('x'))
    await notifyOrderConfirmed('u1', 'ORD1', 500)
    await flush()
    expect(sms.sendOrderConfirmedSMS).toHaveBeenCalled()
  })

  it("channel 'email' calls neither", async () => {
    mockQueryOne.mockResolvedValue(recipient('email'))
    await notifyOrderConfirmed('u1', 'ORD1', 500)
    await flush()
    expect(sms.sendOrderConfirmedSMS).not.toHaveBeenCalled()
    expect(wa.sendOrderConfirmedWhatsApp).not.toHaveBeenCalled()
  })

  it('null channel calls neither', async () => {
    mockQueryOne.mockResolvedValue(recipient(null))
    await notifyOrderConfirmed('u1', 'ORD1', 500)
    await flush()
    expect(sms.sendOrderConfirmedSMS).not.toHaveBeenCalled()
  })

  it('no phone calls neither', async () => {
    mockQueryOne.mockResolvedValue(recipient('sms', null))
    await notifyOrderConfirmed('u1', 'ORD1', 500)
    await flush()
    expect(sms.sendOrderConfirmedSMS).not.toHaveBeenCalled()
  })

  it('null recipient (no user) returns early', async () => {
    mockQueryOne.mockResolvedValue(null)
    await notifyOrderConfirmed(null, 'ORD1', 500)
    await flush()
    expect(sms.sendOrderConfirmedSMS).not.toHaveBeenCalled()
  })
})

describe('other notify fns route by channel', () => {
  it('notifyOrderShipped', async () => {
    mockQueryOne.mockResolvedValue(recipient('sms'))
    await notifyOrderShipped('u1', 'O', 'Delhivery', 'TRK')
    await flush()
    expect(sms.sendOrderShippedSMS).toHaveBeenCalledWith(
      expect.objectContaining({ courier: 'Delhivery', trackingId: 'TRK' })
    )
  })

  it('notifyOrderDelivered', async () => {
    mockQueryOne.mockResolvedValue(recipient('whatsapp'))
    await notifyOrderDelivered('u1', 'O')
    await flush()
    expect(wa.sendOrderDeliveredWhatsApp).toHaveBeenCalled()
  })

  it('notifyAccessGranted falls back to SMS when no WhatsApp template exists', async () => {
    mockQueryOne.mockResolvedValue(recipient('whatsapp'))
    vi.mocked(wa.sendAccessGrantedWhatsApp).mockResolvedValueOnce(false)
    await notifyAccessGranted('u1', 'O')
    await flush()
    expect(wa.sendAccessGrantedWhatsApp).toHaveBeenCalled()
    expect(sms.sendAccessGrantedSMS).toHaveBeenCalledWith(
      expect.objectContaining({ orderNumber: 'O', vaultUrl: 'https://vault.example.com/library' })
    )
  })

  it('notifyOrderCancelled', async () => {
    mockQueryOne.mockResolvedValue(recipient('sms'))
    await notifyOrderCancelled('u1', 'O')
    await flush()
    expect(sms.sendOrderCancelledSMS).toHaveBeenCalled()
  })

  it('notifyOutForDelivery', async () => {
    mockQueryOne.mockResolvedValue(recipient('whatsapp'))
    await notifyOutForDelivery('u1', 'O')
    await flush()
    expect(wa.sendOutForDeliveryWhatsApp).toHaveBeenCalled()
  })

  it('notifyPaymentFailed falls back to SMS when WA false', async () => {
    mockQueryOne.mockResolvedValue(recipient('whatsapp'))
    vi.mocked(wa.sendPaymentFailedWhatsApp).mockResolvedValue(false)
    await notifyPaymentFailed('u1', 'O')
    await flush()
    expect(sms.sendPaymentFailedSMS).toHaveBeenCalled()
  })

  it('swallows a rejected SMS send (sms channel .catch)', async () => {
    mockQueryOne.mockResolvedValue(recipient('sms'))
    vi.mocked(sms.sendOrderConfirmedSMS).mockRejectedValue(new Error('sms down'))
    await expect(notifyOrderConfirmed('u1', 'O', 1)).resolves.toBeUndefined()
    await flush()
  })

  it('each notify fn returns early for a null recipient', async () => {
    mockQueryOne.mockResolvedValue(null)
    await notifyOrderShipped('u1', 'O')
    await notifyOrderDelivered('u1', 'O')
    await notifyOrderCancelled('u1', 'O')
    await notifyOutForDelivery('u1', 'O')
    await notifyPaymentFailed('u1', 'O')
    await flush()
    expect(sms.sendOrderShippedSMS).not.toHaveBeenCalled()
    expect(sms.sendOrderDeliveredSMS).not.toHaveBeenCalled()
    expect(sms.sendOrderCancelledSMS).not.toHaveBeenCalled()
    expect(sms.sendOutForDeliverySMS).not.toHaveBeenCalled()
    expect(sms.sendPaymentFailedSMS).not.toHaveBeenCalled()
  })

  it('shipped/delivered/cancelled/outForDelivery all fall back to SMS when WA false', async () => {
    mockQueryOne.mockResolvedValue(recipient('whatsapp'))
    vi.mocked(wa.sendOrderShippedWhatsApp).mockResolvedValue(false)
    vi.mocked(wa.sendOrderDeliveredWhatsApp).mockResolvedValue(false)
    vi.mocked(wa.sendOrderCancelledWhatsApp).mockResolvedValue(false)
    vi.mocked(wa.sendOutForDeliveryWhatsApp).mockResolvedValue(false)
    await notifyOrderShipped('u1', 'O')
    await notifyOrderDelivered('u1', 'O')
    await notifyOrderCancelled('u1', 'O')
    await notifyOutForDelivery('u1', 'O')
    await flush()
    expect(sms.sendOrderShippedSMS).toHaveBeenCalled()
    expect(sms.sendOrderDeliveredSMS).toHaveBeenCalled()
    expect(sms.sendOrderCancelledSMS).toHaveBeenCalled()
    expect(sms.sendOutForDeliverySMS).toHaveBeenCalled()
  })
})
