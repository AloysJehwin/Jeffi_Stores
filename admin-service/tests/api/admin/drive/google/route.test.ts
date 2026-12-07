import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest, NextResponse } from 'next/server'

vi.mock('@/lib/drive/http', () => ({ driveActor: vi.fn(), reqMeta: vi.fn(() => ({})) }))
vi.mock('@/lib/drive/access', () => ({ canWrite: vi.fn(() => true) }))
vi.mock('@/lib/google-workspace/http', () => ({
  auditWorkspace: vi.fn(async () => {}),
  workspaceFailure: vi.fn(() => NextResponse.json({ error: 'failed' }, { status: 502 })),
}))
vi.mock('@/lib/google-workspace/connection', () => ({ workspaceStatus: vi.fn() }))
vi.mock('@/lib/google-workspace/oauth', () => ({ consentUrl: vi.fn(), finishConnect: vi.fn(), disconnectWorkspace: vi.fn() }))
vi.mock('@/lib/google-workspace/browse', () => ({ browse: vi.fn(), previewFile: vi.fn() }))
vi.mock('@/lib/google-workspace/transfer', () => ({ importFromGoogle: vi.fn(), saveToGoogle: vi.fn(), isUuid: (v: unknown) => /^[0-9a-f-]{36}$/.test(String(v)), MAX_ITEMS: 200 }))
vi.mock('@/lib/google-workspace/sync', () => ({ linkFolder: vi.fn(), syncLink: vi.fn(), syncNow: vi.fn(), unlinkFolder: vi.fn() }))
vi.mock('@/lib/google-workspace/docs', () => ({ docLink: vi.fn(), editInDocs: vi.fn(), readDoc: vi.fn() }))

import { GET as status } from '@admin/app/api/(admin)/admin/drive/google/route'
import { GET as connect } from '@admin/app/api/(admin)/admin/drive/google/connect/route'
import { POST as finish } from '@admin/app/api/(admin)/admin/drive/google/finish/route'
import { POST as disconnect } from '@admin/app/api/(admin)/admin/drive/google/disconnect/route'
import { GET as files } from '@admin/app/api/(admin)/admin/drive/google/files/route'
import { GET as preview } from '@admin/app/api/(admin)/admin/drive/google/files/[id]/preview/route'
import { POST as importFiles } from '@admin/app/api/(admin)/admin/drive/google/import/route'
import { POST as save } from '@admin/app/api/(admin)/admin/drive/google/save/route'
import * as sync from '@admin/app/api/(admin)/admin/drive/google/sync/[folderId]/route'
import * as docs from '@admin/app/api/(admin)/admin/drive/google/docs/route'
import { driveActor } from '@/lib/drive/http'
import { workspaceStatus } from '@/lib/google-workspace/connection'
import { consentUrl, disconnectWorkspace, finishConnect } from '@/lib/google-workspace/oauth'
import { browse, previewFile } from '@/lib/google-workspace/browse'
import { importFromGoogle, saveToGoogle } from '@/lib/google-workspace/transfer'
import { linkFolder, syncLink, syncNow, unlinkFolder } from '@/lib/google-workspace/sync'
import { docLink, editInDocs, readDoc } from '@/lib/google-workspace/docs'

const BASE = 'http://localhost/api/admin/drive/google'
const ID = '11111111-1111-4111-8111-111111111111'
const get = (path: string) => new NextRequest(`${BASE}${path}`)
const send = (method: string, path: string, body?: unknown) => new NextRequest(`${BASE}${path}`, { method, body: body === undefined ? undefined : JSON.stringify(body) })
const folder = { params: Promise.resolve({ folderId: ID }) }
const asked = () => vi.mocked(driveActor).mock.calls.map(c => c[1])

beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(driveActor).mockResolvedValue({ adminId: 'a1', role: 'manager', scopes: ['drive:write'] } as any)
})

