import { NextRequest, NextResponse } from 'next/server'
import { getTranslations } from 'next-intl/server'
import { requireAdminScope } from '@/lib/auth/jwt'
import { hasScope } from '@/lib/auth/scopes'
import { getEntity } from '@/lib/filters/registry'
import { filterLimitAnswer } from '@/lib/filters/limit-answer'
import { mayRead } from '@/lib/filters/scopes'
import {
  MAX_QUERY_LENGTH,
  deleteSavedView,
  getOwnView,
  updateSavedView,
  viewQuery,
  writeScopeOf,
} from '@/lib/admin/saved-views'

export const dynamic = 'force-dynamic'

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const notFound = async () => {
  const t = await getTranslations('admin.core')
  return NextResponse.json({ error: t('api.savedViews.notFound') }, { status: 404 })
}

/** The admin's own view and its list, or the response to return: other admins' views are 404. */
async function ownView(request: NextRequest, id: string) {
  const admin = await requireAdminScope(request, null)
  if (admin instanceof NextResponse) return admin
  if (!UUID_RE.test(id)) return notFound()
  const view = await getOwnView(admin.adminId, id)
  const entity = view && getEntity(view.pageKey)
  if (!view || !entity) return notFound()
  if (!mayRead(admin, entity)) {
    const t = await getTranslations('admin.core')
    return NextResponse.json({ error: t('api.common.forbidden') }, { status: 403 })
  }
  return { admin, view, entity }
}

// Rename, update to the current filters, share / unshare (sharing needs the list's write scope).
export async function PATCH(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const own = await ownView(request, (await params).id)
    if (own instanceof NextResponse) return own
    const { admin, view, entity } = own
    const body = await request.json().catch(() => ({}))

    const patch: { name?: string; query?: string; isShared?: boolean } = {}
    if (typeof body.name === 'string') {
      patch.name = body.name.trim()
      if (!patch.name || patch.name.length > 80) {
        const t = await getTranslations('admin.core')
        return NextResponse.json({ error: t('api.savedViews.nameLength') }, { status: 400 })
      }
    }
    if (typeof body.query === 'string') {
      patch.query = viewQuery(entity, body.query)
      if (patch.query.length > MAX_QUERY_LENGTH) {
        const t = await getTranslations('admin.core')
        return NextResponse.json({ error: t('api.savedViews.tooManyFilters') }, { status: 400 })
      }
    }
    if (typeof body.isShared === 'boolean') patch.isShared = body.isShared
    // Editing a shared view changes what other admins see, so it needs the write scope too.
    if ((patch.isShared ?? view.isShared) && !hasScope(admin.role, admin.scopes, writeScopeOf(entity))) {
      const t = await getTranslations('admin.core')
      return NextResponse.json({ error: t('api.savedViews.noSharePermission') }, { status: 403 })
    }

    const updated = await updateSavedView(admin.adminId, view.id, patch)
    if (updated === 'duplicate') {
      const t = await getTranslations('admin.core')
      return NextResponse.json({ error: t('api.savedViews.duplicateName') }, { status: 409 })
    }
    return updated ? NextResponse.json({ view: updated }) : notFound()
  } catch (err) {
    const limit = await filterLimitAnswer(err)
    if (limit) return limit
    console.error('[saved-views] update', err)
    const t = await getTranslations('admin.core')
    return NextResponse.json({ error: t('api.savedViews.updateFailed') }, { status: 500 })
  }
}

export async function DELETE(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const own = await ownView(request, (await params).id)
    if (own instanceof NextResponse) return own
    return (await deleteSavedView(own.admin.adminId, own.view.id)) ? NextResponse.json({ ok: true }) : notFound()
  } catch (err) {
    console.error('[saved-views] delete', err)
    const t = await getTranslations('admin.core')
    return NextResponse.json({ error: t('api.savedViews.deleteFailed') }, { status: 500 })
  }
}
