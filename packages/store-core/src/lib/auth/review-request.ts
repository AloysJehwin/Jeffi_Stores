import { adminReviewConfig } from './admin-review'
import { adminCookieName } from './admin-cookie'

// Is the current request a review sign-in (admin-review.ts)? Lets the shared Google and social helpers pick the
// reviewer's own connection slot without every call site passing a flag. Outside a request (crons, workers)
// and off the flagship it is false, so those always read the store's slot.

const memo = new WeakMap<object, Promise<boolean>>()

export async function isReviewRequest(): Promise<boolean> {
  if (!adminReviewConfig()) return false
  try {
    const { headers, cookies } = await import('next/headers')
    const h = await headers()
    let known = memo.get(h)
    if (!known) {
      known = (async () => {
        const bearer = /^bearer\s+(.+)$/i.exec(h.get('authorization') || '')?.[1]
        const token = bearer || (await cookies()).get(await adminCookieName())?.value
        if (!token) return false
        // Not verifyToken: a lazy import of jwt.ts from here makes Turbopack dev (Next 15.5) compile jwt.ts wrongly, and
        // admin routes then fail with "resolveSession is not a function". Only admin sessions carry `review`.
        const { resolveSession } = await import('./auth-sessions')
        return !!(await resolveSession(token, null, { touch: false }))?.review
      })().catch(() => false)
      memo.set(h, known)
    }
    return await known
  } catch {
    return false
  }
}

const REVIEW_SUFFIX = '_review'

/** The review twin of a credential provider ('google_ads' -> 'google_ads_review'), like google_workspace_review. */
export const reviewProvider = (provider: string, review: boolean) => (review ? `${provider}${REVIEW_SUFFIX}` : provider)

/** The provider row this request reads and writes: the reviewer's own in a review session, else the store's. */
export async function slotProvider(provider: string, review?: boolean): Promise<string> {
  return reviewProvider(provider, review ?? (await isReviewRequest()))
}

/** A review session's tenant key for tenant_social_accounts (non-Meta networks): no store or cron ever uses it. */
export const REVIEW_SOCIAL_TENANT_ID = '00000000-0000-0000-0000-0000000000a1'

/** A scheduled post made by the review sign-in (created_by is the admin's email), for the cron that publishes it later. */
export const isReviewPost = (post: { created_by?: string | null }) => {
  const config = adminReviewConfig()
  return !!config && (post.created_by || '').trim().toLowerCase() === config.email
}
