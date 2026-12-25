import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { authenticateAdmin } from '@/lib/auth/jwt'
import { controllerHostRefusal } from '@/lib/controller-auth/gate'
import { isPlatformAdmin } from '@/lib/auth/scopes'
import { rejectKyc, getKyc, getOwnerById, getTenant, hasService, reviewServiceApproval, controlPlanePool } from '@/lib/tenant-registry'
import { sendKycRejectedEmail, sendServicesReviewedEmail } from '@/lib/shared/ecom-emails'
import { controllerApi } from '@/lib/i18n/api-text'

export const dynamic = 'force-dynamic'

const Schema = z.object({ note: z.string().min(1) })

export async function POST(request: NextRequest, { params }: { params: Promise<{ tenantId: string }> }) {
  const refused = await controllerHostRefusal(request)
  if (refused) return refused
  const admin = await authenticateAdmin(request)
  if (!admin) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  if (!isPlatformAdmin(admin.role)) return NextResponse.json({ error: 'Insufficient permissions' }, { status: 403 })

  const { tenantId } = await params
  const raw = await request.json().catch(() => null)
  const parsed = Schema.safeParse(raw)
  if (!parsed.success) return NextResponse.json({ error: 'Rejection note is required' }, { status: 400 })

  // API-only workspace: reject KYC + pending services but keep the workspace (no store to shut down).
  // One applying for a store has its application rejected below, and can apply again.
  const tenant = await getTenant(tenantId)
  if (!tenant) return NextResponse.json({ error: await controllerApi('tenantNotFound') }, { status: 404 })
  if (!hasService(tenant, 'store') && !tenant.store_request) {
    await controlPlanePool().query(`UPDATE tenant_kyc SET status='rejected', reviewed_at=now(), reviewed_by=$2, reviewer_note=$3 WHERE tenant_id=$1`, [tenantId, admin.email ?? 'admin', parsed.data.note])
    const rejected = await reviewServiceApproval(tenantId, 'all-pending', 'rejected', admin.email ?? 'admin', parsed.data.note)
    const kyc = await getKyc(tenantId).catch(() => null)
    const owner = kyc ? await getOwnerById(kyc.owner_id).catch(() => null) : null
    if (owner && rejected.length) sendServicesReviewedEmail({ email: owner.email, name: owner.name }, tenant.display_name, rejected, 'rejected', parsed.data.note).catch(() => {})
    return NextResponse.json({ ok: true, services: rejected })
  }

  // Rejected from a page opened before the store moved on, an approved or live store would be marked rejected.
  if (!['pending_approval', 'rejected'].includes(tenant.store_request ?? tenant.status)) {
    return NextResponse.json({ error: "This store isn't waiting for approval any more. Refresh the page." }, { status: 409 })
  }

  await rejectKyc(tenantId, admin.email ?? 'admin', parsed.data.note)

  // Notify owner
  const kyc = await getKyc(tenantId).catch(() => null)
  if (kyc) {
    const owner = await getOwnerById(kyc.owner_id).catch(() => null)
    if (owner) sendKycRejectedEmail({ email: owner.email, name: owner.name }, parsed.data.note).catch(() => {})
  }

  return NextResponse.json({ ok: true })
}
