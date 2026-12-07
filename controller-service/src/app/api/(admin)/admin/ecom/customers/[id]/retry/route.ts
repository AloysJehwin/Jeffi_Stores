import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { authenticateAdmin } from '@/lib/auth/jwt'
import { controllerHostRefusal } from '@/lib/controller-auth/gate'
import { hasScope } from '@/lib/auth/scopes'
import { getTenant, getProvisioningJob, resumeProvisioningJob } from '@/lib/tenant-registry'
import { advanceProvisioningJob } from '@controller/lib/provisioning/steps'
import { LEGACY_STEP_IDS } from '@controller/lib/provisioning/pipeline'
import { getProvisioningProvider } from '@controller/lib/provisioning'
import { controllerApi } from '@/lib/i18n/api-text'

export const dynamic = 'force-dynamic'

const Body = z.object({ fromStep: z.string().min(1).max(64).optional() })

/**
 * Resume a failed provisioning job from the step it died on, rather than starting over.
 * enqueueProvisioning opens a NEW job for a failed tenant — fresh created_resources, first
 * step — which re-creates infrastructure that already exists. `fromStep` re-runs from an earlier step.
 */
export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const refused = await controllerHostRefusal(request)
  if (refused) return refused
  const admin = await authenticateAdmin(request)
  if (!admin) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  if (!hasScope(admin.role, admin.scopes, 'ecom_customers:write')) {
    return NextResponse.json({ error: 'Insufficient permissions' }, { status: 403 })
  }

  const { id } = await params
  const tenant = await getTenant(id)
  if (!tenant) return NextResponse.json({ error: await controllerApi('tenantNotFound') }, { status: 404 })
  if (tenant.kind === 'flagship') return NextResponse.json({ error: await controllerApi('jeffiStoresIsNotProvisionedOrManaged') }, { status: 409 })

  const parsed = Body.safeParse((await request.json().catch(() => null)) ?? {})
  if (!parsed.success) return NextResponse.json({ error: await controllerApi('invalidBody') }, { status: 400 })

  const resumed = await resumeProvisioningJob(id, { fromStep: parsed.data.fromStep, legacySteps: LEGACY_STEP_IDS })
  if (!resumed.ok) return NextResponse.json({ error: resumed.detail, reason: resumed.reason }, { status: 409 })

  // Kick it immediately so the operator sees movement instead of waiting for the next sweep.
  const queued = await getProvisioningJob(id)
  if (queued) await advanceProvisioningJob(queued, getProvisioningProvider()).catch(() => {})

  const job = await getProvisioningJob(id)
  return NextResponse.json({
    ok: true,
    resumedFrom: resumed.resumedFrom,
    jobStatus: job?.status ?? null,
    step: job?.step ?? null,
    error: job?.last_error ?? null,
  })
}
