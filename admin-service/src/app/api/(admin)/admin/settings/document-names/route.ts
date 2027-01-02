import { NextRequest, NextResponse } from 'next/server'
import { getTranslations } from 'next-intl/server'
import { DOCUMENT_NAMES_KEY, SaveDocumentNames, readDocumentNames } from '@jeffi/api-contracts'
import { authenticateAdmin } from '@/lib/auth/jwt'
import { hasScope } from '@/lib/auth/scopes'
import { query, queryOne } from '@/lib/shared/db'
import { logAdminAudit } from '@/lib/shared/admin-audit'
import { getStoreRegion } from '@/lib/region/store-region-server'
import { numberDb } from '@/lib/numbering/entry-number'

// Site Controls › Numbers: how the files of downloaded documents are named.

async function refuse(status: 401 | 403) {
  const t = await getTranslations('admin.core')
  return NextResponse.json({ error: t(status === 401 ? 'api.common.unauthorized' : 'api.common.forbidden') }, { status })
}

export async function GET(request: NextRequest) {
  const admin = await authenticateAdmin(request)
  if (!admin) return refuse(401)
  if (!hasScope(admin.role, admin.scopes, 'settings:read')) return refuse(403)
  const [names, region, store] = await Promise.all([
    readDocumentNames(numberDb),
    getStoreRegion(),
    queryOne<{ value: string }>(`SELECT value FROM site_settings WHERE key = $1`, ['business_name']),
  ])
  return NextResponse.json({ names, timeZone: region.timeZone, store: store?.value ?? '' })
}

export async function PUT(request: NextRequest) {
  const admin = await authenticateAdmin(request)
  if (!admin) return refuse(401)
  if (!hasScope(admin.role, admin.scopes, 'settings:write')) return refuse(403)
  const parsed = SaveDocumentNames.safeParse(await request.json().catch(() => null))
  if (!parsed.success) {
    const t = await getTranslations('admin.core')
    return NextResponse.json({ error: t('siteControls.fileNames.problem') }, { status: 400 })
  }
  const before = await readDocumentNames(numberDb)
  await query(
    `INSERT INTO site_settings (key, value, updated_at) VALUES ($1, $2, now())
     ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now()`,
    [DOCUMENT_NAMES_KEY, JSON.stringify(parsed.data)]
  )
  await logAdminAudit({
    adminId: admin.adminId,
    action: 'update',
    entityType: 'settings',
    entityId: DOCUMENT_NAMES_KEY,
    summary: 'Changed how downloaded documents are named',
    diff: { [DOCUMENT_NAMES_KEY]: { from: before, to: parsed.data } },
    request,
  })
  return NextResponse.json({ ok: true, names: parsed.data })
}
