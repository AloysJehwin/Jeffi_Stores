import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest, NextResponse } from 'next/server'

const m = vi.hoisted(() => ({ accountOwner: vi.fn(), allow: vi.fn(), end: vi.fn() }))
vi.mock('@controller/lib/ecom/phone-auth', () => ({ accountOwner: m.accountOwner }))
vi.mock('@controller/lib/ecom/whatsapp-opt-in', () => ({ allowWhatsAppNews: m.allow, endWhatsAppNews: m.end }))

import { POST } from '@controller/app/api/(ecom)/ecom/account/whatsapp/route'

const post = (body: unknown) => POST(new NextRequest('https://ecom.example.test/api/ecom/account/whatsapp', { method: 'POST', body: JSON.stringify(body) }))
const owner = { id: 'o-1', phone: '+919876543210', phone_verified_at: new Date() }

describe('POST /api/ecom/account/whatsapp', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    m.accountOwner.mockResolvedValue(owner)
    m.allow.mockResolvedValue(owner.phone)
  })

  it('needs a signed-in owner and a clear on or off', async () => {
    expect((await post({ on: 'yes' })).status).toBe(400)
    m.accountOwner.mockResolvedValue(NextResponse.json({ error: 'Not signed in' }, { status: 401 }))
    expect((await post({ on: true })).status).toBe(401)
    expect(m.allow).not.toHaveBeenCalled()
  })

  it('turns on for the verified number only', async () => {
    expect(await (await post({ on: true })).json()).toEqual({ phone: owner.phone })
    expect(m.allow).toHaveBeenCalledWith('o-1', owner.phone)
    m.allow.mockClear()
    m.accountOwner.mockResolvedValue({ ...owner, phone_verified_at: null })
    expect((await post({ on: true })).status).toBe(400)
    expect(m.allow).not.toHaveBeenCalled()
  })

  it('turns off', async () => {
    expect(await (await post({ on: false })).json()).toEqual({ phone: null })
    expect(m.end).toHaveBeenCalledWith('o-1')
  })
})
