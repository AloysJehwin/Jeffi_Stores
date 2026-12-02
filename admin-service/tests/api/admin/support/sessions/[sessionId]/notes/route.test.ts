import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest, NextResponse } from 'next/server'

vi.mock('@/lib/support/http', () => ({ adminChat: vi.fn(), agentRef: vi.fn() }))
vi.mock('@/lib/support/inbox/notes', () => ({ addNote: vi.fn(), listNotes: vi.fn() }))

import { GET, POST } from '@admin/app/api/(admin)/admin/support/sessions/[sessionId]/notes/route'
import { adminChat, agentRef } from '@/lib/support/http'
import { addNote, listNotes } from '@/lib/support/inbox/notes'

const ctx = { params: Promise.resolve({ sessionId: 's1' }) }
const url = 'http://localhost/api/admin/support/sessions/s1/notes'
const get = () => new NextRequest(url)
const post = (body: unknown) => new NextRequest(url, { method: 'POST', body: JSON.stringify(body) })
const deny = (status: number) => NextResponse.json({ error: 'no' }, { status })
const me = { adminId: 'a1', name: 'Agent', lang: 'en' }

beforeEach(() => {
  vi.resetAllMocks()
  vi.mocked(adminChat).mockResolvedValue({ admin: { adminId: 'a1' }, session: { id: 's1' } } as any)
  vi.mocked(agentRef).mockResolvedValue(me as any)
})

describe('GET /api/admin/support/sessions/[sessionId]/notes', () => {
  it('rejects unauthenticated and missing customers:read', async () => {
    vi.mocked(adminChat).mockResolvedValueOnce(deny(401))
    expect((await GET(get(), ctx)).status).toBe(401)
    vi.mocked(adminChat).mockResolvedValueOnce(deny(403))
    expect((await GET(get(), ctx)).status).toBe(403)
    expect(adminChat).toHaveBeenCalledWith(expect.anything(), 's1', 'customers:read')
    expect(listNotes).not.toHaveBeenCalled()
  })

  it('returns the notes', async () => {
    vi.mocked(listNotes).mockResolvedValue([{ id: 'n1' }] as any)
    expect(await (await GET(get(), ctx)).json()).toEqual({ notes: [{ id: 'n1' }] })
    expect(listNotes).toHaveBeenCalledWith('s1')
  })

  it('reports a failure readably', async () => {
    vi.mocked(listNotes).mockRejectedValue(new Error('db'))
    expect((await GET(get(), ctx)).status).toBe(500)
  })
})

describe('POST /api/admin/support/sessions/[sessionId]/notes', () => {
  it('rejects unauthenticated and missing customers:write', async () => {
    vi.mocked(adminChat).mockResolvedValueOnce(deny(401))
    expect((await POST(post({ body: 'hi' }), ctx)).status).toBe(401)
    vi.mocked(adminChat).mockResolvedValueOnce(deny(403))
    expect((await POST(post({ body: 'hi' }), ctx)).status).toBe(403)
    expect(adminChat).toHaveBeenCalledWith(expect.anything(), 's1', 'customers:write')
    expect(addNote).not.toHaveBeenCalled()
  })

  it('rejects an empty or oversized note', async () => {
    expect((await POST(post({ body: '   ' }), ctx)).status).toBe(400)
    expect((await POST(post({ body: 'x'.repeat(4001) }), ctx)).status).toBe(400)
    expect((await POST(post({}), ctx)).status).toBe(400)
    expect(addNote).not.toHaveBeenCalled()
  })

  it('saves the trimmed note as the agent', async () => {
    vi.mocked(addNote).mockResolvedValue({ id: 'n1', body: 'call back' } as any)
    const res = await POST(post({ body: '  call back ' }), ctx)
    expect(await res.json()).toEqual({ note: { id: 'n1', body: 'call back' } })
    expect(addNote).toHaveBeenCalledWith('s1', me, 'call back')
  })

  it('reports a failure readably', async () => {
    vi.mocked(addNote).mockRejectedValue(new Error('db'))
    expect((await POST(post({ body: 'x' }), ctx)).status).toBe(500)
  })
})
