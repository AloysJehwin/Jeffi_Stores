import { NextRequest, NextResponse } from 'next/server'
import { getTranslations } from 'next-intl/server'
import { requireAdminScope } from '@/lib/auth/jwt'
import { logAdminAudit } from '@/lib/shared/admin-audit'
import {
  resolveImportTenantId,
  withImportLock,
  setSheetsNeedsReconnect,
  setSheetsSpreadsheet,
  ImportBusyError,
} from '@/lib/import/jobs'
import { resolveGoogleSheetsCreds, IntegrationNotConnectedError } from '@/lib/integrations/resolve'
import { createSheetFromWorkbook } from '@/lib/shared/google-sheets'
import { buildTemplateWorkbook } from '@/lib/import/template'
import { describeGoogleFailure } from '@/lib/import/google-sync'

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

// Build the import template fresh and upload it as a new Google Sheet in the connected account's own
// Drive, then persist the new spreadsheet id. products:write. Requires an already-connected
// google_sheets provider (drive.file scope): the tenant token creates the file, never a platform
// account. Locked per store so a double click makes one sheet.
export async function POST(request: NextRequest) {
  const admin = await requireAdminScope(request, 'products:write')
  if (admin instanceof NextResponse) return admin

  const tenantId = await resolveImportTenantId()

  try {
    const result = await withImportLock(tenantId, 'sheet', async () => {
      let accessToken: string
      try {
        ;({ accessToken } = await resolveGoogleSheetsCreds(tenantId))
      } catch (e) {
        if (e instanceof IntegrationNotConnectedError) {
          const t = await getTranslations('admin.core')
          return { status: 409, body: { error: t('api.dataSource.connectGoogleFirst'), code: 'not_connected' } }
        }
        const f = describeGoogleFailure(e)
        if (f.code === 'reauth') await setSheetsNeedsReconnect(tenantId, true).catch(() => {})
        return { status: f.status, body: { error: f.error, code: f.code } }
      }

      let spreadsheetId: string
      try {
        // ?abroad=1: the notes in tax words, as the download gives a store abroad.
        const india = request.nextUrl.searchParams.get('abroad') !== '1'
        spreadsheetId = await createSheetFromWorkbook('Product import', await buildTemplateWorkbook(india), accessToken)
      } catch (e) {
        const f = describeGoogleFailure(e, 'create the sheet in Google Drive')
        if (f.code === 'unknown' || f.code === 'unavailable') {
          console.error('[data-source/google/create] drive', { message: (e as Error)?.message })
        }
        // A 403 here is the drive.file permission, not access to an existing sheet.
        const t = await getTranslations('admin.core')
        const error =
          f.code === 'no_access' || f.code === 'scope'
            ? t('api.dataSource.driveCreateDenied')
            : f.error
        return { status: f.status, body: { error, code: f.code === 'no_access' ? 'scope' : f.code } }
      }

      await setSheetsSpreadsheet(tenantId, spreadsheetId)
      return {
        status: 200,
        body: { spreadsheetId, url: `https://docs.google.com/spreadsheets/d/${spreadsheetId}` },
      }
    })

    if (result.status === 200) {
      await logAdminAudit({
        adminId: admin.adminId,
        action: 'create',
        entityType: 'product',
        entityId: null,
        summary: 'Created a Google Sheet from the product import template',
        i18n: { key: 'sheetCreated' },
        metadata: { spreadsheetId: (result.body as { spreadsheetId: string }).spreadsheetId },
        request,
      })
    }
    return NextResponse.json(result.body, { status: result.status })
  } catch (e) {
    if (e instanceof ImportBusyError) {
      const t = await getTranslations('admin.core')
      return NextResponse.json({ error: t('api.dataSource.sheetBusy') }, { status: 409 })
    }
    console.error('[data-source/google/create] failed', { message: (e as Error)?.message })
    const t = await getTranslations('admin.core')
    return NextResponse.json({ error: t('api.dataSource.createSheetFailed') }, { status: 500 })
  }
}
