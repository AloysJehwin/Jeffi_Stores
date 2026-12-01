import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest, NextResponse } from 'next/server'

vi.mock('@/lib/support/http', () => ({ adminFor: vi.fn(), agentRef: vi.fn() }))
vi.mock('@/lib/support/inbox/send', () => ({ recordScopes: vi.fn() }))
vi.mock('@/lib/support/inbox/record', () => ({ sendDocumentToRecord: vi.fn() }))

import { POST } from '@admin/app/api/(admin)/admin/support/send-document/route'
import { adminFor, agentRef } from '@/lib/support/http'
import { recordScopes } from '@/lib/support/inbox/send'
import { sendDocumentToRecord } from '@/lib/support/inbox/record'
import { InboxError } from '@/lib/support/inbox/errors'

const ID = '3f2b8f0e-5a41-4c43-9d1b-0a9d3f6b7c10'
const req = (body: unknown) => new NextRequest('http://localhost/api/admin/support/send-document', { method: 'POST', body: JSON.stringify(body) })
const deny = (status: number) => NextResponse.json({ error: 'no' }, { status })
const admin = (scopes: string[]) => ({ adminId: 'a1', role: 'admin', scopes })
const agent = { adminId: 'a1', name: 'Agent', lang: 'en' }

beforeEach(() => {
  vi.resetAllMocks()
  vi.mocked(adminFor).mockResolvedValue(admin(['invoices:read']) as any)
  vi.mocked(agentRef).mockResolvedValue(agent as any)
  vi.mocked(recordScopes).mockReturnValue(['invoices:read'])
})

describe('POST /api/admin/support/send-document', () => {
  it('rejects unauthenticated and missing customers:write', async () => {
    vi.mocked(adminFor).mockResolvedValueOnce(deny(401))
    expect((await POST(req({ doc: 'invoice', id: ID }))).status).toBe(401)
    vi.mocked(adminFor).mockResolvedValueOnce(deny(403))
    expect((await POST(req({ doc: 'invoice', id: ID }))).status).toBe(403)
    expect(adminFor).toHaveBeenCalledWith(expect.anything(), 'customers:write')
    expect(sendDocumentToRecord).not.toHaveBeenCalled()
  })

  it('rejects an unknown document or a bad id', async () => {
    expect((await POST(req({ doc: 'receipt', id: ID }))).status).toBe(400)
    expect((await POST(req({ doc: 'invoice', id: 'x' }))).status).toBe(400)
  })

  it('needs the record scope too', async () => {
    vi.mocked(adminFor).mockResolvedValue(admin([]) as any)
    expect((await POST(req({ doc: 'invoice', id: ID }))).status).toBe(403)
    expect(recordScopes).toHaveBeenCalledWith({ kind: 'document', doc: 'invoice', id: ID })
    expect(sendDocumentToRecord).not.toHaveBeenCalled()
  })

  it('sends the document and returns the result', async () => {
    vi.mocked(sendDocumentToRecord).mockResolvedValue({ sessionId: 's1', message: { id: 'm1' } } as any)
    const res = await POST(req({ doc: 'invoice', id: ID }))
    expect(await res.json()).toEqual({ sessionId: 's1', message: { id: 'm1' } })
    expect(sendDocumentToRecord).toHaveBeenCalledWith({ admin: admin(['invoices:read']), agent }, { doc: 'invoice', id: ID })
  })

  it('maps an inbox error to its status and anything else to 500', async () => {
    vi.mocked(sendDocumentToRecord).mockRejectedValueOnce(new InboxError('no phone', 422))
    const res = await POST(req({ doc: 'order', id: ID }))
    expect(res.status).toBe(422)
    expect(await res.json()).toEqual({ error: 'no phone' })
    vi.mocked(sendDocumentToRecord).mockRejectedValueOnce(new Error('db'))
    expect((await POST(req({ doc: 'order', id: ID }))).status).toBe(500)
  })
})