describe('Google Workspace routes', () => {
  it('stop at the drive gate', async () => {
    vi.mocked(driveActor).mockResolvedValue(NextResponse.json({ error: 'no' }, { status: 403 }) as any)
    const calls = [
      status(get('')),
      connect(get('/connect')),
      finish(send('POST', '/finish', {})),
      disconnect(send('POST', '/disconnect')),
      files(get('/files')),
      preview(get('/files/abc/preview'), { params: Promise.resolve({ id: 'abc' }) }),
      importFiles(send('POST', '/import', {})),
      save(send('POST', '/save', {})),
      sync.GET(get(`/sync/${ID}`), folder),
      sync.PUT(send('PUT', `/sync/${ID}`, {}), folder),
      sync.POST(send('POST', `/sync/${ID}`), folder),
      sync.DELETE(send('DELETE', `/sync/${ID}`), folder),
      docs.GET(get('/docs')),
      docs.POST(send('POST', '/docs', {})),
    ]
    for (const res of await Promise.all(calls)) expect(res.status).toBe(403)
    expect(importFromGoogle).not.toHaveBeenCalled()
    expect(disconnectWorkspace).not.toHaveBeenCalled()
  })

  it('reads the status with drive:read and connects only with drive:write', async () => {
    vi.mocked(workspaceStatus).mockResolvedValue({ connected: false } as any)
    expect((await status(get(''))).status).toBe(200)
    vi.mocked(consentUrl).mockResolvedValue('https://accounts.google.com/o/oauth2/v2/auth?x=1')
    expect((await connect(get('/connect?feature=drive'))).status).toBe(307)
    expect(consentUrl).toHaveBeenCalledWith(expect.anything(), 'a1', 'drive', undefined)
    expect(asked()).toEqual(['drive:read', 'drive:write'])
    expect((await connect(get('/connect?feature=nope'))).status).toBe(400)
  })

  it('finishes a sign-in only with a well-formed ticket, and disconnects', async () => {
    expect((await finish(send('POST', '/finish', { ticket: 'short' }))).status).toBe(400)
    vi.mocked(finishConnect).mockResolvedValue({ email: 'a@b.test' })
    expect((await finish(send('POST', '/finish', { ticket: 'x'.repeat(32) }))).status).toBe(200)
    expect(finishConnect).toHaveBeenCalledWith('a1', 'x'.repeat(32), undefined)
    vi.mocked(disconnectWorkspace).mockResolvedValue({ revoked: true })
    expect(await (await disconnect(send('POST', '/disconnect'))).json()).toEqual({ ok: true, revoked: true })
  })

  it('browses and previews Google files', async () => {
    vi.mocked(browse).mockResolvedValue({ items: [] } as any)
    expect((await files(get('/files?q=report'))).status).toBe(200)
    expect(browse).toHaveBeenCalledWith(expect.objectContaining({ folder: 'root', search: 'report' }))
    expect((await files(get('/files?folder=../x'))).status).toBe(400)
    vi.mocked(previewFile).mockResolvedValue({ bytes: Buffer.from('x'), mime: 'text/plain', name: 'a.txt' } as any)
    const res = await preview(get('/files/abc123/preview'), { params: Promise.resolve({ id: 'abc123' }) })
    expect(res.headers.get('Cache-Control')).toBe('private, no-store')
  })

  it('imports and saves only what was picked', async () => {
    expect((await importFiles(send('POST', '/import', { ids: [] }))).status).toBe(400)
    vi.mocked(importFromGoogle).mockResolvedValue({ files: 1, folders: 0 } as any)
    expect((await importFiles(send('POST', '/import', { ids: ['abc123'], folderId: null }))).status).toBe(200)
    expect((await save(send('POST', '/save', { fileIds: [ID] }))).status).toBe(400)
    vi.mocked(saveToGoogle).mockResolvedValue({ files: 1, folders: 0 } as any)
    expect((await save(send('POST', '/save', { fileIds: [ID], googleFolderId: 'root' }))).status).toBe(200)
  })

  it('links, syncs and unlinks a folder', async () => {
    vi.mocked(syncLink).mockResolvedValue(null as any)
    expect(await (await sync.GET(get(`/sync/${ID}`), folder)).json()).toEqual({ link: null })
    expect((await sync.PUT(send('PUT', `/sync/${ID}`, { googleFolderId: 'root' }), folder)).status).toBe(400)
    vi.mocked(linkFolder).mockResolvedValue({} as any)
    expect((await sync.PUT(send('PUT', `/sync/${ID}`, { googleFolderId: 'abc123' }), folder)).status).toBe(200)
    vi.mocked(syncNow).mockResolvedValue({ pulled: 1, pushed: 0 } as any)
    expect((await sync.POST(send('POST', `/sync/${ID}`), folder)).status).toBe(200)
    expect((await sync.DELETE(send('DELETE', `/sync/${ID}`), folder)).status).toBe(200)
    expect(unlinkFolder).toHaveBeenCalledWith(expect.anything(), ID)
  })

  it('edits, pulls and imports Google Docs text', async () => {
    expect((await docs.GET(get('/docs?key=anything'))).status).toBe(400)
    expect((await docs.POST(send('POST', '/docs', { action: 'edit', key: 'users:1:password' }))).status).toBe(400)
    vi.mocked(editInDocs).mockResolvedValue({ docId: 'd1', existed: false } as any)
    const key = `product:${ID}:description`
    expect((await docs.POST(send('POST', '/docs', { action: 'edit', key, title: 'T', text: 'Hello' }))).status).toBe(200)
    expect(editInDocs).toHaveBeenCalledWith({ key, title: 'T', text: 'Hello', fresh: false, adminId: 'a1' })
    vi.mocked(readDoc).mockResolvedValue({ docId: 'd1', text: 'x' } as any)
    expect((await docs.POST(send('POST', '/docs', { action: 'import', key, link: 'https://docs.google.com/document/d/abc/edit' }))).status).toBe(200)
  })

  it("keeps a review session on its own Google link and doc links, never the store's", async () => {
    vi.mocked(driveActor).mockResolvedValue({ adminId: 'r1', role: 'moderator', scopes: ['drive:write'], review: true } as any)
    vi.mocked(workspaceStatus).mockResolvedValue({ connected: false } as any)
    await status(get(''))
    expect(workspaceStatus).toHaveBeenCalledWith(true, true)
    vi.mocked(consentUrl).mockResolvedValue('https://accounts.google.com/o/oauth2/v2/auth?x=1')
    await connect(get('/connect?feature=docs'))
    expect(consentUrl).toHaveBeenCalledWith(expect.anything(), 'r1', 'docs', true)
    vi.mocked(finishConnect).mockResolvedValue({ email: null })
    await finish(send('POST', '/finish', { ticket: 'x'.repeat(32) }))
    expect(finishConnect).toHaveBeenCalledWith('r1', 'x'.repeat(32), true)
    vi.mocked(disconnectWorkspace).mockResolvedValue({ revoked: true })
    await disconnect(send('POST', '/disconnect'))
    expect(disconnectWorkspace).toHaveBeenCalledWith(true)
    vi.mocked(browse).mockResolvedValue({ items: [] } as any)
    await files(get('/files'))
    expect(browse).toHaveBeenCalledWith(expect.objectContaining({ review: true }))
    const key = `product:${ID}:description`
    vi.mocked(docLink).mockResolvedValue(null)
    await docs.GET(get(`/docs?key=${key}`))
    expect(docLink).toHaveBeenCalledWith(`review:${key}`)
    vi.mocked(editInDocs).mockResolvedValue({ docId: 'd1', existed: true } as any)
    await docs.POST(send('POST', '/docs', { action: 'edit', key, title: 'T', text: 'Hello' }))
    expect(editInDocs).toHaveBeenCalledWith(expect.objectContaining({ key: `review:${key}`, review: true }))
  })
})
