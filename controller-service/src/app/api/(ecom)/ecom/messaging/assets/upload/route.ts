import { NextRequest, NextResponse } from 'next/server'
import { ownerApi } from '@controller/lib/ecom/owner-api'
import { hasService } from '@/lib/tenant-registry'
import { uploadTemplateAsset, StorageCapExceededError } from '@jeffi/tenancy'
import { readUpload } from '@/lib/shared/form-file'
import { controllerApi } from '@/lib/i18n/api-text'

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

const MAX_BYTES = 5 * 1024 * 1024
const ALLOWED = new Set(['image/png','image/jpeg','image/jpg','image/gif','image/webp','image/svg+xml'])

export async function POST(req: NextRequest) {
  const ctx = await ownerApi(req)
  if (ctx instanceof NextResponse) return ctx
  if (!hasService(ctx.tenant, 'messaging')) return NextResponse.json({ error: 'messaging not enabled' }, { status: 403 })

  const up = await readUpload(req, 'ecom/messaging/assets')
  if ('error' in up) return NextResponse.json({ error: up.error }, { status: 400 })
  const mime = up.mime
  if (!ALLOWED.has(mime)) return NextResponse.json({ error: await controllerApi('unsupportedType', { mime: String(mime) }) }, { status: 400 })
  if (up.bytes.length > MAX_BYTES) return NextResponse.json({ error: await controllerApi('fileTooLargeMax5mb') }, { status: 413 })

  try {
    const result = await uploadTemplateAsset(up.bytes, up.field('templateId') || null, mime)
    return NextResponse.json({ url: result.url, key: result.key, bytes: up.bytes.length, mime })
  } catch (e) {
    if (e instanceof StorageCapExceededError) {
      return NextResponse.json({ error: 'S3 storage cap reached. Raise it in Plan & servers.' }, { status: 413 })
    }
    throw e
  }
}
