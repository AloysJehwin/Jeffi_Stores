import { NextRequest, NextResponse } from 'next/server'
import { getTranslations } from 'next-intl/server'
import { NUMBER_SETTINGS_KEY, SaveNumberFormat, activeFormat, checkFormat, readNumberSettings, withKindFormat } from '@jeffi/api-contracts'
import { authenticateAdmin } from '@/lib/auth/jwt'
import { hasScope } from '@/lib/auth/scopes'
import { query, queryMany } from '@/lib/shared/db'
import { logAdminAudit } from '@/lib/shared/admin-audit'
import { getStoreRegion } from '@/lib/region/store-region-server'
import { numberDb } from '@/lib/numbering/entry-number'

// Site Controls › Numbers: how each kind of new entry is numbered. Only new entries follow a change.

async function refuse(status: 401 | 403) {
  const t = await getTranslations('admin.core')
  return NextResponse.json({ error: t(status === 401 ? 'api.common.unauthorized' : 'api.common.forbidden') }, { status })
}

export async function GET(request: NextRequest) {
  const admin = await authenticateAdmin(request)
  if (!admin) return refuse(401)
  if (!hasScope(admin.role, admin.scopes, 'settings:read')) return refuse(403)
  const [settings, region, rows] = await Promise.all([
    readNumberSettings(numberDb),
    getStoreRegion(),
    queryMany<{ key: string; value: string }>(`SELECT key, value FROM site_settings WHERE key = 'invoice_prefix' OR key LIKE 'number_widened_%'`),
  ])
  const widened: Record<string, string> = {}
  for (const r of rows) if (r.key.startsWith('number_widened_')) widened[r.key.slice('number_widened_'.length)] = r.value
  return NextResponse.json({
    settings,
    invoicePrefix: rows.find(r => r.key === 'invoice_prefix')?.value || 'JS',
    isIndia: region.isIndia,
    zone: { timeZone: region.timeZone, fyStartMonth: region.fyStartMonth },
    widened,
  })
}

export async function PUT(request: NextRequest) {
  const admin = await authenticateAdmin(request)
  if (!admin) return refuse(401)
  if (!hasScope(admin.role, admin.scopes, 'settings:write')) return refuse(403)
  const parsed = SaveNumberFormat.safeParse(await request.json().catch(() => null))
  if (!parsed.success) return NextResponse.json({ error: 'invalid', problems: [] }, { status: 400 })
  const { kind, format } = parsed.data
  const region = await getStoreRegion()
  if (format) {
    const problems = checkFormat(kind, format, { isIndia: region.isIndia, zone: region })
    if (problems.length) return NextResponse.json({ error: 'format', problems }, { status: 400 })
  }

  const prev = await readNumberSettings(numberDb)
  const before = activeFormat(prev, kind)
  const next = withKindFormat(prev, kind, format, new Date())
  await query(
    `INSERT INTO site_settings (key, value, updated_at) VALUES ($1, $2, now())
     ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now()`,
    [NUMBER_SETTINGS_KEY, JSON.stringify(next)]
  )
  // A fresh format starts without the note that endings were lengthened.
  await query(`DELETE FROM site_settings WHERE key = $1`, [`number_widened_${kind}`])
  // Invoices: the first fixed text stays the invoice prefix, so every older reader of it agrees.
  const lead = kind === 'invoice' && format?.blocks[0]?.type === 'text' ? format.blocks[0].value : null
  if (lead) {
    await query(
      `INSERT INTO site_settings (key, value, updated_at) VALUES ('invoice_prefix', $1, now())
       ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now()`,
      [lead]
    )
  }

  await logAdminAudit({
    adminId: admin.adminId,
    action: 'update',
    entityType: 'settings',
    entityId: NUMBER_SETTINGS_KEY,
    summary: format ? `Changed how new ${kind.replace('_', ' ')} numbers are made` : `New ${kind.replace('_', ' ')} numbers are made as before`,
    diff: { [`${NUMBER_SETTINGS_KEY}.${kind}`]: { from: before, to: format } },
    request,
  })
  return NextResponse.json({ ok: true, settings: next })
}
