import { NextRequest, NextResponse } from 'next/server'
import { getTranslations } from 'next-intl/server'
import { requireAdminScope } from '@/lib/auth/jwt'
import { hasScope } from '@/lib/auth/scopes'
import { getEntity } from '@/lib/filters/registry'
import { filterLimitAnswer } from '@/lib/filters/limit-answer'
import { readScopes } from '@/lib/filters/scopes'
import {
  MAX_QUERY_LENGTH,
  MAX_VIEWS_PER_PAGE,
  createSavedView,
  listSavedViews,
  viewQuery,
  writeScopeOf,
} from '@/lib/admin/saved-views'

export const dynamic = 'force-dynamic'

// Saved views of a registered list (?page=<entity key>): the list's read scope sees them,
// sharing one needs its write scope.
export async function GET(request: NextRequest) {
  const entity = getEntity(request.nextUrl.searchParams.get('page') || '')
  if (!entity) {
    const t = await getTranslations('admin.core')
    return NextResponse.json({ error: t('api.common.unknownList') }, { status: 400 })
  }
  const admin = await requireAdminScope(request, readScopes(entity))
  if (admin instanceof NextResponse) return admin
  try {
    const views = await listSavedViews(admin.adminId, entity.key)
    return NextResponse.json({ views, canShare: hasScope(admin.role, admin.scopes, writeScopeOf(entity)) })
  } catch (err) {
    console.error('[saved-views] list', err)
    const t = await getTranslations('admin.core')
    return NextResponse.json({ error: t('api.savedViews.loadFailed') }, { status: 500 })
  }
}

export async function POST(request: NextRequest) {
  const body = await request.json().catch(() => null)
  const entity = getEntity(typeof body?.page === 'string' ? body.page : '')
  if (!entity) {
    const t = await getTranslations('admin.core')
    return NextResponse.json({ error: t('api.common.unknownList') }, { status: 400 })
  }
  const admin = await requireAdminScope(request, readScopes(entity))
  if (admin instanceof NextResponse) return admin

  const name = typeof body.name === 'string' ? body.name.trim() : ''
  if (!name || name.length > 80) {
    const t = await getTranslations('admin.core')
    return NextResponse.json({ error: t('api.savedViews.nameLength') }, { status: 400 })
  }
  let query: string
  try {
    query = viewQuery(entity, typeof body.query === 'string' ? body.query : '')
  } catch (err) {
    const limit = await filterLimitAnswer(err)
    if (limit) return limit
    throw err
  }
  if (query.length > MAX_QUERY_LENGTH) {
    const t = await getTranslations('admin.core')
    return NextResponse.json({ error: t('api.savedViews.tooManyFilters') }, { status: 400 })
  }
  const isShared = body.isShared === true
  if (isShared && !hasScope(admin.role, admin.scopes, writeScopeOf(entity))) {
    const t = await getTranslations('admin.core')
    return NextResponse.json({ error: t('api.savedViews.noSharePermission') }, { status: 403 })
  }

  try {
    const view = await createSavedView(admin.adminId, entity.key, { name, query, isShared })
    if (view === 'limit') {
      const t = await getTranslations('admin.core')
      return NextResponse.json({ error: t('api.savedViews.limit', { count: MAX_VIEWS_PER_PAGE }) }, { status: 409 })
    }
    if (view === 'duplicate') {
      const t = await getTranslations('admin.core')
      return NextResponse.json({ error: t('api.savedViews.duplicateName') }, { status: 409 })
    }
    return NextResponse.json({ view }, { status: 201 })
  } catch (err) {
    console.error('[saved-views] create', err)
    const t = await getTranslations('admin.core')
    return NextResponse.json({ error: t('api.savedViews.saveFailed') }, { status: 500 })
  }
}
