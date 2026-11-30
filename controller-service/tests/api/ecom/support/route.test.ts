import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest, NextResponse } from 'next/server'

const owner = vi.hoisted(() => ({ ownerApi: vi.fn<(...a: any[]) => any>() }))
vi.mock('@controller/lib/ecom/owner-api', () => owner)
const store = vi.hoisted(() => ({ ownerConversationRow: vi.fn<(...a: any[]) => any>(), listMessages: vi.fn<(...a: any[]) => any>() }))
vi.mock('@controller/lib/owner-support/store', () => store)
const inbound = vi.hoisted(() => ({ handleOwnerChat: vi.fn<(...a: any[]) => any>() }))
vi.mock('@controller/lib/owner-support/inbound', () => inbound)

import { GET, POST } from '@controller/app/api/(ecom)/ecom/support/route'

const url = 'http://localhost/api/ecom/support'
const post = (body: unknown) => POST(new NextRequest(url, { method: 'POST', body: typeof body === 'string' ? body : JSON.stringify(body) }))
const m = (o: Record<string, unknown>) => ({ id: 'm', body: 'b', channel: 'chat', createdAt: '2026-01-01T00:00:00Z', sender: 'owner', status: 'received', ...o })

beforeEach(() => {
  vi.clearAllMocks()
  owner.ownerApi.mockResolvedValue({ owner: { id: 'o-1', email: 'o@x.in', name: 'Olu' }, tenant: { id: 't-1' } })
  store.ownerConversationRow.mockResolvedValue({ id: 'c-1', status: 'open' })
  store.listMessages.mockResolvedValue([])
})

describe('GET /api/ecom/support', () => {
  it('passes the ownerApi refusal through', async () => {
    owner.ownerApi.mockResolvedValue(NextResponse.json({ error: 'Unauthorized' }, { status: 401 }))
    expect((await GET(new NextRequest(url))).status).toBe(401)
    expect(store.ownerConversationRow).not.toHaveBeenCalled()
  })

  it('returns an empty thread without a conversation row', async () => {
    store.ownerConversationRow.mockResolvedValue(null)
    const res = await GET(new NextRequest(url))
    expect(await res.json()).toEqual({ conversationId: null, status: null, messages: [] })
    expect(store.ownerConversationRow).toHaveBeenCalledWith('o-1', 't-1')
    expect(store.listMessages).not.toHaveBeenCalled()
  })

  it('hides notes, failed team messages and team identity', async () => {
    store.listMessages.mockResolvedValue([
      m({ id: '1', sender: 'owner', body: 'help' }),
      m({ id: '2', sender: 'admin', status: 'sent', body: 'on it', channel: 'whatsapp', adminId: 'a-1', authorName: 'Asha' }),
      m({ id: '3', sender: 'admin', status: 'failed', body: 'lost' }),
      m({ id: '4', sender: 'system', status: 'sent', body: 'sys' }),
      m({ id: '5', sender: 'owner', status: 'failed', body: 'mine failed' }),
    ])
    const res = await GET(new NextRequest(url))
    expect(await res.json()).toEqual({
      conversationId: 'c-1',
      status: 'open',
      messages: [
        { id: '1', from: 'owner', body: 'help', channel: 'chat', at: '2026-01-01T00:00:00Z' },
        { id: '2', from: 'team', body: 'on it', channel: 'whatsapp', at: '2026-01-01T00:00:00Z' },
        { id: '5', from: 'owner', body: 'mine failed', channel: 'chat', at: '2026-01-01T00:00:00Z' },
      ],
    })
    expect(store.listMessages).toHaveBeenCalledWith('c-1', { notes: false })
  })
})

describe('POST /api/ecom/support', () => {
  it('passes the ownerApi refusal through', async () => {
    owner.ownerApi.mockResolvedValue(NextResponse.json({ error: 'Unauthorized' }, { status: 401 }))
    expect((await post({ text: 'hi' })).status).toBe(401)
    expect(inbound.handleOwnerChat).not.toHaveBeenCalled()
  })

  it.each([[{}], [{ text: '   ' }], [{ text: 'x'.repeat(4001) }], ['not json']])('400s for a bad body %#', async body => {
    expect((await post(body)).status).toBe(400)
    expect(inbound.handleOwnerChat).not.toHaveBeenCalled()
  })

  it('hands the message to handleOwnerChat and returns the thread (201)', async () => {
    store.listMessages.mockResolvedValue([m({ id: '1', body: 'hello' })])
    const res = await post({ text: '  hello  ' })
    expect(res.status).toBe(201)
    expect(inbound.handleOwnerChat).toHaveBeenCalledWith({ id: 'o-1', email: 'o@x.in', name: 'Olu' }, 't-1', 'hello')
    expect(await res.json()).toEqual({
      conversationId: 'c-1',
      status: 'open',
      messages: [{ id: '1', from: 'owner', body: 'hello', channel: 'chat', at: '2026-01-01T00:00:00Z' }],
    })
  })
})
