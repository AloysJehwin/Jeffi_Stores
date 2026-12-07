import { NextRequest, NextResponse } from 'next/server'
import { authenticateAdmin } from '@/lib/auth/jwt'
import { hasScope } from '@/lib/auth/scopes'
import { actorOf, draftLockResponse, epochFrom } from '@/lib/admin/draft-locks'
import { draftConflictResponse, getDraftRow } from '@/lib/admin/draft-branches'
import { categoryDrafts, publishCategoryDraft } from '@/lib/catalog/category-draft'
import { adminApi } from '@/lib/i18n/api-text'
import { trackTranslations } from '@/lib/i18n/content/save'

export const dynamic = 'force-dynamic'
interface Params {
  params: Promise<{ id: string }>
}

// POST ?draft=<id> { resolutions? } — merge the draft into live; 409 lists overlapping edits.
export async function POST(req: NextRequest, { params }: Params) {
  const { id } = await params
  const admin = await authenticateAdmin(req)
  if (!admin) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  if (!hasScope(admin.role, admin.scopes, 'categories:write')) {
    return NextResponse.json({ error: 'Insufficient permissions' }, { status: 403 })
  }
  const body = await req.json().catch(() => ({}))
  const draftId = req.nextUrl.searchParams.get('draft') ?? body?.draftId
  if (!draftId) return NextResponse.json({ error: await adminApi('missingDraft') }, { status: 400 })
  const row = await getDraftRow(categoryDrafts, draftId)
  if (!row || row.category_id !== id) return NextResponse.json({ error: await adminApi('noDraftToPublish') }, { status: 404 })

  const translations = await trackTranslations('category', [id])
  try {
    const r = await publishCategoryDraft(draftId, { actor: actorOf(admin), resolutions: body?.resolutions, epoch: epochFrom(req) })
    await translations()
    return NextResponse.json({ success: true, categoryId: id, revision: r.revision })
  } catch (err: unknown) {
    const handled = draftLockResponse(err) ?? draftConflictResponse(err)
    if (handled) return handled
    const msg = err instanceof Error ? err.message : 'Unknown error'
    return NextResponse.json({ error: msg || 'Failed to publish' }, { status: 500 })
  }
}
