import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest, NextResponse } from 'next/server'

const m = vi.hoisted(() => ({ checkSheet: vi.fn(), sheetConnection: vi.fn() }))
vi.mock('@/lib/auth/jwt', () => ({ requireAdminScope: vi.fn() }))
vi.mock('@/lib/auth/scopes', () => ({ isPlatformAdmin: vi.fn() }))
vi.mock('@controller/lib/outreach/import', () => ({
  ImportError: class ImportError extends Error {
    constructor(message: string, public status = 400) {
      super(message)
    }
  },
}))
vi.mock('@controller/lib/outreach/list-sync', () => ({ checkSheet: m.checkSheet, sheetConnection: m.sheetConnection }))

import { GET, POST } from '@controller/app/api/(admin)/admin/ecom/outreach/lists/sheet/route'
import { ImportError } from '@controller/lib/outreach/import'
import { requireAdminScope } from '@/lib/auth/jwt'
import { isPlatformAdmin } from '@/lib/auth/scopes'

const url = 'http://localhost/api/admin/ecom/outreach/lists/sheet'
const json = (body: unknown) => new NextRequest(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })

beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(requireAdminScope).mockResolvedValue({ adminId: 'a1', role: 'administrator', scopes: [] } as any)
  vi.mocked(isPlatformAdmin).mockReturnValue(true)
  m.sheetConnection.mockResolvedValue({ connected: true, kind: 'service_account', serviceAccountEmail: 'sa@proj.iam', canCreate: false })
  m.checkSheet.mockResolvedValue({ spreadsheetId: 's1', title: 'Leads', tabs: ['Sheet1'], headers: ['name'], mapping: {}, missing: [] })
})

describe('/api/admin/ecom/outreach/lists/sheet', () => {
  it('401 / 403 gates', async () => {
    vi.mocked(requireAdminScope).mockResolvedValueOnce(NextResponse.json({ error: 'Unauthorized' }, { status: 401 }))
    expect((await GET(new NextRequest(url))).status).toBe(401)
    vi.mocked(isPlatformAdmin).mockReturnValue(false)
    expect((await POST(json({ sheetUrl: 'x' }))).status).toBe(403)
    expect(m.checkSheet).not.toHaveBeenCalled()
    expect(requireAdminScope).toHaveBeenCalledWith(expect.anything(), 'ecom_outreach:read')
  })

  it('GET returns the Google Sheets connection', async () => {
    const res = await GET(new NextRequest(url))
    expect(res.status).toBe(200)
    expect(await res.json()).toMatchObject({ connected: true, kind: 'service_account', serviceAccountEmail: 'sa@proj.iam' })
  })

  it('GET 500s when the connection lookup fails', async () => {
    m.sheetConnection.mockRejectedValue(new Error('no creds'))
    const res = await GET(new NextRequest(url))
    expect(res.status).toBe(500)
    expect((await res.json()).error).toBe('no creds')
  })

  it('POST 400s a missing or empty sheet link', async () => {
    expect((await POST(json({}))).status).toBe(400)
    expect((await POST(json({ sheetUrl: '  ' }))).status).toBe(400)
    expect((await POST(json({ sheetUrl: 'x', agentId: 'nope' }))).status).toBe(400)
    expect(m.checkSheet).not.toHaveBeenCalled()
  })

  it('POST checks the sheet', async () => {
    const res = await POST(json({ sheetUrl: ' https://docs.google.com/spreadsheets/d/abc ', sheetTitle: 'Leads' }))
    expect(res.status).toBe(200)
    expect((await res.json()).check.spreadsheetId).toBe('s1')
    expect(m.checkSheet).toHaveBeenCalledWith(null, 'https://docs.google.com/spreadsheets/d/abc', 'Leads')
  })

  it('POST answers an unshared sheet with its status and the address to share with', async () => {
    m.checkSheet.mockRejectedValue(new ImportError('Share the sheet with us', 403))
    const res = await POST(json({ sheetUrl: 'x' }))
    expect(res.status).toBe(403)
    expect(await res.json()).toEqual({ error: 'Share the sheet with us', serviceAccountEmail: 'sa@proj.iam' })
  })

  it('POST 500s an unexpected failure', async () => {
    m.checkSheet.mockRejectedValue(new Error('boom'))
    expect((await POST(json({ sheetUrl: 'x' }))).status).toBe(500)
  })
})
