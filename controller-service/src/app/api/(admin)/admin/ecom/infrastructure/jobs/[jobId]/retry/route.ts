import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { parseBody } from '@/lib/shared/validate'
import { getProvisioningJob, getProvisioningJobById, resumeProvisioningJob } from '@/lib/tenant-registry'
import { advanceProvisioningJob } from '@controller/lib/provisioning/steps'
import { LEGACY_STEP_IDS } from '@controller/lib/provisioning/pipeline'
import { getProvisioningProvider } from '@controller/lib/provisioning'
import { requireInfrastructure } from '@controller/lib/infrastructure/access'
import { auditInfrastructure } from '@controller/lib/infrastructure/audit'
import { controllerApi } from '@/lib/i18n/api-text'

export const dynamic = 'force-dynamic'

const Body = z.object({ fromStep: z.string().trim().min(1).max(64).optional() })

// Clouds & nodes → Provisioning: put a failed job back in the queue at the step it failed on (or an earlier one),
// keeping what it already built. Controller owner, fresh step-up, audited. Only the store's latest job.
export async function POST(request: NextRequest, { params }: { params: Promise<{ jobId: string }> }) {
  const actor = await requireInfrastructure(request, 'write')
  if (actor instanceof NextResponse) return actor

  const { jobId } = await params
  const parsed = parseBody(Body, (await request.json().catch(() => null)) ?? {})
  if (!parsed.ok) return parsed.response

  const job = await getProvisioningJobById(jobId)
  if (!job) return NextResponse.json({ error: await controllerApi('jobNotFound') }, { status: 404 })
  const latest = await getProvisioningJob(job.tenant_id)
  if (latest?.id !== job.id) return NextResponse.json({ error: await controllerApi('aNewerJobExistsForThisStore') }, { status: 409 })

  const resumed = await resumeProvisioningJob(job.tenant_id, { fromStep: parsed.data.fromStep, legacySteps: LEGACY_STEP_IDS })
  if (!resumed.ok) return NextResponse.json({ error: resumed.detail, reason: resumed.reason }, { status: 409 })

  await auditInfrastructure(
    actor,
    {
      op: 'retry',
      jobId: job.id,
      tenantId: job.tenant_id,
      slug: job.slug,
      summary: `Retried provisioning for ${job.slug} from "${resumed.resumedFrom}" (failed at "${job.step}")`,
      detail: { failedStep: job.step, resumedFrom: resumed.resumedFrom, lastError: job.last_error },
    },
    request
  )

  // Run the first step now so the queue shows movement before the worker's next tick.
  const queued = await getProvisioningJob(job.tenant_id)
  if (queued) await advanceProvisioningJob(queued, getProvisioningProvider()).catch(() => {})
  const after = await getProvisioningJob(job.tenant_id)
  return NextResponse.json({ ok: true, resumedFrom: resumed.resumedFrom, status: after?.status ?? null, step: after?.step ?? null, error: after?.last_error ?? null })
}
