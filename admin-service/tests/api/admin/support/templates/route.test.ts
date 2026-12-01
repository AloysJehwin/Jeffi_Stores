import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest, NextResponse } from 'next/server'

vi.mock('@/lib/support/http', () => ({ adminFor: vi.fn() }))
vi.mock('@/lib/support/inbox/templates', () => ({ listInboxTemplates: vi.fn() }))

import { GET } from '@admin/app/api/(admin)/admin/support/templates/route'
import { adminFor } from '@/lib/support/http'
import { listInboxTemplates } from '@/lib/support/inbox/templates'
import { InboxError } from '@/lib/support/inbox/errors'

const req = () => new NextRequest('http://localhost/api/admin/support/templates')
const deny = (status: number) => NextResponse.json({ error: 'no' }, { status })

beforeEach(() => {
  vi.resetAllMocks()
  vi.mocked(adminFor).mockResolvedValue({ adminId: 'a1' } as any)
})

describe('GET /api/admin/support/templates', () => {
  it('rejects unauthenticated and missing customers:read', async () => {
    vi.mocked(adminFor).mockResolvedValueOnce(deny(401))
    expect((await GET(req())).status).toBe(401)
    vi.mocked(adminFor).mockResolvedValueOnce(deny(403))
    expect((await GET(req())).status).toBe(403)
    expect(adminFor).toHaveBeenCalledWith(expect.anything(), 'customers:read')
    expect(listInboxTemplates).not.toHaveBeenCalled()
  })

  it('returns the templates as listed', async () => {
    vi.mocked(listInboxTemplates).mockResolvedValue({ templates: [{ slug: 'hello' }] } as any)
    expect(await (await GET(req())).json()).toEqual({ templates: [{ slug: 'hello' }] })
  })

  it('maps an inbox error to its status and anything else to 500', async () => {
    vi.mocked(listInboxTemplates).mockRejectedValueOnce(new InboxError('not connected', 409, 'no_number'))
    const res = await GET(req())
    expect(res.status).toBe(409)
    expect(await res.json()).toEqual({ error: 'not connected', code: 'no_number' })
    vi.mocked(listInboxTemplates).mockRejectedValueOnce(new Error('db'))
    expect((await GET(req())).status).toBe(500)
  })
})
