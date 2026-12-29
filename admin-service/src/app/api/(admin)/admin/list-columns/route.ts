import { NextRequest, NextResponse } from 'next/server'
import { getTranslations } from 'next-intl/server'
import { requireAdminScope } from '@/lib/auth/jwt'
import { getEntity } from '@/lib/filters/registry'
import { grantsOf, readScopes } from '@/lib/filters/scopes'
import { getListColumns, listColumnMeta, saveListColumns } from '@/lib/admin/list-columns'

export const dynamic = 'force-dynamic'

// A member's own columns on a registered list (?list=<entity key>). Self-service like saved
// views: the list's read scope, and only the caller's own row.
async function unknownList() {
  const t = await getTranslations('admin.core')
  return NextResponse.json({ error: t('api.common.unknownList') }, { status: 400 })
}

export async function GET(request: NextRequest) {
  const entity = getEntity(request.nextUrl.searchParams.get('list') || '')
  if (!entity) return unknownList()
  const admin = await requireAdminScope(request, readScopes(entity))
  if (admin instanceof NextResponse) return admin
  try {
    const all = await getListColumns(admin.adminId)
    return NextResponse.json({ columns: all[entity.key] ?? null, extra: listColumnMeta(entity, grantsOf(admin)) })
  } catch (err) {
    console.error('[list-columns] load', err)
    const t = await getTranslations('admin.core')
    return NextResponse.json({ error: t('api.common.failed') }, { status: 500 })
  }
}

/** { list, columns }: the columns in order (`-key` hidden, `+key` an extra one); null brings the standard back. */
export async function PUT(request: NextRequest) {
  const body = await request.json().catch(() => null)
  const entity = getEntity(typeof body?.list === 'string' ? body.list : '')
  if (!entity) return unknownList()
  const admin = await requireAdminScope(request, readScopes(entity))
  if (admin instanceof NextResponse) return admin
  if (body.columns !== null && !Array.isArray(body.columns)) {
    const t = await getTranslations('admin.core')
    return NextResponse.json({ error: t('api.common.invalidRequest') }, { status: 400 })
  }
  try {
    const columns = await saveListColumns(admin.adminId, entity.key, body.columns, entity, grantsOf(admin))
    return NextResponse.json({ columns })
  } catch (err) {
    console.error('[list-columns] save', err)
    const t = await getTranslations('admin.core')
    return NextResponse.json({ error: t('api.common.failed') }, { status: 500 })
  }
}
