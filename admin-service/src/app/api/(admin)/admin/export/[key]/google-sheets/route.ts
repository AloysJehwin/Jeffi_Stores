import { NextRequest, NextResponse } from 'next/server'
import { getTranslations } from 'next-intl/server'
import { requireAdminScope } from '@/lib/auth/jwt'
import { driveActor } from '@/lib/drive/http'
import { countText } from '@/lib/export/format'
import { ExportError, buildDocument, runContext } from '@/lib/export/pipeline'
import { cellsOf } from '@/lib/export/region'
import { getExport } from '@/lib/export/registry'
import type { ExportRequestBody } from '@/lib/export/types'
import { readScopes } from '@/lib/filters/scopes'
import { workspaceFailure } from '@/lib/google-workspace/http'
import { exportToSheet, sheetLink } from '@/lib/google-workspace/sheets'
import { logAdminAudit } from '@/lib/shared/admin-audit'

export const dynamic = 'force-dynamic'
export const maxDuration = 300

// "Export to Google Sheets" for any list export. GET the linked sheet; POST writes a new sheet or
// refreshes the linked one. Needs the export's own read scope and drive:write.

type Params = { params: Promise<{ key: string }> }

async function load(request: NextRequest, { params }: Params) {
  const def = getExport((await params).key)
  if (!def) {
    const t = await getTranslations('admin.core')
    return { error: NextResponse.json({ error: t('api.export.unknownExport') }, { status: 404 }) }
  }
  const admin = await requireAdminScope(request, readScopes(def, true))
  if (admin instanceof NextResponse) return { error: admin }
  const actor = await driveActor(request, 'drive:write')
  if (actor instanceof NextResponse) return { error: actor }
  return { def, admin }
}

const fail = (err: unknown) =>
  err instanceof ExportError ? NextResponse.json({ error: err.message }, { status: err.status }) : workspaceFailure(err, 'Google Sheets export')

export async function GET(request: NextRequest, ctx: Params) {
  const r = await load(request, ctx)
  if (r.error) return r.error
  try {
    return NextResponse.json({ sheet: await sheetLink(r.def.key) }, { headers: { 'Cache-Control': 'no-store' } })
  } catch (err) {
    return fail(err)
  }
}

export async function POST(request: NextRequest, ctx: Params) {
  const r = await load(request, ctx)
  if (r.error) return r.error
  const { def, admin } = r
  const body = (await request.json().catch(() => null)) as (ExportRequestBody & { mode?: unknown }) | null
  if (!body?.options || (body.mode !== 'new' && body.mode !== 'refresh')) {
    const t = await getTranslations('admin.core')
    return NextResponse.json({ error: t('api.export.invalidRequest') }, { status: 400 })
  }
  try {
    // The spreadsheet row cap and typed cells, whatever format the dialog has selected.
    const prepared = await runContext(def, admin, { ...body, options: { ...body.options, format: 'xlsx' } })
    const sheet = await exportToSheet({ exportKey: def.key, mode: body.mode, adminId: admin.adminId, build: () => buildDocument(def, admin, prepared) })
    await logAdminAudit({
      adminId: admin.adminId,
      action: 'export',
      entityType: def.key,
      summary: `Exported ${countText(sheet.rowCount, cellsOf(prepared.ctx.region))} ${def.noun.toLowerCase()} to Google Sheets`,
      i18n: { key: 'exported', params: { rows: countText(sheet.rowCount, cellsOf(prepared.ctx.region)), format: 'Google Sheets' } },
      metadata: { mode: body.mode, scope: prepared.ctx.scope, rows: sheet.rowCount },
      request,
    }).catch(() => {})
    return NextResponse.json({ sheet })
  } catch (err) {
    return fail(err)
  }
}
