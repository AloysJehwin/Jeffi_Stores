import { NextRequest, NextResponse } from 'next/server'
import { getTranslations } from 'next-intl/server'
import { queryOne } from '@/lib/shared/db'
import { requireAdminScope } from '@/lib/auth/jwt'

export const dynamic = 'force-dynamic'

export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const admin = await requireAdminScope(request, 'audit:read')
  if (admin instanceof NextResponse) return admin

  const { id } = await params
  const row = await queryOne(
    `SELECT id, email, from_email, cc, bcc, subject, template_name, kind,
            entity_type, entity_id, status, error, sent_at, message_id,
            body_html, body_text, metadata
     FROM email_logs WHERE id = $1`,
    [id]
  )
  if (!row) {
    const t = await getTranslations('admin.core')
    return NextResponse.json({ error: t('api.common.notFound') }, { status: 404 })
  }
  return NextResponse.json({ row })
}
