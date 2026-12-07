import { NextRequest, NextResponse } from 'next/server'
import { getTranslations } from 'next-intl/server'
import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { authenticateAdmin } from '@/lib/auth/jwt'
import { hasScope } from '@/lib/auth/scopes'
import { logAdminAudit } from '@/lib/shared/admin-audit'
import { internalRequest } from '@/lib/shared/internal-http'
import type { Resolution } from '@/lib/admin/draft-merge'
import { homepageDraftIdFrom, homepageDraftOr, homepageLockFrom, noHomepageDraft, publishHomepageDraft } from '@/lib/catalog/homepage-draft'
import { invalidateHomepageLayoutCache } from '@/lib/catalog/homepage-layout'

export const dynamic = 'force-dynamic'

const bodySchema = z.object({ resolutions: z.record(z.string(), z.unknown()).optional() }).passthrough()

// POST ?draft=<id> — merge that draft into the live homepage. 409 DRAFT_CONFLICT lists fields
// another published draft also changed; resend with { resolutions } to settle them.
export async function POST(request: NextRequest) {
  const admin = await authenticateAdmin(request)
  if (!admin) {
    const t = await getTranslations('admin.core')
    return NextResponse.json({ error: t('api.common.unauthorized') }, { status: 401 })
  }
  if (!hasScope(admin.role, admin.scopes, 'settings:write')) {
    const t = await getTranslations('admin.core')
    return NextResponse.json({ error: t('api.common.forbidden') }, { status: 403 })
  }
  const draftId = homepageDraftIdFrom(request)
  if (!draftId) return noHomepageDraft()
  const body = bodySchema.safeParse(await request.json().catch(() => ({})))
  const resolutions = (body.success ? body.data.resolutions : undefined) as Record<string, Resolution> | undefined

  const translations = await import('@/lib/i18n/content/site-content').then(m => m.trackHomepageTranslations()).catch(() => null)
  let published: Awaited<ReturnType<typeof publishHomepageDraft>>
  try {
    const lock = homepageLockFrom(admin, request)
    published = await publishHomepageDraft(draftId, { ...lock, resolutions })
  } catch (err) {
    try {
      return homepageDraftOr(err)
    } catch {
      console.error('[homepage-draft publish]', err)
      const t = await getTranslations('admin.core')
      return NextResponse.json({ error: t('api.homepageDraft.publishFailed') }, { status: 500 })
    }
  }

  revalidatePath('/')
  revalidatePath('/business')
  // The loading skeletons read the layout from Redis, which the storefront and business apps share.
  await invalidateHomepageLayoutCache().catch(() => {})
  await refreshStorefront(request)
  await translations?.().catch(() => {})
  await logAdminAudit({
    adminId: admin.adminId,
    action: 'update',
    entityType: 'homepage',
    entityId: draftId,
    summary: 'Published a homepage draft',
    i18n: { key: 'homepageDraftPublished' },
    metadata: { revision: published.revision },
    request,
  }).catch(() => {})

  return NextResponse.json({ success: true, published })
}

// The home page is cached by the storefront app, not this one.
async function refreshStorefront(request: NextRequest) {
  const secret = process.env.CRON_SECRET
  if (!secret) return
  const base = process.env.STOREFRONT_URL || 'http://127.0.0.1:3000'
  await internalRequest(`${base}/api/revalidate`, {
    method: 'POST',
    host: request.headers.get('host') ?? undefined,
    headers: { Authorization: `Bearer ${secret}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ paths: ['/'] }),
    timeoutMs: 3000,
  })
    .then(r => r.ok || console.warn(`[homepage-draft publish] storefront refresh: HTTP ${r.status}`))
    .catch(e => console.warn(`[homepage-draft publish] storefront refresh: ${e?.message}`))
}
