import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

const query = vi.fn()
vi.mock('@/lib/tenant-registry/shared', () => ({ controlPlanePool: () => ({ query }) }))
vi.mock('@/lib/social/accounts', () => ({ authFor: vi.fn() }))
vi.mock('@/lib/social/posts', () => ({ getScopedPost: vi.fn() }))
vi.mock('@/lib/tenant-registry', () => ({ getTenantSocialAccounts: vi.fn() }))

import { authFor } from '@/lib/social/accounts'
import { getScopedPost } from '@/lib/social/posts'
import { getTenantSocialAccounts } from '@/lib/tenant-registry'
import { deleteInstagramPost, InstagramDeleteError } from '@/lib/social/instagram-delete'

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status })
const post = (o: any = {}) => ({ id: 'p1', platform: 'ig', status: 'posted', posted_id: 'm1', ...o }) as any
let fetchMock: ReturnType<typeof vi.fn>

beforeEach(() => {
  vi.resetAllMocks()
  fetchMock = vi.fn(async () => json({ success: true }))
  vi.stubGlobal('fetch', fetchMock)
  vi.mocked(getScopedPost).mockResolvedValue(post())
  vi.mocked(authFor).mockResolvedValue({ accessToken: 'tok', targetId: 'ig1' } as any)
  vi.mocked(getTenantSocialAccounts).mockResolvedValue([{ provider: 'facebook', granted_scopes: ['instagram_manage_contents'] }] as any)
  query.mockResolvedValue({ rowCount: 1 })
})
afterEach(() => vi.unstubAllGlobals())

const fails = async (status: number, code?: string) => {
  const e: any = await deleteInstagramPost('t1', 'p1').catch(x => x)
  expect(e).toBeInstanceOf(InstagramDeleteError)
  expect(e.status).toBe(status)
  expect(e.code).toBe(code)
}

describe('deleteInstagramPost', () => {
  it('deletes the media and marks the post removed', async () => {
    await deleteInstagramPost('t1', 'p1')
    const [url, init] = fetchMock.mock.calls[0]
    expect(url).toMatch(/graph\.facebook\.com\/.+\/m1\?access_token=tok/)
    expect(init.method).toBe('DELETE')
    expect(query.mock.calls[0][0]).toContain("status = 'cancelled'")
    expect(query.mock.calls[0][1]).toEqual(['p1', 't1'])
  })

  it('scopes the flagship by a null tenant', async () => {
    await deleteInstagramPost(null, 'p1')
    expect(query.mock.calls[0][0]).toContain('tenant_id IS NULL')
    expect(query.mock.calls[0][1]).toEqual(['p1'])
  })

  it('404s a missing post and 409s one that is not a posted Instagram post', async () => {
    vi.mocked(getScopedPost).mockResolvedValueOnce(null)
    await fails(404)
    vi.mocked(getScopedPost).mockResolvedValueOnce(post({ platform: 'fb' }))
    await fails(409)
    vi.mocked(getScopedPost).mockResolvedValueOnce(post({ status: 'pending' }))
    await fails(409)
    vi.mocked(getScopedPost).mockResolvedValueOnce(post({ posted_id: null }))
    await fails(409)
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('asks to connect when there is no Instagram connection', async () => {
    vi.mocked(authFor).mockResolvedValue(null)
    await fails(409)
  })

  it('asks to reconnect when the permission was not granted', async () => {
    vi.mocked(getTenantSocialAccounts).mockResolvedValue([{ provider: 'facebook', granted_scopes: ['instagram_basic'] }] as any)
    await fails(403, 'reconnect')
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('still tries when the granted scopes were never recorded', async () => {
    vi.mocked(getTenantSocialAccounts).mockResolvedValue([{ provider: 'facebook', granted_scopes: null }] as any)
    await deleteInstagramPost('t1', 'p1')
    expect(fetchMock).toHaveBeenCalled()
  })

  it('maps a Meta permission error to reconnect and other errors to 502', async () => {
    fetchMock.mockResolvedValueOnce(json({ error: { code: 10, message: 'x' } }, 400))
    await fails(403,'reconnect')
    fetchMock.mockResolvedValueOnce(json({ error: { code: 1, message: 'Media Type Not Supported' } }, 400))
    await fails(502)
    expect(query).not.toHaveBeenCalled()
  })

  it('treats media already gone on Instagram as removed', async () => {
    fetchMock.mockResolvedValueOnce(json({ error: { code: 100, error_subcode: 33, message: 'gone' } }, 400))
    await deleteInstagramPost('t1', 'p1')
    expect(query).toHaveBeenCalled()
  })
})
