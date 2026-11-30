import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest, NextResponse } from 'next/server'

const m = vi.hoisted(() => ({ previewFile: vi.fn(), previewSheet: vi.fn() }))
vi.mock('@/lib/auth/jwt', () => ({ requireAdminScope: vi.fn() }))
vi.mock('@/lib/auth/scopes', () => ({ isPlatformAdmin: vi.fn() }))
vi.mock('@controller/lib/outreach/import', () => ({
  ImportError: class ImportError extends Error {
    constructor(message: string, public status = 400) {
      super(message)
    }
  },
}))
vi.mock('@controller/lib/outreach/list-sync', () => ({ previewFile: m.previewFile, previewSheet: m.previewSheet }))

import { POST } from '@controller/app/api/(admin)/admin/ecom/outreach/lists/preview/route'
import { ImportError } from '@controller/lib/outreach/import'
import { requireAdminScope } from '@/lib/auth/jwt'
import { isPlatformAdmin } from '@/lib/auth/scopes'

const url = 'http://localhost/api/admin/ecom/outreach/lists/preview'
const AGENT = '11111111-1111-4111-8111-111111111111'
const json = (body: unknown) => new NextRequest(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
const upload = (fields: Record<string, string>, file?: File) => {
  const fd = new FormData()
  for (const [k, v] of Object.entries(fields)) fd.set(k, v)
  if (file) fd.set('file', file)
  return new NextRequest(url, { method: 'POST', body: fd })
}
const csv = () => new File(['name,phone\nA,9876543210'], 'leads.csv', { type: 'text/csv' })

beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(requireAdminScope).mockResolvedValue({ adminId: 'a1', role: 'administrator', scopes: [] } as any)
  vi.mocked(isPlatformAdmin).mockReturnValue(true)
  m.previewFile.mockResolvedValue({ spec: { skillId: null, title: 'Showcase', inputs: [{ secret: 1 }] }, preview: { total: 1, valid: 1 } })
  m.previewSheet.mockResolvedValue({ spec: { skillId: AGENT, title: 'Jobs', inputs: [] }, preview: { total: 3 }, check: { spreadsheetId: 's1' } })
})

describe('POST /api/admin/ecom/outreach/lists/preview', () => {
  it('401 / 403 gates', async () => {
    vi.mocked(requireAdminScope).mockResolvedValueOnce(NextResponse.json({ error: 'Unauthorized' }, { status: 401 }))
    expect((await POST(json({ sheetUrl: 'x' }))).status).toBe(401)
    vi.mocked(isPlatformAdmin).mockReturnValue(false)
    expect((await POST(json({ sheetUrl: 'x' }))).status).toBe(403)
    expect(m.previewSheet).not.toHaveBeenCalled()
    expect(requireAdminScope).toHaveBeenCalledWith(expect.anything(), 'ecom_outreach:read')
  })

  it('400s a JSON body without a sheet link', async () => {
    expect((await POST(json({ sheetUrl: '' }))).status).toBe(400)
    expect((await POST(json({}))).status).toBe(400)
    expect(m.previewSheet).not.toHaveBeenCalled()
  })

  it('previews a sheet and strips the spec inputs', async () => {
    const res = await POST(json({ agentId: AGENT, sheetUrl: 'https://docs.google.com/spreadsheets/d/abc', sheetTitle: 'T', mapping: { name: 'Name' } }))
    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body).toEqual({ spec: { skillId: AGENT, title: 'Jobs' }, preview: { total: 3 }, sheet: { spreadsheetId: 's1' } })
    expect(m.previewSheet).toHaveBeenCalledWith(AGENT, 'https://docs.google.com/spreadsheets/d/abc', 'T', { name: 'Name' })
  })

  it('maps a sheet ImportError to its status', async () => {
    m.previewSheet.mockRejectedValue(new ImportError('Sheet not shared', 403))
    const res = await POST(json({ sheetUrl: 'x' }))
    expect(res.status).toBe(403)
    expect((await res.json()).error).toBe('Sheet not shared')
  })

  it('500s an unexpected failure', async () => {
    m.previewSheet.mockRejectedValue(new Error('boom'))
    expect((await POST(json({ sheetUrl: 'x' }))).status).toBe(500)
  })

  it('413s an upload declared larger than the cap', async () => {
    const req = new NextRequest(url, { method: 'POST', headers: { 'content-type': 'multipart/form-data; boundary=x' }, body: 'x' })
    // The fetch Headers drop a forged content-length, so the declared size is stubbed.
    const get = req.headers.get.bind(req.headers)
    vi.spyOn(req.headers, 'get').mockImplementation((k: string) => (k.toLowerCase() === 'content-length' ? String(16 * 1024 * 1024) : get(k)))
    expect((await POST(req)).status).toBe(413)
    expect(m.previewFile).not.toHaveBeenCalled()
  })

  it('400s an upload without a file, a bad agent id and bad mapping', async () => {
    expect((await POST(upload({ agent_id: 'default' }))).status).toBe(400)
    expect((await POST(upload({ agent_id: 'not-a-uuid' }, csv()))).status).toBe(400)
    expect((await POST(upload({ agent_id: 'default', mapping: '{nope' }, csv()))).status).toBe(400)
    expect((await POST(upload({ agent_id: 'default', mapping: JSON.stringify({ name: 5 }) }, csv()))).status).toBe(400)
    expect(m.previewFile).not.toHaveBeenCalled()
  })

  it('previews an upload for the built-in Showcase ("default" or empty agent) without writing', async () => {
    const res = await POST(upload({ agent_id: 'default', mapping: JSON.stringify({ phone: 'Mobile' }) }, csv()))
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ spec: { skillId: null, title: 'Showcase' }, preview: { total: 1, valid: 1 } })
    expect(m.previewFile).toHaveBeenCalledWith(null, expect.any(Buffer), 'leads.csv', { phone: 'Mobile' })
    await POST(upload({}, csv()))
    expect(m.previewFile).toHaveBeenLastCalledWith(null, expect.any(Buffer), 'leads.csv', {})
  })

  it('passes a custom agent id through for an upload', async () => {
    await POST(upload({ agent_id: AGENT }, csv()))
    expect(m.previewFile).toHaveBeenCalledWith(AGENT, expect.any(Buffer), 'leads.csv', {})
  })

  it('maps an upload ImportError to its status', async () => {
    m.previewFile.mockRejectedValue(new ImportError('Unreadable file', 422))
    expect((await POST(upload({}, csv()))).status).toBe(422)
  })
})
