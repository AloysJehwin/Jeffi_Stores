import { META_GRAPH } from '@/lib/catalog/meta'
import { PLATFORM_TENANT_ID } from '@/lib/import/jobs'
import { controlPlanePool } from '@/lib/tenant-registry/shared'
import { getTenantSocialAccounts } from '@/lib/tenant-registry'
import { authFor } from './accounts'
import { getScopedPost } from './posts'
import { resilientFetch } from '@jeffi/resilience'

// "Delete from Instagram": DELETE /{ig-media-id} on the Instagram API with Facebook Login (needs
// instagram_basic + instagram_manage_contents). Works for feed posts, Stories, Reels and whole carousels,
// not for a carousel's children or ad posts. The post stays in Jeffi Stores as 'cancelled' for history.
// Docs: https://developers.facebook.com/docs/instagram-platform/instagram-graph-api/reference/ig-media

export const IG_DELETE_SCOPE = 'instagram_manage_contents'
export const IG_REMOVED_NOTE = 'Deleted from Instagram'
export const IG_RECONNECT_MESSAGE = 'Reconnect Facebook in Accounts to allow deleting Instagram posts'

export class InstagramDeleteError extends Error {
  constructor(message: string, public status = 400, public code?: 'reconnect') {
    super(message)
  }
}

/** Throws InstagramDeleteError; resolves once Instagram no longer has the media and the post is marked removed. */
export async function deleteInstagramPost(tenantId: string | null, id: string): Promise<void> {
  const post = await getScopedPost(tenantId, id)
  if (!post) throw new InstagramDeleteError('Post not found', 404)
  if ((post.platform !== 'ig' && post.platform !== 'ig_reel') || post.status !== 'posted' || !post.posted_id) {
    throw new InstagramDeleteError('Only posts published to Instagram can be deleted from Instagram', 409)
  }
  const auth = await authFor(tenantId, 'instagram')
  if (!auth) throw new InstagramDeleteError('Connect Instagram in Accounts first', 409)

  const rows = await getTenantSocialAccounts(tenantId ?? PLATFORM_TENANT_ID).catch(() => [])
  const granted = (rows.find(r => r.provider === 'instagram') ?? rows.find(r => r.provider === 'facebook'))?.granted_scopes
  if (granted && !granted.includes(IG_DELETE_SCOPE)) throw new InstagramDeleteError(IG_RECONNECT_MESSAGE, 403, 'reconnect')

  const res = await resilientFetch('meta-graph:social', `${META_GRAPH}/${encodeURIComponent(post.posted_id)}?${new URLSearchParams({ access_token: auth.accessToken })}`, { method: 'DELETE' })
  const json: any = await res.json().catch(() => ({}))
  const err = json?.error
  // Already gone on Instagram (code 100 / subcode 33): still mark it removed here.
  const gone = err?.code === 100 && err?.error_subcode === 33
  if (err?.code === 10 || err?.code === 200 || (err?.type === 'OAuthException' && /permission/i.test(err?.message ?? ''))) {
    throw new InstagramDeleteError(IG_RECONNECT_MESSAGE, 403, 'reconnect')
  }
  if (!gone && (!res.ok || err || json?.success === false)) {
    throw new InstagramDeleteError(`Instagram: ${err?.message ?? `HTTP ${res.status}`}`, 502)
  }

  const s = tenantId ? { sql: 'tenant_id = $2', args: [tenantId] } : { sql: 'tenant_id IS NULL', args: [] as string[] }
  await controlPlanePool().query(
    `UPDATE scheduled_social_posts SET status = 'cancelled', last_error = '${IG_REMOVED_NOTE}', permalink = NULL, next_attempt_at = NULL, updated_at = now()
     WHERE id = $1 AND ${s.sql}`,
    [id, ...s.args]
  )
}
