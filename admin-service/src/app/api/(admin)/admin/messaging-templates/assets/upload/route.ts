import { NextRequest, NextResponse } from 'next/server'
import { getTranslations } from 'next-intl/server'
import { requireAdminScope } from '@/lib/auth/jwt'
import { uploadTemplateAsset } from '@jeffi/tenancy'
import { readUpload } from '@/lib/shared/form-file'

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

const MAX_BYTES = 5 * 1024 * 1024
const ALLOWED = new Set(['image/png','image/jpeg','image/jpg','image/gif','image/webp','image/svg+xml'])

export async function POST(req: NextRequest) {
  const auth = await requireAdminScope(req, 'templates:write')
  if (auth instanceof NextResponse) return auth

  const up = await readUpload(req, 'admin/messaging-templates/assets')
  if ('error' in up) return NextResponse.json({ error: up.error }, { status: 400 })
  const mime = up.mime
  if (!ALLOWED.has(mime)) {
    const t = await getTranslations('admin.core')
    return NextResponse.json({ error: t('api.messagingTemplates.unsupportedType', { mime }) }, { status: 400 })
  }
  if (up.bytes.length > MAX_BYTES) {
    const t = await getTranslations('admin.core')
    return NextResponse.json({ error: t('api.messagingTemplates.fileTooLarge') }, { status: 413 })
  }

  const result = await uploadTemplateAsset(up.bytes, up.field('templateId') || null, mime)
  return NextResponse.json({ url: result.url, key: result.key, bytes: up.bytes.length, mime })
}
