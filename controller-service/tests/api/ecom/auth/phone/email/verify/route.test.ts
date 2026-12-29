import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest, NextResponse } from 'next/server'

const m = vi.hoisted(() => ({
  readPhoneTicket: vi.fn(),
  deletePhoneTicket: vi.fn(),
  verify: vi.fn(),
  del: vi.fn(),
  reset: vi.fn(),
  issue: vi.fn(),
  isSystem: vi.fn(),
  findOrCreateOwner: vi.fn(),
  findOwnerByVerifiedPhone: vi.fn(),
  markEmailVerified: vi.fn(),
  setOwnerPhone: vi.fn(),
  attach: vi.fn(),
  record: vi.fn(),
  needsTerms: vi.fn(async () => false),
  saveTerms: vi.fn(async () => {}),
}))

vi.mock('@/lib/auth/otp', () => ({ verifyOTP: m.verify, deleteOTP: m.del, resetSendOtpCounter: m.reset }))
vi.mock('@/lib/auth/owner-session', () => ({
  issueOwnerSession: m.issue,
  setOwnerCookie: (res: NextResponse, sid: string) => { res.cookies.set('owner_sid', sid); return res },
}))
vi.mock('@/lib/auth/system-owners', () => ({ isSystemOwnerEmail: m.isSystem }))
vi.mock('@/lib/auth/session-signals-request', () => ({ extractSessionSignals: () => ({}) }))
vi.mock('@/lib/tenant-registry', () => ({
  findOrCreateOwner: m.findOrCreateOwner,
  findOwnerByVerifiedPhone: m.findOwnerByVerifiedPhone,
  markEmailVerified: m.markEmailVerified,
  setOwnerPhone: m.setOwnerPhone,
}))
vi.mock('@controller/lib/attribution/persist', () => ({ recordOwnerSignIn: m.record }))
vi.mock('@controller/lib/attribution/fire', () => ({ fireAndForget: (_t: string, fn: () => unknown) => { fn() } }))
vi.mock('@controller/lib/ecom/phone-auth', () => ({
  EMAIL_RE: /^[^\s@]+@[^\s@]+\.[^\s@]+$/,
  readPhoneTicket: m.readPhoneTicket,
  deletePhoneTicket: m.deletePhoneTicket,
}))
vi.mock('@controller/lib/outreach/claim', () => ({ attachOutreachSitesByPhone: m.attach }))
vi.mock('@controller/lib/ecom/terms', () => ({ needsTerms: m.needsTerms, saveTerms: m.saveTerms }))

import { POST } from '@controller/app/api/(ecom)/ecom/auth/phone/email/verify/route'

const req = (body: unknown) =>
  new NextRequest('https://ecom.jeffistores.in/api/ecom/auth/phone/email/verify', { method: 'POST', body: JSON.stringify(body), headers: { 'content-type': 'application/json' } })
const good = { ticket: 'ticket-abc', email: 'o@acme.test', code: '123456' }
const PHONE = '+919876543210'
const newOwner = { id: 'o-1', email: 'o@acme.test', name: 'Priya', phone: null, phone_verified_at: null }

