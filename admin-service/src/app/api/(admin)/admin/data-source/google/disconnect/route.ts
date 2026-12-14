import { NextRequest, NextResponse } from 'next/server'
import { getTranslations } from 'next-intl/server'
import { requireAdminScope } from '@/lib/auth/jwt'
import { logAdminAudit } from '@/lib/shared/admin-audit'
import { deleteIntegrationCredential, lookupTenantContextById } from '@/lib/tenant-registry'
import { runWithTenantContext } from '@/lib/tenancy/tenant-context'
import {
  resolveImportTenantId,
  isSheetSyncRunning,
  cancelPendingSheetSyncs,
  withImportLock,
  ImportBusyError,
  PLATFORM_TENANT_ID,
} from '@/lib/import/jobs'
import { reviewProvider } from '@/lib/auth/review-request'
import { forgetSheetOwnership, releaseSheetProducts } from '@/lib/import/sheet-links'

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

// The credential goes last so a partial failure stays connected and retryable. The Google grant is
// not revoked: it is per account and our shared OAuth client, so revoking would cut other stores too.
export async function POST(request: NextRequest) {
  const admin = await requireAdminScope(request, 'products:write')
  if (admin instanceof NextResponse) return admin

  const tenantId = await resolveImportTenantId()
  // A review session only unlinks its own account: the store's sheet ownership and synced products stay as they are.
  if (admin.review) {
    await deleteIntegrationCredential(tenantId, reviewProvider('google_sheets', true))
    return NextResponse.json({ ok: true, released: 0 })
  }
  try {
    return await withImportLock(tenantId, 'sheet', async () => {
      if (await isSheetSyncRunning(tenantId)) {
        const t = await getTranslations('admin.core')
        return NextResponse.json(
          { error: t('api.dataSource.syncRunningDisconnect') },
          { status: 409 }
        )
      }

      const isPlatform = tenantId === PLATFORM_TENANT_ID
      const ctx = isPlatform ? null : await lookupTenantContextById(tenantId)
      if (!isPlatform && !ctx) {
        const t = await getTranslations('admin.core')
        return NextResponse.json({ error: t('api.dataSource.tenantNotResolvable') }, { status: 404 })
      }

      const cancelled = await cancelPendingSheetSyncs(tenantId, 'Google Sheet disconnected before this sync ran')
      const unlinked = await forgetSheetOwnership(tenantId)
      const released = ctx ? await runWithTenantContext(ctx, releaseSheetProducts) : await releaseSheetProducts()
      await deleteIntegrationCredential(tenantId, 'google_sheets')

      await logAdminAudit({
        adminId: admin.adminId,
        action: 'update',
        entityType: 'product',
        entityId: null,
        summary: `Disconnected the Google Sheet; ${released} synced product(s) are now managed manually`,
        i18n: { key: 'sheetDisconnected', params: { count: released } },
        metadata: { released, unlinked, cancelled },
        request,
      })

      return NextResponse.json({ ok: true, released })
    })
  } catch (e) {
    if (e instanceof ImportBusyError) {
      const t = await getTranslations('admin.core')
      return NextResponse.json({ error: t('api.dataSource.sheetBusy') }, { status: 409 })
    }
    console.error('[data-source/google/disconnect] failed', { message: (e as Error)?.message })
    const t = await getTranslations('admin.core')
    return NextResponse.json({ error: t('api.dataSource.disconnectFailed') }, { status: 500 })
  }
}
