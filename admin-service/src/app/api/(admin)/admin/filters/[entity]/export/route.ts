import { NextRequest, NextResponse } from 'next/server'
import { getTranslations } from 'next-intl/server'
import { zonedToday } from '@jeffi/i18n'
import { EXPORT_CAP, normalizeQuery } from '@jeffi/list-filters'
import { requireAdminScope } from '@/lib/auth/jwt'
import { countText } from '@/lib/export/format'
import { cellsOf } from '@/lib/export/region'
import { getStoreRegion } from '@/lib/region/store-region-server'
import { getEntity } from '@/lib/filters/registry'
import { filterLimitAnswer } from '@/lib/filters/limit-answer'
import { cappedCount, filterContext, streamCsv } from '@/lib/filters/run'
import { readScopes } from '@/lib/filters/scopes'
import { logAdminAudit } from '@/lib/shared/admin-audit'
import { withDefaultWindow } from '@/lib/filters/window'
import { storeDisposition } from '@/lib/documents/file-name'

export const dynamic = 'force-dynamic'

// CSV of exactly the rows a list's filters match, up to the entity's cap. ?count=1 only counts
// them (the Export button's "Export N rows"); both carry X-Row-Count and X-Row-Capped. Headers, the file's
// day and the audit's count follow the store's region.
export async function GET(request: NextRequest, { params }: { params: Promise<{ entity: string }> }) {
  const entity = getEntity((await params).entity)
  if (!entity?.export) {
    const t = await getTranslations('admin.core')
    return NextResponse.json({ error: t('api.common.unknownList') }, { status: 404 })
  }
  const admin = await requireAdminScope(request, readScopes(entity, true))
  if (admin instanceof NextResponse) return admin

  const sp = request.nextUrl.searchParams
  // The same default window the list shows (e.g. the stock ledger's last 30 days).
  const region = await getStoreRegion()
  const cap = entity.export.cap ?? EXPORT_CAP
  try {
    const q = withDefaultWindow(entity, normalizeQuery(entity, sp), zonedToday(region.timeZone))
    const ctx = await filterContext(entity, q)
    const { count, capped } = await cappedCount(entity, q, cap, ctx)
    const headers = { 'X-Row-Count': String(count), 'X-Row-Capped': String(capped), 'Cache-Control': 'no-store' }
    if (sp.get('count') === '1') return NextResponse.json({ count, capped, cap }, { headers })

    const query = new URLSearchParams(q).toString()
    const stream = await streamCsv(entity, q, {
      cap,
      ctx,
      region,
      onDone: (rows, completed) =>
        logAdminAudit({
          adminId: admin.adminId,
          action: 'export',
          entityType: entity.key,
          summary: `Exported ${countText(rows, cellsOf(region))} ${entity.noun.toLowerCase()} to CSV${completed ? '' : ' (cancelled)'}`,
          i18n: { key: completed ? 'exported' : 'exportedCancelled', params: { rows: countText(rows, cellsOf(region)), format: 'CSV' } },
          metadata: { query, rows, capped, completed },
          request,
        }),
    })
    return new Response(stream, {
      headers: {
        ...headers,
        'Content-Type': 'text/csv; charset=utf-8',
        'Content-Disposition': await storeDisposition('list', { title: entity.key }, { ext: 'csv' }),
      },
    })
  } catch (err) {
    const limit = await filterLimitAnswer(err)
    if (limit) return limit
    console.error(`[filters/${entity.key}/export]`, err)
    const t = await getTranslations('admin.core')
    return NextResponse.json({ error: t('api.filters.exportFailed') }, { status: 500 })
  }
}
