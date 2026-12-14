import { NextRequest, NextResponse } from 'next/server'
import { getTranslations } from 'next-intl/server'
import { requireAdminScope } from '@/lib/auth/jwt'
import { logAdminAudit } from '@/lib/shared/admin-audit'
import { uploadImportFile } from '@/lib/shared/s3'
import { parseWorkbook } from '@/lib/import/parse'
import { summarizeRows } from '@/lib/import/validate-row'
import { SHEET_ORDER } from '@/lib/import/columns'
import {
  enqueueImportJob,
  resolveImportTenantId,
  withImportLock,
  hasActiveSheetSync,
  setSheetsNeedsReconnect,
  setSheetsSpreadsheet,
  ImportBusyError,
} from '@/lib/import/jobs'
import { resolveGoogleSheetsCreds, IntegrationNotConnectedError } from '@/lib/integrations/resolve'
import { listSheetTitles, readSheetValues, readSheetValuesBatch, wholeSheetRange } from '@/lib/shared/google-sheets'
import {
  extractSpreadsheetId,
  valuesToWorkbookBuffer,
  describeGoogleFailure,
  type SheetMatrix,
} from '@/lib/import/google-sync'

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

const LEGACY_RANGE = 'A:DZ'

class SyncRefusal extends Error {
  constructor(
    public status: number,
    message: string,
    public code?: string
  ) {
    super(message)
  }
}

/**
 * Stage the tenant's connected sheet as a workbook and enqueue via the shared upload worker path.
 * A sheet created from the template has a Products tab plus the Variants / Sub-variants /
 * attribute tabs: every template tab present is read so the sync sees exactly what the .xlsx
 * upload would. A sheet without a Products tab is read as the legacy single flat grid.
 * One sync per store at a time: a per-tenant lock plus a check for a queued/running sync.
 */
export async function POST(request: NextRequest) {
  const admin = await requireAdminScope(request, 'products:write')
  if (admin instanceof NextResponse) return admin

  const tenantId = await resolveImportTenantId()
  const rawSheet = (await request.json().catch(() => ({})))?.sheet
  const overrideSheet = extractSpreadsheetId(typeof rawSheet === 'string' ? rawSheet : '')
  if (typeof rawSheet === 'string' && rawSheet.trim() && !overrideSheet) {
    const t = await getTranslations('admin.core')
    return NextResponse.json({ error: t('api.dataSource.badSheetLink') }, { status: 400 })
  }

  try {
    const out = await withImportLock(tenantId, 'sheet', () => stageSync(tenantId, overrideSheet, admin.adminId, !!admin.review))
    if (out.jobId) {
      await logAdminAudit({
        adminId: admin.adminId,
        action: 'import',
        entityType: 'product',
        entityId: out.jobId,
        summary: `Queued Google Sheet product import (${out.totalRows} rows)`,
        i18n: { key: 'sheetImportQueued', params: { rows: out.totalRows } },
        metadata: { jobId: out.jobId, source: 'google_sheet', spreadsheetId: out.spreadsheetId, rows: out.totalRows },
        request,
      })
    }
    return NextResponse.json(out)
  } catch (e) {
    if (e instanceof ImportBusyError) {
      const t = await getTranslations('admin.core')
      return NextResponse.json({ error: t('api.dataSource.sheetBusy') }, { status: 409 })
    }
    if (e instanceof SyncRefusal) {
      return NextResponse.json({ error: e.message, ...(e.code ? { code: e.code } : {}) }, { status: e.status })
    }
    console.error('[data-source/google/sync] failed', { message: (e as Error)?.message })
    const t = await getTranslations('admin.core')
    return NextResponse.json({ error: t('api.dataSource.queueSyncFailed') }, { status: 500 })
  }
}

async function stageSync(tenantId: string, overrideSheet: string, adminId: string, review: boolean) {
  if (!review && (await hasActiveSheetSync(tenantId))) {
    const t = await getTranslations('admin.core')
    throw new SyncRefusal(409, t('api.dataSource.syncAlreadyRunning'), 'busy')
  }

  let accessToken: string
  let storedSheet: string | null
  try {
    const creds = await resolveGoogleSheetsCreds(tenantId)
    accessToken = creds.accessToken
    storedSheet = creds.spreadsheetId
  } catch (e: unknown) {
    if (e instanceof IntegrationNotConnectedError) {
      const t = await getTranslations('admin.core')
      throw new SyncRefusal(409, t('api.dataSource.connectGoogleFirst'), 'not_connected')
    }
    const f = describeGoogleFailure(e)
    if (f.code === 'reauth') await setSheetsNeedsReconnect(tenantId, true).catch(() => {})
    else console.error('[data-source/google/sync] token', { message: (e as Error)?.message })
    throw new SyncRefusal(f.status, f.error, f.code)
  }
  await setSheetsNeedsReconnect(tenantId, false).catch(() => {})

  const spreadsheetId = overrideSheet || storedSheet
  if (!spreadsheetId) {
    const t = await getTranslations('admin.core')
    throw new SyncRefusal(400, t('api.dataSource.noSheet'), 'no_sheet')
  }

  let sheets: SheetMatrix | Record<string, SheetMatrix>
  try {
    const titles = await listSheetTitles(spreadsheetId, accessToken)
    if (titles.includes('Products')) {
      const tabs = SHEET_ORDER.filter(t => titles.includes(t))
      const matrices = await readSheetValuesBatch(spreadsheetId, tabs.map(wholeSheetRange), accessToken)
      sheets = Object.fromEntries(tabs.map((t, i) => [t, matrices[i]]))
    } else {
      sheets = await readSheetValues(spreadsheetId, LEGACY_RANGE, accessToken)
    }
  } catch (e: unknown) {
    const f = describeGoogleFailure(e, 'read the Google Sheet')
    if (f.code === 'unknown' || f.code === 'unavailable') {
      console.error('[data-source/google/sync] read', { message: (e as Error)?.message })
    }
    throw new SyncRefusal(f.status, f.error, f.code)
  }

  const buf = valuesToWorkbookBuffer(sheets)
  const parsed = parseWorkbook(buf)
  if (parsed.fatal) throw new SyncRefusal(400, parsed.fatal, 'invalid_sheet')
  const summary = summarizeRows(parsed.rows)

  if (overrideSheet && overrideSheet !== storedSheet) await setSheetsSpreadsheet(tenantId, overrideSheet)

  // A review session reads and checks the sheet with its own Google account but never imports: a sync would
  // create or update the store's live products, so no job is queued.
  if (review) {
    return {
      jobId: null,
      status: 'checked',
      totalRows: summary.units,
      products: summary.products,
      invalid: summary.invalid,
      spreadsheetId,
      warnings: parsed.warnings ?? [],
    }
  }

  const fileKey = await uploadImportFile(buf, `google-sheet-${spreadsheetId}.xlsx`)
  const job = await enqueueImportJob({
    tenantId,
    source: 'google_sheet',
    fileKey,
    spreadsheetId,
    totalRows: summary.units,
    createdBy: adminId,
  })
  return {
    jobId: job.id,
    status: job.status,
    totalRows: summary.units,
    products: summary.products,
    invalid: summary.invalid,
    spreadsheetId,
    warnings: parsed.warnings ?? [],
  }
}
