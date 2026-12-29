import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest, NextResponse } from 'next/server'

vi.mock('server-only', () => ({}))
const gate = vi.hoisted(() => ({ supportGate: vi.fn<(...a: any[]) => any>() }))
vi.mock('@controller/lib/owner-support/access', () => gate)
const inbox = vi.hoisted(() => ({ getPerson: vi.fn<(...a: any[]) => any>() }))
vi.mock('@controller/lib/owner-support/inbox', () => inbox)
const tr = vi.hoisted(() => ({ translateTheirs: vi.fn<(...a: any[]) => any>(), translateDraft: vi.fn<(...a: any[]) => any>() }))
vi.mock('@controller/lib/owner-support/translate', () => tr)

import { POST } from '@controller/app/api/(admin)/admin/ecom/support/people/[id]/translate/route'

const ID = '11111111-1111-4111-8111-111111111111'
const M1 = '44444444-4444-4444-8444-444444444444'
const PERSON = { key: 'owner:o1', id: ID, ownerConversationIds: [ID], teamConversationIds: [] }
const url = 'http://localhost/api/admin/ecom/support/people/x/translate'
const post = (body: unknown, id = ID) => POST(new NextRequest(url, { method: 'POST', body: JSON.stringify(body) }), { params: Promise.resolve({ id }) })

beforeEach(() => {
  vi.clearAllMocks()
  gate.supportGate.mockResolvedValue({ controllerUserId: 'c-1', name: 'Test Member', email: 'member@example.test', role: 'support' })
  inbox.getPerson.mockResolvedValue(PERSON)
  tr.translateTheirs.mockResolvedValue({ translations: { [M1]: 'My store is slow' }, skipped: [], walletEmpty: false })
  tr.translateDraft.mockResolvedValue({ text: 'मैं देख रहा हूँ', same: false, walletEmpty: false })
})

describe('POST /support/people/[id]/translate', () => {
  it('passes the gate refusal through (read)', async () => {
    gate.supportGate.mockResolvedValue(NextResponse.json({ error: 'Unauthorized' }, { status: 401 }))
    expect((await post({ lang: 'en', ids: [M1] })).status).toBe(401)
    expect(gate.supportGate.mock.calls[0][1]).toBe('read')
    expect(tr.translateTheirs).not.toHaveBeenCalled()
  })

  it('refuses an unknown language, no messages, and a person it cannot find', async () => {
    expect((await post({ lang: 'xx', ids: [M1] })).status).toBe(400)
    expect((await post({ lang: 'en', ids: [] })).status).toBe(400)
    expect((await post({ lang: 'en', text: '   ' })).status).toBe(400)
    expect((await post({ lang: 'en', ids: [M1] }, 'nope')).status).toBe(404)
    inbox.getPerson.mockResolvedValue(null)
    expect((await post({ lang: 'en', ids: [M1] })).status).toBe(404)
    expect(tr.translateTheirs).not.toHaveBeenCalled()
  })

  it("translates their messages of this person's chats into the member's language", async () => {
    const r = await post({ lang: 'en', ids: [M1] })
    expect(r.status).toBe(200)
    expect(await r.json()).toEqual({ translations: { [M1]: 'My store is slow' }, skipped: [], walletEmpty: false })
    expect(tr.translateTheirs).toHaveBeenCalledWith(PERSON, [M1], 'en')
  })

  it("turns the member's reply into their language, as it is when it already is, and says why it can't", async () => {
    expect(await (await post({ lang: 'hi', text: 'I am checking' })).json()).toEqual({ text: 'मैं देख रहा हूँ', same: false })
    expect(tr.translateDraft).toHaveBeenCalledWith('I am checking', 'hi')
    tr.translateDraft.mockResolvedValue({ text: null, same: true, walletEmpty: false })
    expect(await (await post({ lang: 'en', text: 'I am checking' })).json()).toEqual({ text: 'I am checking', same: true })
    tr.translateDraft.mockResolvedValue({ text: null, same: false, walletEmpty: true })
    const empty = await post({ lang: 'hi', text: 'I am checking' })
    expect([empty.status, (await empty.json()).code]).toEqual([402, 'wallet_empty'])
    tr.translateDraft.mockResolvedValue({ text: null, same: false, walletEmpty: false })
    expect((await post({ lang: 'hi', text: 'I am checking' })).status).toBe(502)
  })
})
