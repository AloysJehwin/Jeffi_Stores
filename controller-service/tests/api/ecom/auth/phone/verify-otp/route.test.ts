import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest, NextResponse } from 'next/server'

const m = vi.hoisted(() => ({
  verifyPhoneOTP: vi.fn(),
  issue: vi.fn(),
  findOwnerByVerifiedPhone: vi.fn(),
  createPhoneTicket: vi.fn(),
  hint: vi.fn(),
  attach: vi.fn(),
  record: vi.fn(),
  readLink: vi.fn(),
}))

vi.mock('@/lib/auth/otp', () => ({ verifyPhoneOTP: m.verifyPhoneOTP }))
vi.mock('@/lib/auth/owner-session', () => ({
  issueOwnerSession: m.issue,
  setOwnerCookie: (res: NextResponse, sid: string) => { res.cookies.set('owner_sid', sid); return res },
}))
vi.mock('@/lib/auth/session-signals-request', () => ({ extractSessionSignals: () => ({}) }))
vi.mock('@/lib/tenant-registry', () => ({
  findOwnerByVerifiedPhone: m.findOwnerByVerifiedPhone,
  normalizeOwnerPhone: (raw: string) => {
    const d = raw.replace(/\D/g, '').slice(-10)
    return d.length === 10 ? { e164: `+91${d}`, local: d } : null
  },
}))
vi.mock('@controller/lib/attribution/persist', () => ({ recordOwnerSignIn: m.record }))
vi.mock('@controller/lib/attribution/fire', () => ({ fireAndForget: (_t: string, fn: () => unknown) => { fn() } }))
vi.mock('@controller/lib/ecom/phone-auth', () => ({ createPhoneTicket: m.createPhoneTicket, accountHintForPhone: m.hint }))
vi.mock('@controller/lib/outreach/claim', () => ({ attachOutreachSitesByPhone: m.attach }))
vi.mock('@controller/lib/ecom/sign-in-link', () => ({ readSignInLink: m.readLink }))

import { POST } from '@controller/app/api/(ecom)/ecom/auth/phone/verify-otp/route'

const req = (body: unknown) =>
  new NextRequest('https://ecom.jeffistores.in/api/ecom/auth/phone/verify-otp', { method: 'POST', body: JSON.stringify(body), headers: { 'content-type': 'application/json' } })

describe('POST /api/ecom/auth/phone/verify-otp', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    m.verifyPhoneOTP.mockResolvedValue({ valid: true })
    m.findOwnerByVerifiedPhone.mockResolvedValue({ id: 'o-1', email: 'o@acme.test' })
    m.issue.mockResolvedValue({ sid: 'sid-1', owner: { id: 'o-1', email: 'o@acme.test', name: 'Priya' } })
    m.createPhoneTicket.mockResolvedValue('ticket-abc')
    m.hint.mockResolvedValue(null)
  })

  it('400s a missing number or code', async () => {
    expect((await POST(req({ phone: '9876543210' }))).status).toBe(400)
    expect((await POST(req({ code: '123456' }))).status).toBe(400)
    expect((await POST(req({ phone: '1', code: '123456' }))).status).toBe(400)
    expect(m.verifyPhoneOTP).not.toHaveBeenCalled()
  })

  it('400s a wrong code with the checker message and issues no session', async () => {
    m.verifyPhoneOTP.mockResolvedValue({ valid: false, message: 'Invalid OTP' })
    const res = await POST(req({ phone: '9876543210', code: '000000' }))
    expect(res.status).toBe(400)
    expect((await res.json()).error).toBe('Invalid OTP')
    expect(m.issue).not.toHaveBeenCalled()
    expect(m.createPhoneTicket).not.toHaveBeenCalled()
  })

  it('asks for an email with a ticket when no owner holds the phone, and signs nobody in', async () => {
    m.findOwnerByVerifiedPhone.mockResolvedValue(null)
    const res = await POST(req({ phone: '9876543210', code: '123456' }))
    expect(res.status).toBe(200)
    const text = await res.text()
    expect(JSON.parse(text)).toEqual({ needEmail: true, ticket: 'ticket-abc' })
    expect(text).not.toContain('123456')
    expect(m.createPhoneTicket).toHaveBeenCalledWith('+919876543210')
    expect(m.issue).not.toHaveBeenCalled()
    expect(res.cookies.get('owner_sid')).toBeUndefined()
  })

  it('names the masked account the number is loosely tied to, and still signs nobody in', async () => {
    m.findOwnerByVerifiedPhone.mockResolvedValue(null)
    m.hint.mockResolvedValue('al•••@gmail.com')
    const res = await POST(req({ phone: '9876543210', code: '123456' }))
    expect(await res.json()).toEqual({ needEmail: true, ticket: 'ticket-abc', emailHint: 'al•••@gmail.com' })
    expect(m.hint).toHaveBeenCalledWith('+919876543210')
    expect(m.issue).not.toHaveBeenCalled()
    expect(res.cookies.get('owner_sid')).toBeUndefined()
  })

  it('signs in the owner who holds the phone and attaches their outreach sites', async () => {
    const res = await POST(req({ phone: '9876543210', code: '123456' }))
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ message: 'Signed in', owner: { id: 'o-1', email: 'o@acme.test', name: 'Priya' } })
    expect(m.verifyPhoneOTP).toHaveBeenCalledWith('9876543210', '123456')
    expect(m.attach).toHaveBeenCalledWith('o-1', '+919876543210')
    expect(m.issue).toHaveBeenCalledWith({ email: 'o@acme.test', signals: {} })
    expect(m.record).toHaveBeenCalled()
    expect(res.cookies.get('owner_sid')?.value).toBe('sid-1')
  })

  it("checks a sign-in link's code against the number behind it", async () => {
    m.readLink.mockResolvedValue({ phone: '+919876543210', next: '/dashboard', sends: 1 })
    const res = await POST(req({ link: 'k'.repeat(22), code: '123456' }))
    expect(res.status).toBe(200)
    expect(m.readLink).toHaveBeenCalledWith('k'.repeat(22))
    expect(m.verifyPhoneOTP).toHaveBeenCalledWith('9876543210', '123456')
    expect(JSON.stringify(await res.json())).not.toMatch(/98765/)
  })

  it('an ended link is a 410 and checks no code', async () => {
    m.readLink.mockResolvedValue(null)
    const res = await POST(req({ link: 'k'.repeat(22), phone: '9876543210', code: '123456' }))
    expect(res.status).toBe(410)
    expect((await res.json()).linkEnded).toBe(true)
    expect(m.verifyPhoneOTP).not.toHaveBeenCalled()
  })

  it('500s when the session cannot be issued', async () => {
    m.issue.mockRejectedValue(new Error('db'))
    expect((await POST(req({ phone: '9876543210', code: '123456' }))).status).toBe(500)
  })
})
