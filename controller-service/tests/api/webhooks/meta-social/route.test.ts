import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { createHmac } from 'crypto'
import { NextRequest } from 'next/server'

const metaApp = vi.hoisted(() => ({ cfg: null as null | Record<string, string> }))
vi.mock('@/lib/catalog/meta', () => ({ findMetaConfig: async () => metaApp.cfg }))
vi.mock('@/lib/tenant-registry/shared', () => ({ controlPlanePool: vi.fn() }))
vi.mock('@/lib/import/jobs', () => ({ PLATFORM_TENANT_ID: '00000000-0000-0000-0000-000000000000' }))
vi.mock('@/lib/social/jobs', () => ({ syncSocialInbox: vi.fn() }))

import { GET, POST } from '@controller/app/api/(public)/webhooks/meta-social/route'
import { controlPlanePool } from '@/lib/tenant-registry/shared'
import { syncSocialInbox } from '@/lib/social/jobs'

const SECRET = 'app-secret'
const STORE = '11111111-1111-1111-1111-111111111111'
const FLAGSHIP = '00000000-0000-0000-0000-000000000000'
const sign = (raw: string) => `sha256=${createHmac('sha256', SECRET).update(raw).digest('hex')}`
function post(body: unknown, sig?: string) {
  const raw = typeof body === 'string' ? body : JSON.stringify(body)
  return new NextRequest('http://localhost/api/webhooks/meta-social', { method: 'POST', headers: { 'x-hub-signature-256': sig ?? sign(raw) }, body: raw })
}
const commentEntry = (id: string) => ({ id, time: 1, changes: [{ field: 'feed', value: { item: 'comment', verb: 'add' } }] })
const lookup = vi.fn()

beforeEach(() => {
  vi.resetAllMocks()
  metaApp.cfg = { appId: '1590445405336310', appSecret: SECRET, source: 'platform' }
  vi.stubEnv('META_WEBHOOK_VERIFY_TOKEN', 'verify-me')
  vi.mocked(controlPlanePool).mockReturnValue({ query: lookup } as any)
  lookup.mockResolvedValue({ rows: [{ tenant_id: STORE }] })
  vi.mocked(syncSocialInbox).mockResolvedValue({ networks: {} })
  vi.spyOn(console, 'error').mockImplementation(() => {})
})
afterEach(() => vi.unstubAllEnvs())

const verify = (q: string) => GET(new NextRequest(`http://localhost/api/webhooks/meta-social?${q}`))

describe('GET /api/webhooks/meta-social', () => {
  it('echoes the challenge for the right token', async () => {
    const res = await verify('hub.mode=subscribe&hub.verify_token=verify-me&hub.challenge=777')
    expect(res.status).toBe(200)
    expect(await res.text()).toBe('777')
  })
  it('403 for a wrong token, 404 when none is configured', async () => {
    expect((await verify('hub.mode=subscribe&hub.verify_token=nope&hub.challenge=1')).status).toBe(403)
    vi.stubEnv('META_WEBHOOK_VERIFY_TOKEN', '')
    expect((await verify('hub.mode=subscribe&hub.verify_token=&hub.challenge=1')).status).toBe(404)
  })
})

describe('POST /api/webhooks/meta-social', () => {
  it('503 without the platform app, 403 on a bad signature', async () => {
    expect((await POST(post({ object: 'page', entry: [] }, 'sha256=00'))).status).toBe(403)
    metaApp.cfg = null
    expect((await POST(post({}))).status).toBe(503)
    expect(syncSocialInbox).not.toHaveBeenCalled()
  })

  it('400 for a body that is not JSON, ignores other objects', async () => {
    expect((await POST(post('not json'))).status).toBe(400)
    expect((await POST(post({ object: 'whatsapp_business_account', entry: [commentEntry('p1')] }))).status).toBe(200)
    expect(syncSocialInbox).not.toHaveBeenCalled()
  })

  it('syncs the store that owns the Page on a comment event', async () => {
    const res = await POST(post({ object: 'page', entry: [commentEntry('page-a')] }))
    expect(res.status).toBe(200)
    expect(lookup.mock.calls[0][1]).toEqual(['page-a'])
    expect(syncSocialInbox).toHaveBeenCalledWith(STORE)
  })

  it('syncs the flagship with a null tenant', async () => {
    lookup.mockResolvedValue({ rows: [{ tenant_id: FLAGSHIP }] })
    await POST(post({ object: 'instagram', entry: [{ id: 'ig-f', changes: [{ field: 'comments', value: {} }] }] }))
    expect(syncSocialInbox).toHaveBeenCalledWith(null)
  })

  it('does not sync for message events or unknown Pages', async () => {
    await POST(post({ object: 'instagram', entry: [{ id: 'ig-m', messaging: [{ message: { text: 'hi' } }] }] }))
    expect(syncSocialInbox).not.toHaveBeenCalled()
    lookup.mockResolvedValue({ rows: [] })
    await POST(post({ object: 'page', entry: [commentEntry('nobody')] }))
    expect(syncSocialInbox).not.toHaveBeenCalled()
  })

  it('still answers 200 when a sync fails', async () => {
    lookup.mockResolvedValue({ rows: [{ tenant_id: '22222222-2222-2222-2222-222222222222' }] })
    vi.mocked(syncSocialInbox).mockRejectedValue(new Error('boom'))
    expect((await POST(post({ object: 'page', entry: [commentEntry('page-x')] }))).status).toBe(200)
  })
})
