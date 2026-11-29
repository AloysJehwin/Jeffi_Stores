import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest, NextResponse } from 'next/server'

const requireInfrastructure = vi.fn()
const getProvisioningJobById = vi.fn()
const getProvisioningJob = vi.fn()
const stopProvisioningJob = vi.fn()
const auditInfrastructure = vi.fn()
vi.mock('@controller/lib/infrastructure/access', () => ({ requireInfrastructure: (...a: unknown[]) => requireInfrastructure(...a) }))
vi.mock('@/lib/tenant-registry', () => ({
  getProvisioningJobById: (...a: unknown[]) => getProvisioningJobById(...a),
  getProvisioningJob: (...a: unknown[]) => getProvisioningJob(...a),
  stopProvisioningJob: (...a: unknown[]) => stopProvisioningJob(...a),
}))
vi.mock('@controller/lib/infrastructure/audit', () => ({ auditInfrastructure: (...a: unknown[]) => auditInfrastructure(...a) }))

import { POST } from '@controller/app/api/(admin)/admin/ecom/infrastructure/jobs/[jobId]/cancel/route'

const JOB = { id: 'j1', tenant_id: 't1', slug: 'acme', step: 'launch_server', status: 'running' }
const ADMIN = { id: 'a-1', email: 'owner@jeffi.test' }
const params = { params: Promise.resolve({ jobId: 'j1' }) }
const send = (body?: unknown) => new NextRequest('http://localhost/api/admin/ecom/infrastructure/jobs/j1/cancel', { method: 'POST', body: body === undefined ? undefined : JSON.stringify(body) })

describe('POST /api/admin/ecom/infrastructure/jobs/[jobId]/cancel', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    requireInfrastructure.mockResolvedValue(ADMIN)
    getProvisioningJobById.mockResolvedValue(JOB)
    getProvisioningJob.mockResolvedValue({ ...JOB, status: 'failed' })
    stopProvisioningJob.mockResolvedValue(true)
    auditInfrastructure.mockResolvedValue(undefined)
  })

  it('returns the guard response as is, asking for write access', async () => {
    requireInfrastructure.mockResolvedValueOnce(NextResponse.json({ step_up_required: true }, { status: 403 }))
    const res = await POST(send(), params)
    expect(requireInfrastructure).toHaveBeenCalledWith(expect.anything(), 'write')
    expect(res.status).toBe(403)
    expect(await res.json()).toEqual({ step_up_required: true })
    expect(stopProvisioningJob).not.toHaveBeenCalled()
  })

  it('404s an unknown job', async () => {
    getProvisioningJobById.mockResolvedValue(null)
    expect((await POST(send(), params)).status).toBe(404)
  })

  it('409s a job that is already done or failed', async () => {
    for (const status of ['done', 'failed']) {
      getProvisioningJobById.mockResolvedValue({ ...JOB, status })
      const res = await POST(send(), params)
      expect(res.status).toBe(409)
      expect((await res.json()).error).toContain(status)
    }
    expect(stopProvisioningJob).not.toHaveBeenCalled()
  })

  it('409s when a newer job exists', async () => {
    getProvisioningJob.mockResolvedValue({ ...JOB, id: 'j2' })
    expect((await POST(send(), params)).status).toBe(409)
    expect(stopProvisioningJob).not.toHaveBeenCalled()
  })

  it('stops the job with who and why, audits it and reports the state', async () => {
    const res = await POST(send(), params)
    expect(stopProvisioningJob).toHaveBeenCalledWith('t1', 'stopped by owner@jeffi.test: cancelled from Clouds & nodes')
    expect(auditInfrastructure).toHaveBeenCalledWith(ADMIN, expect.objectContaining({ op: 'cancel', jobId: 'j1', tenantId: 't1', slug: 'acme' }), expect.anything())
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ ok: true, status: 'failed', step: 'launch_server' })
  })

  it("appends the reason when given and falls back to 'controller' without an email", async () => {
    await POST(send({ reason: 'stuck on EC2' }), params)
    expect(stopProvisioningJob).toHaveBeenLastCalledWith('t1', 'stopped by owner@jeffi.test: cancelled from Clouds & nodes: stuck on EC2')
    requireInfrastructure.mockResolvedValue({ id: 'a9', email: null })
    await POST(send(), params)
    expect(stopProvisioningJob).toHaveBeenLastCalledWith('t1', 'stopped by controller: cancelled from Clouds & nodes')
  })

  it('409s without auditing when the job finished before it could be stopped', async () => {
    stopProvisioningJob.mockResolvedValue(false)
    const res = await POST(send(), params)
    expect(res.status).toBe(409)
    expect(auditInfrastructure).not.toHaveBeenCalled()
  })

  it('rejects a reason over 200 characters', async () => {
    const res = await POST(send({ reason: 'x'.repeat(201) }), params)
    expect(res.status).toBe(400)
    expect(getProvisioningJobById).not.toHaveBeenCalled()
  })
})
