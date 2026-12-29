import { NextRequest, NextResponse } from 'next/server'
import { getTranslations } from 'next-intl/server'
import { zonedToday } from '@jeffi/i18n'
import { isValuesField, normalizeQuery } from '@jeffi/list-filters'
import { requireAdminScope } from '@/lib/auth/jwt'
import { getEntity } from '@/lib/filters/registry'
import { filterLimitAnswer } from '@/lib/filters/limit-answer'
import { getFilterValues } from '@/lib/filters/run'
import { readScopes } from '@/lib/filters/scopes'
import { withDefaultWindow } from '@/lib/filters/window'
import { getStoreRegion } from '@/lib/region/store-region-server'

export const dynamic = 'force-dynamic'

// Value help for any registered list: ?field=&search=&page=&context=<the list's other filters>.
export async function GET(request: NextRequest, { params }: { params: Promise<{ entity: string }> }) {
  const entity = getEntity((await params).entity)
  if (!entity) {
    const t = await getTranslations('admin.core')
    return NextResponse.json({ error: t('api.common.unknownList') }, { status: 404 })
  }
  const admin = await requireAdminScope(request, readScopes(entity))
  if (admin instanceof NextResponse) return admin

  const sp = request.nextUrl.searchParams
  const field = sp.get('field') || ''
  if (!entity.custom && !isValuesField(entity, field)) {
    const t = await getTranslations('admin.core')
    return NextResponse.json({ error: t('api.filters.invalidField') }, { status: 400 })
  }
  const page = Math.max(1, parseInt(sp.get('page') || '1', 10) || 1)
  const today = zonedToday((await getStoreRegion()).timeZone)
  try {
    const q = withDefaultWindow(entity, normalizeQuery(entity, new URLSearchParams(sp.get('context') || '')), today)
    const res = await getFilterValues(entity, field, q, { search: sp.get('search') || '', page })
    if (!res) {
      const t = await getTranslations('admin.core')
      return NextResponse.json({ error: t('api.filters.invalidField') }, { status: 400 })
    }
    return NextResponse.json({ field, page, ...res })
  } catch (err) {
    const limit = await filterLimitAnswer(err)
    if (limit) return limit
    console.error(`[filters/${entity.key}/values]`, err)
    const t = await getTranslations('admin.core')
    return NextResponse.json({ error: t('api.filters.valuesFailed') }, { status: 500 })
  }
}
