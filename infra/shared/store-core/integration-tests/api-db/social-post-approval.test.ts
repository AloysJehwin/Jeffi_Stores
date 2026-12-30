// @vitest-environment node
//
// DB-backed (jeffi_test): a social post that somebody without approval rights changes waits for approval again, a
// rejected one that is put back does too, and a post that is put back keeps a time that lies ahead.
import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import { API_DB_ENABLED, requireTestDb } from '../db/harness'
import { endPool } from '../db/helpers'

describe.skipIf(!API_DB_ENABLED)('social posts and approval (real DB)', () => {
  let posts: typeof import('@/lib/social/posts')
  let cp: import('pg').Pool
  const store = crypto.randomUUID()
  const AHEAD = '2031-03-01T10:00:37.250Z'
  const PAST = '2026-03-01T10:00:00.000Z'

  const make = async (o: Record<string, unknown> = {}) => {
    const row = { tenant_id: store, platform: 'fb', caption: 'Spring sale\n', image_url: 'https://cdn.test/a.jpg', scheduled_at: AHEAD, status: 'pending', approval_status: 'approved', ...o }
    const cols = Object.keys(row)
    const r = await cp.query(`INSERT INTO scheduled_social_posts (${cols.join(', ')}) VALUES (${cols.map((_, i) => `$${i + 1}`).join(', ')}) RETURNING id`, Object.values(row))
    return r.rows[0].id as string
  }
  // What the edit form sends when nothing was touched.
  const form = { caption: 'Spring sale', hashtags: null, title: null, linkUrl: null, imageUrl: 'https://cdn.test/a.jpg', videoUrl: null, scheduledAt: '2031-03-01T10:00:00.000Z' }
  const edited = async (id: string, patch: Parameters<typeof posts.editPost>[2], mayApprove = false) => (await posts.editPost(store, id, patch, { mayApprove }))?.approval_status

  beforeAll(async () => {
    process.env.CONTROL_PLANE_DATABASE_URL = requireTestDb()
    cp = (await import('@/lib/tenant-registry')).controlPlanePool()
    posts = await import('@/lib/social/posts')
  })

  afterAll(async () => {
    await cp.query(`DELETE FROM scheduled_social_posts WHERE tenant_id = $1`, [store])
    await endPool()
  })

  it('asks again when somebody without approval rights changes text, picture or time', async () => {
    const changes = [{ caption: 'Everything must go' }, { hashtags: '#sale' }, { linkUrl: 'https://shop.test' }, { imageUrl: 'https://cdn.test/b.jpg' }, { videoUrl: 'https://cdn.test/a.mp4' }, { scheduledAt: '2031-03-01T10:01:00.000Z' }]
    for (const change of changes) {
      const id = await make()
      expect(await edited(id, { ...form, ...change }), JSON.stringify(change)).toBe('pending')
      expect(await posts.claimPostNow(store, id), 'no "Post now" before somebody approves').toBeNull()
      expect(await posts.decideApproval(store, id, true, 'owner')).toBe(1)
      expect((await posts.getScopedPost(store, id))?.approval_status).toBe('approved')
    }
  })

  it('asks for a post that needed no approval as long as nobody else changed it', async () => {
    expect(await edited(await make({ approval_status: 'none' }), { ...form, caption: 'Everything must go' })).toBe('pending')
  })

  it('leaves the approval alone when nothing was changed, or by somebody who may approve', async () => {
    expect(await edited(await make(), form)).toBe('approved')
    expect(await edited(await make({ image_urls: ['a', 'b'], product_tags: '[{"productId":"p1"}]' }), { imageUrls: ['a', 'b'], productTags: [{ productId: 'p1' }] } as never)).toBe('approved')
    expect(await edited(await make({ status: 'draft' }), { status: 'pending' })).toBe('approved')
    expect(await edited(await make(), { ...form, caption: 'Everything must go' }, true)).toBe('approved')
  })

  it('puts a rejected post back under approvals', async () => {
    const id = await make({ approval_status: 'pending' })
    await posts.decideApproval(store, id, false, 'owner')
    expect(await posts.getScopedPost(store, id)).toMatchObject({ status: 'cancelled', approval_status: 'rejected' })
    expect(await posts.retryPost(store, id)).toMatchObject({ status: 'pending', approval_status: 'pending' })
  })

  it('puts a post back at its own time', async () => {
    const at = async (scheduled_at: string, status: string) => {
      const post = await posts.retryPost(store, await make({ scheduled_at, status, attempts: 3, last_error: 'x' }))
      expect(post).toMatchObject({ status: 'pending', approval_status: 'approved', attempts: 0, last_error: null })
      return new Date(post!.scheduled_at).toISOString()
    }
    expect(await at(AHEAD, 'cancelled')).toBe(AHEAD)
    expect(await at(PAST, 'failed')).toBe(PAST)
    expect(await posts.retryPost(store, await make({ status: 'posted' }))).toBeNull()
  })
})
