import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest } from 'next/server'

// POST /chats/[sessionId]/interactive: the gate, validation, closed chat, window_closed and the send.

vi.mock('@/lib/auth/jwt', () => ({ authenticateAdmin: vi.fn(), authenticateAnyUser: vi.fn(), authenticateBusiness: vi.fn() }))
vi.mock('@/lib/auth/scopes', () => ({ hasScope: vi.fn(), isPlatformOwner: vi.fn() }))
vi.mock('@/lib/shared/db', () => ({ query: vi.fn(), queryOne: vi.fn(), queryMany: vi.fn() }))
vi.mock('@/lib/support/sessions', () => ({ getSessionRow: vi.fn(), getSessionDto: vi.fn() }))
vi.mock('@/lib/shared/messaging', () => ({ getWhatsAppProvider: vi.fn() }))
vi.mock('@/lib/tenancy/tenant-context', () => ({ billingTenantId: vi.fn().mockResolvedValue('t1') }))
vi.mock('@/lib/messaging/tenant-senders', () => ({ PLATFORM_TENANT_ID: 'platform', getTenantSender: vi.fn() }))
vi.mock('@/lib/messaging/meta-graph', () => ({ MetaGraphError: class extends Error {}, sendCloudMessage: vi.fn() }))
vi.mock('@/lib/support/messages', () => ({ postMessage: vi.fn() }))
vi.mock('@/lib/whatsapp/products', () => ({ takeChat: vi.fn() }))
vi.mock('@/lib/whatsapp/chats', () => ({ updateWaChat: vi.fn() }))

import * as route from '@admin/app/api/(admin)/admin/whatsapp/chats/[sessionId]/interactive/route'
import { authenticateAdmin } from '@/lib/auth/jwt'
import { hasScope } from '@/lib/auth/scopes'
import { queryOne } from '@/lib/shared/db'
import { getSessionRow, getSessionDto } from '@/lib/support/sessions'
import { getTenantSender } from '@/lib/messaging/tenant-senders'
import { sendCloudMessage } from '@/lib/messaging/meta-graph'
import { postMessage } from '@/lib/support/messages'
import { takeChat } from '@/lib/whatsapp/products'
import { updateWaChat } from '@/lib/whatsapp/chats'

const SID = '11111111-1111-4111-8111-111111111111'
const PARAMS = { params: Promise.resolve({ sessionId: SID }) }
const post = (body?: unknown) => new NextRequest(`http://localhost/api/admin/whatsapp/chats/${SID}/interactive`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body ?? {}) })
const admin = (scopes: string[]) => ({ adminId: 'admin-1', email: 'a@jeffi.in', role: 'admin', scopes })
const chat = (over: Record<string, unknown> = {}) => ({ id: SID, status: 'open', channel: 'whatsapp', wa_provider: 'meta', wa_audience: 'customer', contact_phone: '+919810000000', wa_window_expires_at: new Date(Date.now() + 3600_000).toISOString(), ...over })
const body = { type: 'button', body: 'Shall we go ahead?', buttons: ['Confirm', 'Cancel'] }

beforeEach(() => {
  vi.resetAllMocks()
  vi.spyOn(console, 'error').mockImplementation(() => {})
  vi.mocked(authenticateAdmin).mockResolvedValue(admin(['whatsapp:read', 'whatsapp:write']) as any)
  vi.mocked(hasScope).mockImplementation(((_r: string, scopes: string[], scope: string) => scopes.includes(scope)) as any)
  vi.mocked(getSessionRow).mockResolvedValue(chat() as any)
  vi.mocked(getSessionDto).mockResolvedValue({ id: SID } as any)
  vi.mocked(queryOne).mockResolvedValue({ name: 'Asha', support_language: 'en' } as any)
  vi.mocked(getTenantSender).mockResolvedValue({ provider: 'meta', sender: '+1', config: { access_token: 'tok', phone_number_id: 'pn1' } } as any)
  vi.mocked(sendCloudMessage).mockResolvedValue('wamid.X')
  vi.mocked(takeChat).mockImplementation((async (s: any) => s) as any)
  vi.mocked(postMessage).mockResolvedValue({ id: 'm1' } as any)
})

describe('POST interactive', () => {
  it('401 without an admin, 403 without whatsapp:write', async () => {
    vi.mocked(authenticateAdmin).mockResolvedValue(null)
    expect((await route.POST(post(body), PARAMS)).status).toBe(401)
    vi.mocked(authenticateAdmin).mockResolvedValue(admin(['whatsapp:read']) as any)
    expect((await route.POST(post(body), PARAMS)).status).toBe(403)
    expect(sendCloudMessage).not.toHaveBeenCalled()
  })

  it('a closed chat is reopened, then the message goes out', async () => {
    vi.mocked(getSessionRow).mockResolvedValueOnce(chat({ status: 'closed' }) as any).mockResolvedValue(chat() as any)
    const res = await route.POST(post(body), PARAMS)
    expect(res.status).toBe(200)
    expect(updateWaChat).toHaveBeenCalledWith(SID, { status: 'open' })
  })

  it('400 for more than 3 buttons, a long title or no text', async () => {
    for (const bad of [{ ...body, buttons: ['a', 'b', 'c', 'd'] }, { ...body, buttons: ['x'.repeat(21)] }, { ...body, body: '' }, {}]) {
      expect((await route.POST(post(bad), PARAMS)).status).toBe(400)
    }
    expect(sendCloudMessage).not.toHaveBeenCalled()
  })

  it('409 window_closed outside the 24 h window', async () => {
    vi.mocked(getSessionRow).mockResolvedValue(chat({ wa_window_expires_at: new Date(Date.now() - 1000).toISOString() }) as any)
    const res = await route.POST(post(body), PARAMS)
    expect(res.status).toBe(409)
    expect((await res.json()).code).toBe('window_closed')
    expect(sendCloudMessage).not.toHaveBeenCalled()
  })

  it('sends buttons and returns the recorded message', async () => {
    const res = await route.POST(post(body), PARAMS)
    expect(res.status).toBe(200)
    expect((await res.json()).message).toEqual({ id: 'm1' })
    expect(sendCloudMessage).toHaveBeenCalledWith('pn1', 'tok', expect.objectContaining({ type: 'interactive' }))
    expect(postMessage).toHaveBeenCalledWith(expect.objectContaining({ providerSid: 'wamid.X', text: 'Shall we go ahead?\n▫ Confirm\n▫ Cancel' }))
  })

  it('sends a list', async () => {
    const res = await route.POST(post({ type: 'list', body: 'Pick', button: 'Choose', rows: [{ title: 'A' }, { title: 'B', description: 'second' }] }), PARAMS)
    expect(res.status).toBe(200)
  })

  it('500 with a generic message on an unexpected failure', async () => {
    vi.mocked(sendCloudMessage).mockRejectedValue(new Error('boom'))
    const res = await route.POST(post(body), PARAMS)
    expect(res.status).toBe(500)
    expect((await res.json()).error).toBe('The message could not be sent.')
  })
})
