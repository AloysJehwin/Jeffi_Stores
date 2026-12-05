import { NextRequest, NextResponse } from 'next/server'
import { getTranslations } from 'next-intl/server'
import { queryOne } from '@/lib/shared/db'
import { authenticateAdmin } from '@/lib/auth/jwt'
import { hasScope } from '@/lib/auth/scopes'

// Status of a bulk product-image job (polled by the controls page while it runs).
export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const admin = await authenticateAdmin(request)
  if (!admin) {
    const t = await getTranslations('admin.core')
    return NextResponse.json({ error: t('api.common.unauthorized') }, { status: 401 })
  }
  if (!hasScope(admin.role, admin.scopes, 'controls:read')) {
    const t = await getTranslations('admin.core')
    return NextResponse.json({ error: t('api.common.forbidden') }, { status: 403 })
  }

  const { id } = await params
  const job = await queryOne<{
    id: string
    status: string
    operation: string
    total: number
    done: number
    skipped: number
    log_id: string | null
    error: string | null
  }>(`SELECT id, status, operation, total, done, skipped, log_id, error FROM bulk_image_jobs WHERE id = $1`, [id])
  if (!job) {
    const t = await getTranslations('admin.core')
    return NextResponse.json({ error: t('api.controls.jobNotFound') }, { status: 404 })
  }
  return NextResponse.json({ job })
}
