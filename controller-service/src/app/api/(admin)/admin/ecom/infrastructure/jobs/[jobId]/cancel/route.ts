import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { parseBody } from '@/lib/shared/validate'
import { getProvisioningJob, getProvisioningJobById, stopProvisioningJob } from '@/lib/tenant-registry'
import { requireInfrastructure } from '@controller/lib/infrastructure/access'
import { auditInfrastructure } from '@controller/lib/infrastructure/audit'
import { controllerApi } from '@/lib/i18n/api-text'

export const dynamic = 'force-dynamic'

const Body = z.object({ reason: z.string().trim().max(200).optional() })

// Clouds & nodes → Provisioning: stop a pending or running (stuck) build. stopProvisioningJob waits up to a minute
// for a step in flight, then fails the job for good: a stopped build is never resumed, and the store is deprovisioned
// or set up again. Nothing it built is torn down here. Controller owner, fresh step-up, audited.
export async function POST(request: NextRequest, { params }: { params: Promise<{ jobId: string }> }) {
  const actor = await requireInfrastructure(request, 'write')
  if (actor instanceof NextResponse) return actor

  const { jobId } = await params
  const parsed = parseBody(Body, (await request.json().catch(() => null)) ?? {})
  if (!parsed.ok) return parsed.response

  const job = await getProvisioningJobById(jobId)
  if (!job) return NextResponse.json({ error: await controllerApi('jobNotFound') }, { status: 404 })
  if (job.status !== 'pending' && job.status !== 'running') {
    return NextResponse.json({ error: `This job is ${job.status}; only a pending or running job can be cancelled.` }, { status: 409 })
  }
  const latest = await getProvisioningJob(job.tenant_id)
  if (latest?.id !== job.id) return NextResponse.json({ error: await controllerApi('aNewerJobExistsForThisStore') }, { status: 409 })

  const by = actor.email || 'controller'
  const reason = parsed.data.reason ? `: ${parsed.data.reason}` : ''
  const stopped = await stopProvisioningJob(job.tenant_id, `stopped by ${by}: cancelled from Clouds & nodes${reason}`)
  if (!stopped) return NextResponse.json({ error: 'The job finished before it could be stopped. Refresh the page.' }, { status: 409 })

  await auditInfrastructure(
    actor,
    {
      op: 'cancel',
      jobId: job.id,
      tenantId: job.tenant_id,
      slug: job.slug,
      summary: `Cancelled provisioning for ${job.slug} at "${job.step}"${reason}`,
      detail: { step: job.step, status: job.status, reason: parsed.data.reason ?? null },
    },
    request
  )

  const after = await getProvisioningJob(job.tenant_id)
  return NextResponse.json({ ok: true, status: after?.status ?? 'failed', step: after?.step ?? job.step })
}
