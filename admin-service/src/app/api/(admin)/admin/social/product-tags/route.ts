import { NextRequest, NextResponse } from 'next/server'
import { getTranslations } from 'next-intl/server'
import { z } from 'zod'
import { requireAdminScope } from '@/lib/auth/jwt'
import { readJson } from '@/lib/channels/route'
import { authFor } from '@/lib/social/accounts'
import { getScopedPost } from '@/lib/social/posts'
import { deleteMediaTags, getMediaTags, searchCatalogProducts, setMediaTags, tagStatus } from '@/lib/social/product-tags'
import { notForEcom, socialOwner } from '@/lib/social/owner'

export const dynamic = 'force-dynamic'

// Instagram product tags. GET: eligibility + catalogs (default), a catalog search (catalogId, q), or the
// tags on a published post (postId or mediaId). POST adds/moves tags on published media, DELETE removes them.

const target = z.object({ postId: z.string().uuid().optional(), mediaId: z.string().regex(/^\d{5,30}$/).optional() }).refine(v => v.postId || v.mediaId, 'postId or mediaId is required')
const Tags = target.and(z.object({ tags: z.array(z.object({ productId: z.string().min(1).max(64), x: z.number().min(0).max(1).optional(), y: z.number().min(0).max(1).optional() })).min(1).max(30) }))
const Remove = target.and(z.object({ productIds: z.array(z.string().min(1).max(64)).min(1).max(30) }))

type Resolved = { error: NextResponse } | { auth: NonNullable<Awaited<ReturnType<typeof authFor>>>; mediaId: string }

async function resolve(tenantId: string | null, t: { postId?: string; mediaId?: string }): Promise<Resolved> {
  const auth = await authFor(tenantId, 'instagram')
  if (!auth) {
    const tk = await getTranslations('admin.core')
    return { error: NextResponse.json({ error: tk('api.social.instagramNotConnected') }, { status: 409 }) }
  }
  let mediaId = t.mediaId
  if (!mediaId) {
    const post = await getScopedPost(tenantId, t.postId!)
    if (!post || post.platform === 'fb' || !post.posted_id) {
      const tk = await getTranslations('admin.core')
      return { error: NextResponse.json({ error: tk('api.social.postNotOnInstagram') }, { status: 404 }) }
    }
    mediaId = post.posted_id
  }
  return { auth, mediaId }
}

const fail = async (e: any) => {
  const t = await getTranslations('admin.core')
  return NextResponse.json({ error: String(e?.message ?? t('api.social.instagramFailed')).slice(0, 300) }, { status: 502 })
}

export async function GET(request: NextRequest) {
  const admin = await requireAdminScope(request, 'social:read')
  if (admin instanceof NextResponse) return admin
  if (admin.controller) return notForEcom()
  const tenantId = await socialOwner(admin)
  const sp = request.nextUrl.searchParams
  try {
    const catalogId = sp.get('catalogId')
    if (catalogId) {
      const auth = await authFor(tenantId, 'instagram')
      if (!auth) {
        const t = await getTranslations('admin.core')
        return NextResponse.json({ error: t('api.social.instagramNotConnected') }, { status: 409 })
      }
      return NextResponse.json(await searchCatalogProducts(auth, catalogId, (sp.get('q') ?? '').trim().slice(0, 100), sp.get('after') ?? undefined))
    }
    const postId = sp.get('postId')
    const mediaId = sp.get('mediaId')
    if (postId || mediaId) {
      const r = await resolve(tenantId, { postId: postId ?? undefined, mediaId: mediaId ?? undefined })
      if ('error' in r) return r.error
      return NextResponse.json({ tags: await getMediaTags(r.auth, r.mediaId) })
    }
    return NextResponse.json(await tagStatus(tenantId))
  } catch (e) {
    return fail(e)
  }
}

export async function POST(request: NextRequest) {
  const admin = await requireAdminScope(request, 'social:write')
  if (admin instanceof NextResponse) return admin
  if (admin.controller) return notForEcom()
  const parsed = Tags.safeParse(await readJson(request))
  if (!parsed.success) {
    const t = await getTranslations('admin.core')
    return NextResponse.json({ error: parsed.error.issues[0]?.message ?? t('api.social.invalidTags') }, { status: 400 })
  }
  const r = await resolve(await socialOwner(admin), parsed.data)
  if ('error' in r) return r.error
  try {
    return NextResponse.json({ ok: await setMediaTags(r.auth, r.mediaId, parsed.data.tags) })
  } catch (e) {
    return fail(e)
  }
}

export async function DELETE(request: NextRequest) {
  const admin = await requireAdminScope(request, 'social:write')
  if (admin instanceof NextResponse) return admin
  if (admin.controller) return notForEcom()
  const parsed = Remove.safeParse(await readJson(request))
  if (!parsed.success) {
    const t = await getTranslations('admin.core')
    return NextResponse.json({ error: parsed.error.issues[0]?.message ?? t('api.common.invalidRequest') }, { status: 400 })
  }
  const r = await resolve(await socialOwner(admin), parsed.data)
  if ('error' in r) return r.error
  try {
    return NextResponse.json({ ok: await deleteMediaTags(r.auth, r.mediaId, parsed.data.productIds) })
  } catch (e) {
    return fail(e)
  }
}
