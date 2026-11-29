import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest, NextResponse } from 'next/server'

const requireInfrastructure = vi.fn()
const getProvisioningJobById = vi.fn()
const getProvisioningJob = vi.fn()
const resumeProvisioningJob = vi.fn()
const auditInfrastructure = vi.fn()
const advanceProvisioningJob = vi.fn()
vi.mock('@controller/lib/infrastructure/access', () => ({ requireInfrastructure: (...a: unknown[]) => requireInfrastructure(...a) }))
vi.mock('@/lib/tenant-registry', () => ({
  getProvisioningJobById: (...a: unknown[]) => getProvisioningJobById(...a),
  getProvisioningJob: (...a: unknown[]) => getProvisioningJob(...a),
  resumeProvisioningJob: (...a: unknown[]) => resumeProvisioningJob(...a),
}))
vi.mock('@controller/lib/infrastructure/audit', () => ({ auditInfrastructure: (...a: unknown[]) => auditInfrastructure(...a) }))
vi.mock('@controller/lib/provisioning/steps', () => ({ advanceProvisioningJob: (...a: unknown[]) => advanceProvisioningJob(...a) }))
vi.mock('@controller/lib/provisioning', () => ({ getProvisioningProvider: () => PROVIDER }))
vi.mock('@controller/lib/provisioning/pipeline', () => ({ LEGACY_STEP_IDS: ['preflight', 'activate'] }))

import { POST } from '@controller/app/api/(admin)/admin/ecom/infrastructure/jobs/[jobId]/retry/route'

const PROVIDER = { name: 'fake' }
const JOB = { id: 'j1', tenant_id: 't1', slug: 'acme', step: 'create_bucket', last_error: 'boom' }
const ADMIN = { id: 'a-1', email: 'owner@jeffi.test' }
const params = { params: Promise.resolve({ jobId: 'j1' }) }
const send = (body?: unknown) => new NextRequest('http://localhost/api/admin/ecom/infrastructure/jobs/j1/retry', { method: 'POST', body: body === undefined ? undefined : JSON.stringify(body) })

describe('POST /api/admin/ecom/infrastructure/jobs/[jobId]/retry', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    requireInfrastructure.mockResolvedValue(ADMIN)
    getProvisioningJobById.mockResolvedValue(JOB)
    getProvisioningJob.mockResolvedValue({ ...JOB, status: 'running', last_error: null })
    resumeProvisioningJob.mockResolvedValue({ ok: true, resumedFrom: 'create_bucket' })
    auditInfrastructure.mockResolvedValue(undefined)
    advanceProvisioningJob.mockResolvedValue(undefined)
  })

  it('returns the guard response as is and does nothing else', async () => {
    const body = { error: 'Confirm it’s you to continue.', step_up_required: true }
    requireInfrastructure.mockResolvedValueOnce(NextResponse.json(body, { status: 403 }))
    const res = await POST(send(), params)
    expect(res.status).toBe(403)
    expect(await res.json()).toEqual(body)
    expect(getProvisioningJobById).not.toHaveBeenCalled()
    expect(resumeProvisioningJob).not.toHaveBeenCalled()
  })

  it('asks for write access', async () => {
    await POST(send(), params)
    expect(requireInfrastructure).toHaveBeenCalledWith(expect.anything(), 'write')
  })

  it('404s an unknown job', async () => {
    getProvisioningJobById.mockResolvedValue(null)
    expect((await POST(send(), params)).status).toBe(404)
    expect(resumeProvisioningJob).not.toHaveBeenCalled()
  })

  it('409s when a newer job exists for the store', async () => {
    getProvisioningJob.mockResolvedValue({ ...JOB, id: 'j2' })
    const res = await POST(send(), params)
    expect(res.status).toBe(409)
    expect(resumeProvisioningJob).not.toHaveBeenCalled()
  })

  it('409s with the detail and reason when the job cannot be resumed, without auditing', async () => {
    resumeProvisioningJob.mockResolvedValue({ ok: false, detail: 'Rolled back', reason: 'rolled_back' })
    const res = await POST(send(), params)
    expect(res.status).toBe(409)
    expect(await res.json()).toEqual({ error: 'Rolled back', reason: 'rolled_back' })
    expect(auditInfrastructure).not.toHaveBeenCalled()
    expect(advanceProvisioningJob).not.toHaveBeenCalled()
  })

  it('resumes from the chosen step, audits it, kicks the runner and reports the new state', async () => {
    resumeProvisioningJob.mockResolvedValue({ ok: true, resumedFrom: 'preflight' })
    const res = await POST(send({ fromStep: 'preflight' }), params)
    expect(resumeProvisioningJob).toHaveBeenCalledWith('t1', { fromStep: 'preflight', legacySteps: ['preflight', 'activate'] })
    expect(auditInfrastructure).toHaveBeenCalledWith(
      ADMIN,
      expect.objectContaining({ op: 'retry', jobId: 'j1', tenantId: 't1', slug: 'acme', detail: expect.objectContaining({ failedStep: 'create_bucket', resumedFrom: 'preflight' }) }),
      expect.anything()
    )
    expect(advanceProvisioningJob).toHaveBeenCalledWith(expect.objectContaining({ id: 'j1' }), PROVIDER)
    expect(res.status).toBe(200)
    expect(await res.json()).toMatchObject({ ok: true, resumedFrom: 'preflight', status: 'running', step: 'create_bucket' })
  })

  it('works with no body and starts at the failed step', async () => {
    const res = await POST(send(), params)
    expect(res.status).toBe(200)
    expect(resumeProvisioningJob).toHaveBeenCalledWith('t1', { fromStep: undefined, legacySteps: expect.any(Array) })
  })

  it('still succeeds when running the first step throws', async () => {
    advanceProvisioningJob.mockRejectedValue(new Error('step blew up'))
    const res = await POST(send(), params)
    expect(res.status).toBe(200)
    expect((await res.json()).ok).toBe(true)
  })

  it('rejects an over-long fromStep', async () => {
    const res = await POST(send({ fromStep: 'x'.repeat(65) }), params)
    expect(res.status).toBe(400)
    expect(getProvisioningJobById).not.toHaveBeenCalled()
  })
})
