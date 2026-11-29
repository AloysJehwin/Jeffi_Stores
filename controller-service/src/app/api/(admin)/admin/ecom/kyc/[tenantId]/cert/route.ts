import { NextRequest, NextResponse } from 'next/server'
import { authenticateAdmin } from '@/lib/auth/jwt'
import { controllerHostRefusal } from '@/lib/controller-auth/gate'
import { isPlatformAdmin } from '@/lib/auth/scopes'
import { getKyc } from '@/lib/tenant-registry'
import { getKycDocumentStream } from '@controller/lib/catalog/kyc-upload'

export const dynamic = 'force-dynamic'

export async function GET(request: NextRequest, { params }: { params: Promise<{ tenantId: string }> }) {
  const refused = await controllerHostRefusal(request)
  if (refused) return refused
  const admin = await authenticateAdmin(request)
  if (!admin) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  if (!isPlatformAdmin(admin.role)) return NextResponse.json({ error: 'Insufficient permissions' }, { status: 403 })

  const { tenantId } = await params
  const kyc = await getKyc(tenantId)
  if (!kyc?.gst_cert_s3_key) return NextResponse.json({ error: 'No certificate on file' }, { status: 404 })

  const { body, contentType } = await getKycDocumentStream(kyc.gst_cert_s3_key)
  return new NextResponse(body, {
    headers: {
      'Content-Type': contentType,
      'Content-Disposition': `inline; filename="gst-cert-${tenantId}"`,
    },
  })
}
