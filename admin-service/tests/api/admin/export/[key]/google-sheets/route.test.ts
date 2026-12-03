import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest, NextResponse } from 'next/server'

vi.mock('@/lib/auth/jwt', () => ({ requireAdminScope: vi.fn() }))
vi.mock('@/lib/drive/http', () => ({ driveActor: vi.fn() }))
vi.mock('@/lib/export/registry', () => ({ getExport: vi.fn() }))
vi.mock('@/lib/export/pipeline', () => ({
  ExportError: class extends Error {
    status = 400
  },
  buildDocument: vi.fn(),
  runContext: vi.fn(),
}))
vi.mock('@/lib/google-workspace/http', () => ({ workspaceFailure: vi.fn(() => NextResponse.json({ error: 'failed' }, { status: 502 })) }))
vi.mock('@/lib/google-workspace/sheets', () => ({ exportToSheet: vi.fn(), sheetLink: vi.fn() }))
vi.mock('@/lib/shared/admin-audit', () => ({ logAdminAudit: vi.fn(async () => {}) }))

import { GET, POST } from '@admin/app/api/(admin)/admin/export/[key]/google-sheets/route'
import { requireAdminScope } from '@/lib/auth/jwt'
import { driveActor } from '@/lib/drive/http'
import { getExport } from '@/lib/export/registry'
import { runContext } from '@/lib/export/pipeline'
import { exportToSheet, sheetLink } from '@/lib/google-workspace/sheets'

const ctx = { params: Promise.resolve({ key: 'orders' }) }
const url = 'http://localhost/api/admin/export/orders/google-sheets'
const post = (body: unknown) => new NextRequest(url, { method: 'POST', body: JSON.stringify(body) })
const options = { format: 'pdf', scope: 'all', columns: ['a'], filters: {}, branding: {} }

beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(getExport).mockReturnValue({ key: 'orders', noun: 'Orders', scope: 'orders:read' } as any)
  vi.mocked(requireAdminScope).mockResolvedValue({ adminId: 'a1' } as any)
  vi.mocked(driveActor).mockResolvedValue({ adminId: 'a1' } as any)
  vi.mocked(runContext).mockResolvedValue({ ctx: { scope: 'all' } } as any)
})

describe('/api/admin/export/[key]/google-sheets', () => {
  it('needs both the export scope and drive:write', async () => {
    vi.mocked(driveActor).mockResolvedValue(NextResponse.json({ error: 'no' }, { status: 403 }) as any)
    expect((await GET(new NextRequest(url), ctx)).status).toBe(403)
    expect((await POST(post({ mode: 'new', options }), ctx)).status).toBe(403)
    expect(requireAdminScope).toHaveBeenCalledWith(expect.anything(), 'orders:read')
    expect(driveActor).toHaveBeenCalledWith(expect.anything(), 'drive:write')
    expect(exportToSheet).not.toHaveBeenCalled()
  })

  it('404s an unknown export', async () => {
    vi.mocked(getExport).mockReturnValue(undefined as any)
    expect((await GET(new NextRequest(url), ctx)).status).toBe(404)
  })

  it('returns the linked sheet', async () => {
    vi.mocked(sheetLink).mockResolvedValue({ spreadsheetId: 's1' } as any)
    expect(await (await GET(new NextRequest(url), ctx)).json()).toEqual({ sheet: { spreadsheetId: 's1' } })
  })

  it('writes a sheet with the spreadsheet row cap whatever format is selected', async () => {
    expect((await POST(post({ options }), ctx)).status).toBe(400)
    vi.mocked(exportToSheet).mockResolvedValue({ spreadsheetId: 's1', rowCount: 3 } as any)
    expect((await POST(post({ mode: 'refresh', options }), ctx)).status).toBe(200)
    expect(vi.mocked(runContext).mock.calls[0][2].options.format).toBe('xlsx')
    expect(exportToSheet).toHaveBeenCalledWith(expect.objectContaining({ exportKey: 'orders', mode: 'refresh', adminId: 'a1' }))
  })

  it('maps a Google failure', async () => {
    vi.mocked(exportToSheet).mockRejectedValue(new Error('boom'))
    expect((await POST(post({ mode: 'new', options }), ctx)).status).toBe(502)
  })
})
