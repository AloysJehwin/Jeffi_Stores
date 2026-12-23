import { describe, it, expect, vi, beforeEach } from 'vitest'
import { inspect } from 'node:util'
import { NextRequest, NextResponse } from 'next/server'

vi.mock('@/lib/auth/jwt', () => ({ requireAdminScope: vi.fn() }))
vi.mock('@/lib/finance/bank-reconciliation/imports', () => ({ MAX_STATEMENT_BYTES: 10 * 1024 * 1024, previewStatement: vi.fn(), importStatement: vi.fn() }))

import { POST } from '@admin/app/api/(admin)/admin/financial/bank/upload/route'
import { requireAdminScope } from '@/lib/auth/jwt'
import { importStatement, previewStatement } from '@/lib/finance/bank-reconciliation/imports'

const BASE = 'http://localhost/api/admin/financial/bank/upload'
const ACCOUNT = '11111111-1111-4111-8111-111111111111'
const PDF = [0x25, 0x50, 0x44, 0x46, 0x2d]
const sent = { fileName: 'stmt.pdf', bytes: expect.any(Uint8Array), password: 'secret', bankHint: null, accountId: null }

function upload(fields: Record<string, string> = {}, withFile = true) {
  const fd = new FormData()
  if (withFile) fd.append('file', new File([new Uint8Array(PDF)], 'stmt.pdf', { type: 'application/pdf' }))
  fd.append('password', 'secret')
  for (const [k, v] of Object.entries(fields)) fd.append(k, v)
  return new NextRequest(BASE, { method: 'POST', body: fd })
}

beforeEach(() => {
  vi.resetAllMocks()
  vi.mocked(requireAdminScope).mockResolvedValue({ adminId: 'a1' } as any)
})

describe('POST /api/admin/financial/bank/upload', () => {
  it.each([[401], [403]])('passes through the %i from requireAdminScope', async (status) => {
    vi.mocked(requireAdminScope).mockResolvedValue(NextResponse.json({ error: 'no' }, { status }) as any)
    expect((await POST(upload())).status).toBe(status)
    expect(requireAdminScope).toHaveBeenCalledWith(expect.anything(), 'financial:write')
    expect(previewStatement).not.toHaveBeenCalled()
  })

  it('413s a declared body far over the limit before reading it', async () => {
    const r = new NextRequest(BASE, { method: 'POST', body: 'x' })
    // The test Request drops a Content-Length given to its constructor.
    r.headers.set('content-length', String(20 * 1024 * 1024))
    const res = await POST(r)
    expect(res.status).toBe(413)
    expect(await res.json()).toEqual({ error: 'too_large' })
    expect(previewStatement).not.toHaveBeenCalled()
  })

  it('400s without a file', async () => {
    const asText = new FormData()
    asText.append('file', 'stmt.pdf')
    for (const r of [upload({}, false), new NextRequest(BASE, { method: 'POST', body: asText }), new NextRequest(BASE, { method: 'POST', body: '{}' })]) {
      const res = await POST(r)
      expect(res.status).toBe(400)
      expect(await res.json()).toEqual({ error: 'file_required' })
    }
    expect(previewStatement).not.toHaveBeenCalled()
  })

  it('404s an account id that is not a uuid', async () => {
    const res = await POST(upload({ accountId: 'not-a-uuid' }))
    expect(res.status).toBe(404)
    expect(await res.json()).toEqual({ error: 'account_not_found' })
    expect(previewStatement).not.toHaveBeenCalled()
  })

  it('previews by default, handing the bytes and password to the parser', async () => {
    vi.mocked(previewStatement).mockResolvedValue({ ok: true, lines: 3 } as any)
    const res = await POST(upload())
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ ok: true, lines: 3 })
    expect(previewStatement).toHaveBeenCalledWith(sent)
    expect(Array.from(vi.mocked(previewStatement).mock.calls[0][0].bytes)).toEqual(PDF)
    expect(importStatement).not.toHaveBeenCalled()
  })

  it('passes the account and bank hint to the preview', async () => {
    vi.mocked(previewStatement).mockResolvedValue({ ok: true } as any)
    await POST(upload({ accountId: ACCOUNT, bankHint: 'tmb' }))
    expect(previewStatement).toHaveBeenCalledWith({ ...sent, accountId: ACCOUNT, bankHint: 'tmb' })
  })

  it.each([['password_required', 422], ['too_large', 413], ['account_not_found', 404]])('answers a failed preview (%s) with %i', async (error, status) => {
    vi.mocked(previewStatement).mockResolvedValue({ ok: false, error } as any)
    const res = await POST(upload())
    expect(res.status).toBe(status)
    expect(await res.json()).toEqual({ ok: false, error })
  })

  it('imports with mode=import for the admin, with the new-account fields', async () => {
    vi.mocked(importStatement).mockResolvedValue({ ok: true, importId: 'imp-1', imported: 3 } as any)
    const res = await POST(upload({ mode: 'import', nickname: 'Main', openingBalance: '500' }))
    expect(res.status).toBe(201)
    expect(await res.json()).toEqual({ ok: true, importId: 'imp-1', imported: 3 })
    expect(importStatement).toHaveBeenCalledWith({ ...sent, newAccount: { nickname: 'Main', openingBalancePaise: 50000 } }, 'a1')
    expect(previewStatement).not.toHaveBeenCalled()
  })

  it('leaves out an opening balance nobody typed and 400s one that is not a number', async () => {
    vi.mocked(importStatement).mockResolvedValue({ ok: true } as any)
    await POST(upload({ mode: 'import' }))
    expect(importStatement).toHaveBeenCalledWith({ ...sent, newAccount: { nickname: null } }, 'a1')
    const res = await POST(upload({ mode: 'import', openingBalance: 'abc' }))
    expect(res.status).toBe(400)
    expect(await res.json()).toEqual({ error: 'amount_invalid' })
    expect(importStatement).toHaveBeenCalledTimes(1)
  })

  it.each([['already_imported', 409], ['account_not_found', 404], ['too_large', 413], ['unreadable', 422]])('answers a failed import (%s) with %i', async (error, status) => {
    vi.mocked(importStatement).mockResolvedValue({ ok: false, error } as any)
    const res = await POST(upload({ mode: 'import' }))
    expect(res.status).toBe(status)
    expect(await res.json()).toEqual({ ok: false, error })
  })

  it('never logs the password', async () => {
    const spies = [vi.spyOn(console, 'log').mockImplementation(() => {}), vi.spyOn(console, 'warn').mockImplementation(() => {}), vi.spyOn(console, 'error').mockImplementation(() => {})]
    vi.mocked(previewStatement).mockResolvedValue({ ok: false, error: 'wrong_password' } as any)
    vi.mocked(importStatement).mockResolvedValue({ ok: false, error: 'unreadable' } as any)
    await POST(upload())
    await POST(upload({ mode: 'import' }))
    expect(importStatement).toHaveBeenCalledWith(expect.objectContaining({ password: 'secret' }), 'a1')
    expect(inspect(spies.map((s) => s.mock.calls), { depth: 8 })).not.toContain('secret')
  })
})
