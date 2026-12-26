import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest, NextResponse } from 'next/server'

const m = vi.hoisted(() => ({ accountOwner: vi.fn(), sendPhoneCode: vi.fn(), findOwnerByVerifiedPhone: vi.fn() }))

vi.mock('@/lib/tenant-registry', () => ({
  findOwnerByVerifiedPhone: m.findOwnerByVerifiedPhone,
  normalizeOwnerPhone: (raw: string) => {
    const d = raw.replace(/\D/g, '').slice(-10)
    return d.length === 10 ? { e164: `+91${d}`, local: d } : null
  },
}))
vi.mock('@controller/lib/ecom/phone-auth', () => ({ accountOwner: m.accountOwner, sendPhoneCode: m.sendPhoneCode }))

import { POST } from '@controller/app/api/(ecom)/ecom/account/phone/send-otp/route'

const req = (body: unknown) =>
  new NextRequest('https://ecom.jeffistores.in/api/ecom/account/phone/send-otp', { method: 'POST', body: JSON.stringify(body), headers: { 'content-type': 'application/json' } })

describe('POST /api/ecom/account/phone/send-otp', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    m.accountOwner.mockResolvedValue({ id: 'o-1', email: 'o@acme.test', name: 'Priya' })
    m.findOwnerByVerifiedPhone.mockResolvedValue(null)
    m.sendPhoneCode.mockResolvedValue({ res: NextResponse.json({ message: 'OTP sent', channel: 'whatsapp', nextCooldown: 30 }) })
  })

  it('401s when signed out', async () => {
    m.accountOwner.mockResolvedValue(NextResponse.json({ error: 'Not signed in' }, { status: 401 }))
    expect((await POST(req({ phone: '9876543210' }))).status).toBe(401)
    expect(m.sendPhoneCode).not.toHaveBeenCalled()
  })

  it('400s a missing or malformed number', async () => {
    expect((await POST(req({}))).status).toBe(400)
    expect((await POST(req({ phone: '12345' }))).status).toBe(400)
    expect(m.sendPhoneCode).not.toHaveBeenCalled()
  })

  it('409s when another account has the number verified', async () => {
    m.findOwnerByVerifiedPhone.mockResolvedValue({ id: 'o-2' })
    const res = await POST(req({ phone: '9876543210' }))
    expect(res.status).toBe(409)
    expect((await res.json()).error).toMatch(/already in use/)
    expect(m.sendPhoneCode).not.toHaveBeenCalled()
  })

  it('sends the code when the number is the owner\'s own or free', async () => {
    m.findOwnerByVerifiedPhone.mockResolvedValue({ id: 'o-1' })
    const res = await POST(req({ phone: '9876543210' }))
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ message: 'OTP sent', channel: 'whatsapp', nextCooldown: 30 })
    expect(m.findOwnerByVerifiedPhone).toHaveBeenCalledWith('+919876543210')
    expect(m.sendPhoneCode).toHaveBeenCalledWith(expect.anything(), '9876543210', { email: 'o@acme.test', name: 'Priya' })
  })

  it('passes a rate-limit response through', async () => {
    m.sendPhoneCode.mockResolvedValue({ res: NextResponse.json({ error: 'wait' }, { status: 429 }) })
    expect((await POST(req({ phone: '9876543210' }))).status).toBe(429)
  })

  it('500s when something throws', async () => {
    m.findOwnerByVerifiedPhone.mockRejectedValue(new Error('db'))
    expect((await POST(req({ phone: '9876543210' }))).status).toBe(500)
  })

  it('a German number gets the India-only sentence, not "invalid number", and nothing is sent', async () => {
    const res = await POST(req({ phone: '+49 151 12345678' }))
    expect(res.status).toBe(400)
    expect(await res.json()).toEqual({ error: 'Codes reach Indian numbers only for now. Use your email.' })
    expect(m.sendPhoneCode).not.toHaveBeenCalled()
    expect(m.findOwnerByVerifiedPhone).not.toHaveBeenCalled()
  })

  it('an Indian number written with its country code still goes through', async () => {
    expect((await POST(req({ phone: '+91 98765 43210' }))).status).toBe(200)
    expect(m.sendPhoneCode).toHaveBeenCalledWith(expect.anything(), '+91 98765 43210', expect.anything())
  })
})
