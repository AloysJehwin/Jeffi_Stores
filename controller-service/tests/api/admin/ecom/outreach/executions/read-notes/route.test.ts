import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest, NextResponse } from 'next/server'

const m = vi.hoisted(() => ({ read: vi.fn() }))
vi.mock('@/lib/auth/jwt', () => ({ requireAdminScope: vi.fn() }))
vi.mock('@/lib/auth/scopes', () => ({ isPlatformAdmin: vi.fn() }))
vi.mock('@/lib/i18n/api-text', () => ({ controllerApi: async (k: string) => k }))
vi.mock('@controller/lib/outreach/notes-read', () => ({ readNotes: m.read }))

import { POST } from '@controller/app/api/(admin)/admin/ecom/outreach/executions/read-notes/route'
import { requireAdminScope } from '@/lib/auth/jwt'
import { isPlatformAdmin } from '@/lib/auth/scopes'

const req = (body: unknown) => new NextRequest('http://localhost/x', { method: 'POST', body: JSON.stringify(body) })
const OUT = { found: { city: 'Testpur' }, dropped: [] }

beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(requireAdminScope).mockResolvedValue({ adminId: 'a1', role: 'administrator', scopes: [] } as any)
  vi.mocked(isPlatformAdmin).mockReturnValue(true)
  m.read.mockResolvedValue(OUT)
})

describe('POST /executions/read-notes', () => {
  it('reads the notes into the readable inputs among the names, under :write', async () => {
    const r = await POST(req({ notes: 'in Testpur', names: ['phone', 'city', 'notes', 7], values: { phone: '+91' } }))
    expect(r.status).toBe(200)
    expect(await r.json()).toEqual(OUT)
    expect(m.read).toHaveBeenCalledWith('in Testpur', { phone: '+91' }, ['city'])
    expect(requireAdminScope).toHaveBeenLastCalledWith(expect.anything(), 'ecom_outreach:write')
  })

  it('no notes is a 400; no readable input reads nothing', async () => {
    const empty = await POST(req({ notes: '  ', names: ['city', 'notes'] }))
    expect(empty.status).toBe(400)
    expect(await empty.json()).toEqual({ error: 'notesEmpty' })
    expect(await (await POST(req({ notes: 'x', names: ['city'] }))).json()).toEqual({ found: {}, dropped: [] })
    expect(m.read).not.toHaveBeenCalled()
  })

  it('401/403 for the wrong caller', async () => {
    vi.mocked(requireAdminScope).mockResolvedValueOnce(NextResponse.json({ error: 'Unauthorized' }, { status: 401 }))
    expect((await POST(req({ notes: 'x', names: ['city', 'notes'] }))).status).toBe(401)
    vi.mocked(isPlatformAdmin).mockReturnValue(false)
    expect((await POST(req({ notes: 'x', names: ['city', 'notes'] }))).status).toBe(403)
    expect(m.read).not.toHaveBeenCalled()
  })
})
