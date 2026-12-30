import type { ScheduledSocialPost } from '@/lib/tenant-registry'
import { authFor } from '@/lib/social/accounts'
import { getScopedPost } from '@/lib/social/posts'
import { errorText } from '@/lib/channels/sync-run'
import { MetaGraph } from './client'
import { utmLink, utmTags } from './creative-spec'
import { socialOwnerOfMetaAds } from './owner'
import type { MetaPage } from './creative'

// A published Facebook or Instagram post as the ad creative. The post is always loaded here, from
// the caller's own social posts; a client never supplies the Meta post id.

export class PromoteError extends Error {
  constructor(
    message: string,
    public status = 400
  ) {
    super(message)
    this.name = 'PromoteError'
  }
}

export const postLabel = (postId: string) => `jeffi_post_${postId}`
const PLATFORMS = ['fb', 'ig', 'ig_reel']

/** The caller's published fb/ig/ig_reel post; throws a readable error when it cannot be promoted. */
export async function loadPromotablePost(socialOwner: string | null, postId: string): Promise<ScheduledSocialPost> {
  const post = await getScopedPost(socialOwner, postId)
  if (!post) throw new PromoteError('Post not found.', 404)
  if (!PLATFORMS.includes(post.platform)) throw new PromoteError('Only Facebook and Instagram posts can be promoted.')
  if (post.status !== 'posted' || !post.posted_id) throw new PromoteError('Publish the post before promoting it.')
  return post
}

async function socialGraph(socialOwner: string | null, post: ScheduledSocialPost): Promise<MetaGraph | null> {
  const auth = await authFor(socialOwner, post.platform === 'fb' ? 'facebook' : 'instagram').catch(() => null)
  return auth?.accessToken ? new MetaGraph(auth.accessToken) : null
}

/** Whether Meta lets this post be promoted; an unreadable answer does not block (the creative validation still checks). */
export async function postEligibility(socialOwner: string | null, post: ScheduledSocialPost): Promise<{ eligible: boolean; reason: string | null }> {
  const graph = await socialGraph(socialOwner, post)
  if (!graph) return { eligible: true, reason: null }
  try {
    if (post.platform === 'fb') {
      const r = await graph.get<{ is_eligible_for_promotion?: boolean }>(post.posted_id!, { fields: 'is_eligible_for_promotion' })
      return r?.is_eligible_for_promotion === false
        ? { eligible: false, reason: 'Meta does not allow this Facebook post to be promoted (for example a post with restricted audience or a shared post).' }
        : { eligible: true, reason: null }
    }
    const r = await graph.get<{ boost_eligibility_info?: { eligible_to_boost?: boolean; boost_ineligible_reason?: string } }>(post.posted_id!, {
      fields: 'boost_eligibility_info',
    })
    const info = r?.boost_eligibility_info
    return info?.eligible_to_boost === false
      ? { eligible: false, reason: `Meta does not allow this Instagram post to be promoted${info.boost_ineligible_reason ? `: ${info.boost_ineligible_reason}` : '.'}` }
      : { eligible: true, reason: null }
  } catch (e) {
    console.error('[meta-ads] post eligibility check failed', errorText(e))
    return { eligible: true, reason: null }
  }
}

/** Facebook posted_id is `{pageId}_{postId}`; a bare id is resolved through page_story_id. */
async function facebookStoryId(socialOwner: string | null, post: ScheduledSocialPost): Promise<string> {
  const id = post.posted_id!
  if (id.includes('_')) return id
  const graph = await socialGraph(socialOwner, post)
  const r = graph ? await graph.get<{ page_story_id?: string }>(id, { fields: 'page_story_id' }).catch(() => null) : null
  if (!r?.page_story_id) throw new PromoteError('Could not find this post on Facebook; it may have been deleted.')
  return String(r.page_story_id)
}

/** POST act_<id>/adcreatives params that point the ad at the existing post. */
export async function postCreativeParams(
  owner: string,
  post: ScheduledSocialPost,
  page: MetaPage,
  o: { cta?: string; link?: string; adsetId: string }
): Promise<Record<string, unknown>> {
  const url_tags = utmTags(o.adsetId)
  if (post.platform === 'fb') return { object_story_id: await facebookStoryId(socialOwnerOfMetaAds(owner), post), url_tags }
  if (!page.igUserId) throw new PromoteError('Connect an Instagram account under Social to promote Instagram posts.')
  return {
    object_id: page.pageId,
    instagram_user_id: page.igUserId,
    source_instagram_media_id: post.posted_id,
    url_tags,
    ...(o.cta && o.link ? { call_to_action: { type: o.cta, value: { link: utmLink(o.link, o.adsetId) } } } : {}),
  }
}
