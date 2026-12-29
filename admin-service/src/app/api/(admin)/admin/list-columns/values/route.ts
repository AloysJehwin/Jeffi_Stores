import { NextRequest, NextResponse } from 'next/server'
import { getTranslations } from 'next-intl/server'
import { MAX_COLUMN_IDS } from '@jeffi/list-filters'
import { requireAdminScope } from '@/lib/auth/jwt'
import { getEntity } from '@/lib/filters/registry'
import { grantsOf, readScopes } from '@/lib/filters/scopes'
import { listColumnValues } from '@/lib/admin/list-columns'

export const dynamic = 'force-dynamic'

// The extra columns of the rows a list shows: { list, keys, ids } → { values: id → key → value }.
// Read-only; POST only because of the id list. Rows outside the list's own limits come back empty.
export async function POST(request: NextRequest) {
  const body = await request.json().catch(() => null)
  const entity = getEntity(typeof body?.list === 'string' ? body.list : '')
  if (!entity) {
    const t = await getTranslations('admin.core')
    return NextResponse.json({ error: t('api.common.unknownList') }, { status: 400 })
  }
  const admin = await requireAdminScope(request, readScopes(entity))
  if (admin instanceof NextResponse) return admin
  const keys = Array.isArray(body.keys) ? body.keys.filter((k: unknown): k is string => typeof k === 'string') : []
  const ids = Array.isArray(body.ids) ? body.ids.filter((k: unknown): k is string => typeof k === 'string') : []
  if (!keys.length || !ids.length || ids.length > MAX_COLUMN_IDS) {
    const t = await getTranslations('admin.core')
    return NextResponse.json({ error: t('api.common.invalidRequest') }, { status: 400 })
  }
  try {
    return NextResponse.json({ values: await listColumnValues(entity, keys, ids, grantsOf(admin)) })
  } catch (err) {
    console.error('[list-columns] values', err)
    const t = await getTranslations('admin.core')
    return NextResponse.json({ error: t('api.common.failed') }, { status: 500 })
  }
}
