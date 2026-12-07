import { NextRequest, NextResponse } from 'next/server'
import { requireAdminScope } from '@/lib/auth/jwt'
import { isPlatformAdmin } from '@/lib/auth/scopes'
import { uploadTemplateAsset } from '@jeffi/tenancy'
import { readUpload } from '@/lib/shared/form-file'
import { controllerApi } from '@/lib/i18n/api-text'

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

const MAX_BYTES = 5 * 1024 * 1024
const ALLOWED = new Set(['image/png', 'image/jpeg', 'image/jpg', 'image/gif', 'image/webp', 'image/svg+xml'])

// Image upload for a standard template (same limits as the store admin's). Platform administrator only.
export async function POST(req: NextRequest) {
  const admin = await requireAdminScope(req, 'templates:write')
  if (admin instanceof NextResponse) return admin
  if (!isPlatformAdmin(admin.role)) return NextResponse.json({ error: 'Insufficient permissions' }, { status: 403 })

  const up = await readUpload(req, 'admin/ecom/templates/assets')
  if ('error' in up) return NextResponse.json({ error: up.error }, { status: 400 })
  const mime = up.mime
  if (!ALLOWED.has(mime)) return NextResponse.json({ error: await controllerApi('unsupportedType', { mime: String(mime) }) }, { status: 400 })
  if (up.bytes.length > MAX_BYTES) return NextResponse.json({ error: await controllerApi('fileTooLargeMax5mb') }, { status: 413 })

  const result = await uploadTemplateAsset(up.bytes, up.field('templateId') || null, mime)
  return NextResponse.json({ url: result.url, key: result.key, bytes: up.bytes.length, mime })
}
