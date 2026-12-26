// @vitest-environment node
//
// DB-backed (jeffi_test): a post goes out only in a wording somebody approved. An edit by somebody without the right
// to approve sends an approved post back for approval, and "Retry" of a rejected post puts it back under Approvals at
// the time it was planned for. Rows are made under a tenant of their own and deleted afterwards.
import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import crypto from 'node:crypto'
import { API_DB_ENABLED, requireTestDb } from '../db/harness'
import { endPool } from '../db/helpers'

describe.skipIf(!API_DB_ENABLED)('social post approval (real DB)', () => {
  const tenant = crypto.randomUUID()
  let cp: { query: (sql: string, args?: unknown[]) => Promise<{ rows: any[] }> }
  const post = async (fields: Record<string, unknown>) => {
    const cols = ['tenant_id', 'platform', 'caption', ...Object.keys(fields)]
    const vals = [tenant, 'fb', 'Walk post', ...Object.values(fields)]
    const r = await cp.query(`INSERT INTO scheduled_social_posts (${cols.join(', ')}) VALUES (${cols.map((_, i) => `$${i + 1}`).join(', ')}) RETURNING id`, vals)
    return r.rows[0].id as string
  }
  const row = async (id: string) => (await cp.query(`SELECT status, approval_status, scheduled_at FROM scheduled_social_posts WHERE id = $1`, [id])).rows[0]
  const JUNE = '2027-06-01T10:00:00.000Z'

  beforeAll(async () => {
    requireTestDb()
    cp = (await import('@/lib/tenant-registry')).controlPlanePool()
  })
  afterAll(async () => {
    await cp.query(`DELETE FROM scheduled_social_posts WHERE tenant_id = $1`, [tenant])
    await endPool()
  })

  it('sends an approved post back for approval when somebody without the right changes it', async () => {
    const { editPost } = await import('@/lib/social/posts')
    const a = await post({ approval_status: 'approved', scheduled_at: JUNE })
    const b = await post({ approval_status: 'approved', scheduled_at: JUNE })
    await editPost(tenant, a, { caption: 'Changed after approval' }, { mayApprove: false })
    await editPost(tenant, b, { caption: 'Changed by an approver' }, { mayApprove: true })
    expect((await row(a)).approval_status).toBe('pending')
    expect((await row(b)).approval_status).toBe('approved')
  })

  it('puts a rejected post back under Approvals at its own time, and a failed one out now', async () => {
    const { retryPost } = await import('@/lib/social/posts')
    const rejected = await post({ approval_status: 'rejected', status: 'cancelled', scheduled_at: JUNE })
    const failed = await post({ approval_status: 'none', status: 'failed', scheduled_at: JUNE })
    expect(await retryPost(tenant, rejected)).toBe(true)
    expect(await retryPost(tenant, failed)).toBe(true)
    const r = await row(rejected)
    expect([r.status, r.approval_status, new Date(r.scheduled_at).toISOString()]).toEqual(['pending', 'pending', JUNE])
    expect(new Date((await row(failed)).scheduled_at).getTime()).toBeLessThanOrEqual(Date.now())
  })
})
