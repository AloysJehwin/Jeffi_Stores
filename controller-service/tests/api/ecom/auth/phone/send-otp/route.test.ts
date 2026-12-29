import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest, NextResponse } from 'next/server'

const m = vi.hoisted(() => ({ sendPhoneCode: vi.fn(), query: vi.fn(), take: vi.fn(), count: vi.fn() }))

vi.mock('@/lib/tenant-registry', () => ({
  controlPlanePool: () => ({ query: m.query }),
  normalizeOwnerPhone: (raw: string) => {
    const d = raw.replace(/\D/g, '').slice(-10)
    return d.length === 10 ? { e164: `+91${d}`, local: d } : null
  },
}))
vi.mock('@controller/lib/ecom/phone-auth', () => ({ sendPhoneCode: m.sendPhoneCode }))
vi.mock('@controller/lib/ecom/sign-in-link', () => ({ linkSendTo: m.take, countLinkSend: m.count }))

import { POST } from '@controller/app/api/(ecom)/ecom/auth/phone/send-otp/route'

const req = (body: unknown) =>
  new NextRequest('https://ecom.jeffistores.in/api/ecom/auth/phone/send-otp', { method: 'POST', body: JSON.stringify(body), headers: { 'content-type': 'application/json' } })

describe('POST /api/ecom/auth/phone/send-otp', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    m.query.mockResolvedValue({ rows: [{ email: 'o@acme.test' }] })
    m.count.mockResolvedValue(undefined)
    // sendPhoneCode gives the number back only when a code went out.
    m.sendPhoneCode.mockResolvedValue({ phone: { e164: '+919876543210', local: '9876543210' }, res: NextResponse.json({ message: 'OTP sent', channel: 'sms', nextCooldown: 30 }) })
  })

  it('hands the send to sendPhoneCode with the verified owner\'s email as the fallback channel', async () => {
    const res = await POST(req({ phone: '9876543210' }))
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ message: 'OTP sent', channel: 'sms', nextCooldown: 30 })
    expect(m.query.mock.calls[0][1]).toEqual(['+919876543210'])
    expect(m.sendPhoneCode).toHaveBeenCalledWith(expect.anything(), '9876543210', { email: 'o@acme.test' })
  })

  it('uses no email when the number is not on a verified owner', async () => {
    m.query.mockResolvedValue({ rows: [] })
    await POST(req({ phone: '9876543210' }))
    expect(m.sendPhoneCode).toHaveBeenCalledWith(expect.anything(), '9876543210', { email: null })
  })

  it('still sends when the owner lookup fails', async () => {
    m.query.mockRejectedValue(new Error('db'))
    expect((await POST(req({ phone: '9876543210' }))).status).toBe(200)
    expect(m.sendPhoneCode).toHaveBeenCalledWith(expect.anything(), '9876543210', { email: null })
  })

  it('skips the lookup for a malformed number and passes the 400 through', async () => {
    m.sendPhoneCode.mockResolvedValue({ res: NextResponse.json({ error: 'Enter a valid 10-digit mobile number' }, { status: 400 }) })
    expect((await POST(req({ phone: '12' }))).status).toBe(400)
    expect(m.query).not.toHaveBeenCalled()
  })

  it('passes a 429 through', async () => {
    m.sendPhoneCode.mockResolvedValue({ res: NextResponse.json({ error: 'wait' }, { status: 429, headers: { 'Retry-After': '9' } }) })
    const res = await POST(req({ phone: '9876543210' }))
    expect(res.status).toBe(429)
    expect(res.headers.get('Retry-After')).toBe('9')
  })

  it('500s when sendPhoneCode throws', async () => {
    m.sendPhoneCode.mockRejectedValue(new Error('redis'))
    expect((await POST(req({ phone: '9876543210' }))).status).toBe(500)
  })

  it('a German number gets the India-only sentence, not "invalid number", and nothing is sent', async () => {
    const res = await POST(req({ phone: '+49 151 12345678' }))
    expect(res.status).toBe(400)
    expect(await res.json()).toEqual({ error: 'Codes reach Indian numbers only for now. Use your email.' })
    expect(m.sendPhoneCode).not.toHaveBeenCalled()
    expect(m.query).not.toHaveBeenCalled()
  })

  it("a sign-in link's code: the code goes to the number behind it, which the answer never holds", async () => {
    m.take.mockResolvedValue('+919876543210')
    const res = await POST(req({ link: 'k'.repeat(22) }))
    expect(res.status).toBe(200)
    expect(m.take).toHaveBeenCalledWith('k'.repeat(22))
    expect(m.sendPhoneCode).toHaveBeenCalledWith(expect.anything(), '+919876543210', { email: 'o@acme.test' })
    expect(m.count).toHaveBeenCalledWith('k'.repeat(22))
    expect(JSON.stringify(await res.json())).not.toMatch(/98765/)
  })

  it('a refused request (a wait, the limit, a failed delivery) leaves the link as it was', async () => {
    m.take.mockResolvedValue('+919876543210')
    m.sendPhoneCode.mockResolvedValueOnce({ res: NextResponse.json({ error: 'wait' }, { status: 429 }) })
    expect((await POST(req({ link: 'k'.repeat(22) }))).status).toBe(429)
    m.sendPhoneCode.mockResolvedValueOnce({ res: NextResponse.json({ error: 'Failed to send OTP. Please try again.' }, { status: 500 }) })
    expect((await POST(req({ link: 'k'.repeat(22) }))).status).toBe(500)
    expect(m.count).not.toHaveBeenCalled()
    expect((await POST(req({ link: 'k'.repeat(22) }))).status).toBe(200)
    expect(m.count).toHaveBeenCalledTimes(1)
  })

  it('a code that went out stays sent when counting it fails', async () => {
    m.take.mockResolvedValue('+919876543210')
    m.count.mockRejectedValue(new Error('db'))
    expect((await POST(req({ link: 'k'.repeat(22) }))).status).toBe(200)
  })

  it('a plain number counts against no link', async () => {
    await POST(req({ phone: '9876543210' }))
    expect(m.count).not.toHaveBeenCalled()
  })

  it('an ended or used-up link is a 410 and sends nothing', async () => {
    m.take.mockResolvedValue(null)
    const res = await POST(req({ link: 'k'.repeat(22), phone: '9876543210' }))
    expect(res.status).toBe(410)
    expect(await res.json()).toEqual({ error: 'This sign-in link has ended. Enter your number or email to get a new code.', linkEnded: true })
    expect(m.sendPhoneCode).not.toHaveBeenCalled()
    expect(m.count).not.toHaveBeenCalled()
  })

  it('a link to a number abroad gets the India-only sentence and keeps its sends', async () => {
    m.take.mockResolvedValue('+4915112345678')
    const res = await POST(req({ link: 'k'.repeat(22) }))
    expect(res.status).toBe(400)
    expect(m.sendPhoneCode).not.toHaveBeenCalled()
    expect(m.count).not.toHaveBeenCalled()
  })

  it('an Indian number written with its country code still goes through', async () => {
    expect((await POST(req({ phone: '+91 98765 43210' }))).status).toBe(200)
    expect(m.sendPhoneCode).toHaveBeenCalledWith(expect.anything(), '+91 98765 43210', expect.anything())
  })
})