describe('POST /api/ecom/auth/phone/email/verify', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    m.readPhoneTicket.mockResolvedValue(PHONE)
    m.isSystem.mockReturnValue(false)
    m.verify.mockResolvedValue({ valid: true })
    m.findOrCreateOwner.mockResolvedValue(newOwner)
    m.findOwnerByVerifiedPhone.mockResolvedValue(null)
    m.setOwnerPhone.mockResolvedValue({ ok: true })
    m.issue.mockResolvedValue({ sid: 'sid-1' })
  })

  it('410s an expired ticket and checks no code', async () => {
    m.readPhoneTicket.mockResolvedValue(null)
    expect((await POST(req(good))).status).toBe(410)
    expect(m.verify).not.toHaveBeenCalled()
  })

  it('400s a missing email or code', async () => {
    expect((await POST(req({ ticket: 't', email: 'nope', code: '1' }))).status).toBe(400)
    expect((await POST(req({ ticket: 't', email: 'o@acme.test' }))).status).toBe(400)
    expect(m.verify).not.toHaveBeenCalled()
  })

  it('400s a system owner address', async () => {
    m.isSystem.mockReturnValue(true)
    expect((await POST(req(good))).status).toBe(400)
    expect(m.verify).not.toHaveBeenCalled()
  })

  it('400s a wrong code with the checker message and creates nothing', async () => {
    m.verify.mockResolvedValue({ valid: false, message: 'Invalid OTP' })
    const res = await POST(req(good))
    expect(res.status).toBe(400)
    expect((await res.json()).error).toBe('Invalid OTP')
    expect(m.findOrCreateOwner).not.toHaveBeenCalled()
    expect(m.issue).not.toHaveBeenCalled()
  })

  it('409s when another owner has the phone verified, with no session', async () => {
    m.findOwnerByVerifiedPhone.mockResolvedValue({ id: 'o-2' })
    const res = await POST(req(good))
    expect(res.status).toBe(409)
    expect(m.setOwnerPhone).not.toHaveBeenCalled()
    expect(m.issue).not.toHaveBeenCalled()
    expect(m.deletePhoneTicket).not.toHaveBeenCalled()
  })

  it('409s when saving the phone loses a race', async () => {
    m.setOwnerPhone.mockResolvedValue({ ok: false })
    expect((await POST(req(good))).status).toBe(409)
    expect(m.issue).not.toHaveBeenCalled()
  })

  it('links the phone, marks the email verified, signs in and burns the ticket and code', async () => {
    const res = await POST(req({ ...good, email: ' O@Acme.test ', name: ' Priya ' }))
    expect(res.status).toBe(200)
    const text = await res.text()
    expect(JSON.parse(text)).toEqual({ message: 'Signed in', phoneLinked: true, owner: { id: 'o-1', email: 'o@acme.test', name: 'Priya' } })
    expect(text).not.toContain('123456')
    expect(m.verify).toHaveBeenCalledWith('o@acme.test', '123456')
    expect(m.findOrCreateOwner).toHaveBeenCalledWith('o@acme.test', 'Priya')
    expect(m.setOwnerPhone).toHaveBeenCalledWith('o-1', PHONE, { verified: true })
    expect(m.markEmailVerified).toHaveBeenCalledWith('o-1')
    expect(m.attach).toHaveBeenCalledWith('o-1', PHONE)
    expect(m.issue).toHaveBeenCalledWith({ email: 'o@acme.test', signals: {} })
    expect(m.deletePhoneTicket).toHaveBeenCalledWith('ticket-abc')
    expect(m.del).toHaveBeenCalledWith('o@acme.test')
    expect(m.reset).toHaveBeenCalledWith('o@acme.test')
    expect(res.cookies.get('owner_sid')?.value).toBe('sid-1')
  })

  it('asks for the terms before a new account, keeping ticket and code for the next try', async () => {
    m.needsTerms.mockResolvedValueOnce(true)
    const res = await POST(req(good))
    expect(await res.json()).toEqual({ needTerms: true })
    expect(m.needsTerms).toHaveBeenCalledWith('o@acme.test', undefined)
    expect(m.findOrCreateOwner).not.toHaveBeenCalled()
    expect(m.deletePhoneTicket).not.toHaveBeenCalled()
    expect(m.del).not.toHaveBeenCalled()
  })

  it('keeps the tick with the owner', async () => {
    await POST(req({ ...good, acceptTerms: true }))
    expect(m.needsTerms).toHaveBeenCalledWith('o@acme.test', true)
    expect(m.saveTerms).toHaveBeenCalledWith('o-1', true)
  })

  it('creates the owner with a null name when none is typed', async () => {
    await POST(req({ ...good, name: '   ' }))
    expect(m.findOrCreateOwner).toHaveBeenCalledWith('o@acme.test', null)
  })

  it('keeps an owner\'s different verified phone: signs in with phoneLinked false and attaches nothing', async () => {
    m.findOrCreateOwner.mockResolvedValue({ ...newOwner, phone: '+911111111111', phone_verified_at: new Date() })
    const res = await POST(req(good))
    expect(res.status).toBe(200)
    expect((await res.json()).phoneLinked).toBe(false)
    expect(m.setOwnerPhone).not.toHaveBeenCalled()
    expect(m.attach).not.toHaveBeenCalled()
    expect(m.markEmailVerified).toHaveBeenCalledWith('o-1')
  })

  it('500s when the session cannot be issued and keeps the code', async () => {
    m.issue.mockRejectedValue(new Error('db'))
    expect((await POST(req(good))).status).toBe(500)
    expect(m.del).not.toHaveBeenCalled()
  })
})
