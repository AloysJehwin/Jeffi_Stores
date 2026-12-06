import { NextRequest, NextResponse } from 'next/server'
import { cookies } from 'next/headers'
import { OWNER_COOKIE, resolveOwnerSession } from '@/lib/auth/owner-session'
import { extractSessionSignals } from '@/lib/auth/session-signals-request'
import { uploadKycDocument } from '@controller/lib/catalog/kyc-upload'
import { DOCS } from '@controller/lib/catalog/compliance'
import { KYB_DOCS } from '@controller/lib/kyb/requirements'
import { controllerApi } from '@/lib/i18n/api-text'

export const dynamic = 'force-dynamic'

// Accepts multipart/form-data with field "file" (a PDF/image) and "docType": a licence (lib/catalog/compliance.ts DOCS)
// or a KYB document (lib/kyb/requirements.ts KYB_DOCS), stored under kyc/{ownerId}/{docType}/. Without one it is a GST
// certificate from an older draft. Returns { s3Key } for the draft.
export async function POST(request: NextRequest) {
  const sid = (await cookies()).get(OWNER_COOKIE)?.value
  const owner = await resolveOwnerSession(sid, extractSessionSignals(request))
  if (!owner) return NextResponse.json({ error: await controllerApi('notSignedIn') }, { status: 401 })

  const formData = await request.formData().catch(() => null)
  if (!formData) return NextResponse.json({ error: await controllerApi('invalidFormData') }, { status: 400 })

  const file = formData.get('file')
  if (!file || typeof file === 'string') return NextResponse.json({ error: await controllerApi('noFileProvided') }, { status: 400 })

  const rawType = formData.get('docType')
  const docType = typeof rawType === 'string' && rawType ? rawType : undefined
  if (docType && !Object.prototype.hasOwnProperty.call(DOCS, docType) && !Object.prototype.hasOwnProperty.call(KYB_DOCS, docType))
    return NextResponse.json({ error: await controllerApi('unknownDocumentType') }, { status: 400 })

  const MAX_SIZE = 5 * 1024 * 1024 // 5 MB
  if (file.size > MAX_SIZE) return NextResponse.json({ error: 'File too large (max 5 MB)' }, { status: 400 })

  const allowed = ['application/pdf', 'image/jpeg', 'image/png', 'image/webp']
  if (!allowed.includes(file.type))
    return NextResponse.json({ error: 'Only PDF, JPG, PNG, or WebP allowed' }, { status: 400 })

  const buffer = Buffer.from(await file.arrayBuffer())
  const s3Key = await uploadKycDocument({
    buffer,
    originalFilename: file.name,
    mimeType: file.type,
    ownerId: owner.id,
    docType,
  })

  return NextResponse.json({ ok: true, s3Key })
}
