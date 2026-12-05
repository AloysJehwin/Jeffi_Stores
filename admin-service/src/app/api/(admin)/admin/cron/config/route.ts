import { NextRequest, NextResponse } from 'next/server'
import { getTranslations } from 'next-intl/server'
import { authenticateAdmin } from '@/lib/auth/jwt'
import { hasScope } from '@/lib/auth/scopes'
import { withTransaction } from '@/lib/shared/db'
import { isCronJobId } from '@/lib/shared/cron-jobs'

export const dynamic = 'force-dynamic'

export async function PATCH(request: NextRequest) {
  try {
    const admin = await authenticateAdmin(request)
    if (!admin) {
      const t = await getTranslations('admin.core')
      return NextResponse.json({ error: t('api.common.unauthorized') }, { status: 401 })
    }
    if (!hasScope(admin.role, admin.scopes, 'audit:read')) {
      const t = await getTranslations('admin.core')
      return NextResponse.json({ error: t('api.common.forbidden') }, { status: 403 })
    }

    const body = await request.json()
    const { jobId, enabled } = body

    if (!isCronJobId(jobId)) {
      const t = await getTranslations('admin.core')
      return NextResponse.json({ error: t('api.cron.invalidJobId') }, { status: 400 })
    }
    if (typeof enabled !== 'boolean') {
      const t = await getTranslations('admin.core')
      return NextResponse.json({ error: t('api.cron.enabledBoolean') }, { status: 400 })
    }

    await withTransaction(async client => {
      await client.query(
        `INSERT INTO site_settings (key, value) VALUES ($1, $2)
         ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value`,
        [`cron_enabled_${jobId}`, String(enabled)]
      )
    })

    return NextResponse.json({ success: true })
  } catch (err: any) {
    const t = await getTranslations('admin.core')
    return NextResponse.json({ error: err?.message || t('api.common.serverError') }, { status: 500 })
  }
}
