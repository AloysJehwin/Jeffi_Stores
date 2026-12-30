import { describe, it, expect, vi, beforeEach } from 'vitest'

const getFeatureFlags = vi.hoisted(() => vi.fn())
const sendOTPWhatsApp = vi.hoisted(() => vi.fn())
const sendOTPSMS = vi.hoisted(() => vi.fn())
const sendPhoneOTPEmail = vi.hoisted(() => vi.fn())
const getCurrentTenant = vi.hoisted(() => vi.fn())
vi.mock('@/lib/catalog/site-controls', () => ({ getFeatureFlags }))
vi.mock('@/lib/shared/whatsapp', () => ({ sendOTPWhatsApp }))
vi.mock('@/lib/shared/sms', () => ({ sendOTPSMS }))
vi.mock('@/lib/email', () => ({ sendPhoneOTPEmail }))
vi.mock('@/lib/tenancy/tenant-context', () => ({ getCurrentTenant }))

import { deliverPhoneOtp } from '@/lib/auth/phone-otp-delivery'

beforeEach(() => {
  vi.clearAllMocks()
  vi.spyOn(console, 'warn').mockImplementation(() => {})
  getFeatureFlags.mockResolvedValue({ whatsappEnabled: true, smsEnabled: true })
  sendOTPWhatsApp.mockResolvedValue(true)
  sendOTPSMS.mockResolvedValue(true)
  sendPhoneOTPEmail.mockResolvedValue({ success: true })
  getCurrentTenant.mockReturnValue(undefined)
})

describe('deliverPhoneOtp in an Indian store', () => {
  it('sends by WhatsApp first', async () => {
    expect(await deliverPhoneOtp({ phone: '9876543210', otp: '123456', audience: 'ecom' })).toBe('whatsapp')
    expect(sendOTPWhatsApp).toHaveBeenCalledWith({ phone: '+919876543210', otp: '123456', audience: 'ecom' })
    expect(sendOTPSMS).not.toHaveBeenCalled()
  })

  it('falls back to SMS, then email', async () => {
    sendOTPWhatsApp.mockResolvedValue(false)
    expect(await deliverPhoneOtp({ phone: '9876543210', otp: '123456', email: 'a@b.test' })).toBe('sms')
    expect(sendOTPSMS).toHaveBeenCalledWith({ phone: '+919876543210', otp: '123456', audience: undefined })

    sendOTPSMS.mockResolvedValue(false)
    expect(await deliverPhoneOtp({ phone: '9876543210', otp: '123456', email: 'a@b.test', name: 'Asha' })).toBe('email')
    expect(sendPhoneOTPEmail).toHaveBeenCalledWith('a@b.test', '123456', '9876543210', 'Asha')
  })

  it('skips switched-off channels', async () => {
    getFeatureFlags.mockResolvedValue({ whatsappEnabled: false, smsEnabled: false })
    expect(await deliverPhoneOtp({ phone: '9876543210', otp: '123456', email: 'a@b.test' })).toBe('email')
    expect(sendOTPWhatsApp).not.toHaveBeenCalled()
    expect(sendOTPSMS).not.toHaveBeenCalled()
  })

  it('sends a foreign number by email only, never by WhatsApp or the DLT SMS route', async () => {
    expect(await deliverPhoneOtp({ phone: '+4915123456789', otp: '123456', email: 'a@b.test' })).toBe('email')
    expect(sendOTPWhatsApp).not.toHaveBeenCalled()
    expect(sendOTPSMS).not.toHaveBeenCalled()
  })

  it('is null when nothing could send it', async () => {
    expect(await deliverPhoneOtp({ phone: '12345', otp: '123456' })).toBeNull()
    expect(sendOTPWhatsApp).not.toHaveBeenCalled()
    expect(sendOTPSMS).not.toHaveBeenCalled()
    expect(console.warn).toHaveBeenCalled()
  })
})

describe('deliverPhoneOtp in a store outside India', () => {
  it("reads a bare number as the store country's, never as Indian, and emails the code", async () => {
    getCurrentTenant.mockReturnValue({ country: 'DE' })
    expect(await deliverPhoneOtp({ phone: '9876543210', otp: '123456', email: 'a@b.test' })).toBe('email')
    expect(sendOTPWhatsApp).not.toHaveBeenCalled()
    expect(sendOTPSMS).not.toHaveBeenCalled()
    expect(sendPhoneOTPEmail).toHaveBeenCalledWith('a@b.test', '123456', '9876543210', undefined)
  })

  it('is null without an email', async () => {
    getCurrentTenant.mockReturnValue({ country: 'DE' })
    expect(await deliverPhoneOtp({ phone: '+4915123456789', otp: '123456' })).toBeNull()
    expect(sendPhoneOTPEmail).not.toHaveBeenCalled()
  })

  it("takes the caller's country over the tenant's", async () => {
    getCurrentTenant.mockReturnValue({ country: 'DE' })
    expect(await deliverPhoneOtp({ phone: '9876543210', otp: '123456', country: 'IN' })).toBe('whatsapp')
    expect(sendOTPWhatsApp).toHaveBeenCalledWith({ phone: '+919876543210', otp: '123456', audience: undefined })

    getCurrentTenant.mockReturnValue(undefined)
    expect(await deliverPhoneOtp({ phone: '9876543210', otp: '123456', email: 'a@b.test', country: 'DE' })).toBe('email')
    expect(sendOTPWhatsApp).toHaveBeenCalledTimes(1)
  })
})
