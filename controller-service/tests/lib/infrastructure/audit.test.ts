import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest } from 'next/server'

vi.mock('server-only', () => ({}))
const controllerAudit = vi.hoisted(() => vi.fn())
vi.mock('@/lib/controller-auth/audit', () => ({ controllerAudit: (...a: unknown[]) => controllerAudit(...a) }))

import { auditInfrastructure } from '@controller/lib/infrastructure/audit'

const ENTRY = { op: 'retry' as const, jobId: 'j1', tenantId: 't1', slug: 'acme', summary: 'Retried acme' }

describe('auditInfrastructure', () => {
  beforeEach(() => {
    controllerAudit.mockReset().mockResolvedValue(undefined)
  })

  it('records an update on the provisioning job against the controller member', async () => {
    const request = new NextRequest('http://localhost/x', { method: 'POST' })
    await auditInfrastructure({ id: 'u-1', email: 'owner@jeffi.test' }, ENTRY, request)
    expect(controllerAudit).toHaveBeenCalledWith({
      actorId: 'u-1',
      actorEmail: 'owner@jeffi.test',
      action: 'update',
      entityType: 'provisioning_job',
      entityId: 'j1',
      summary: 'Retried acme',
      metadata: { op: 'retry', tenantId: 't1', slug: 'acme' },
      request,
    })
  })

  it('merges detail into the metadata and passes a null request when none is given', async () => {
    await auditInfrastructure({ id: 'u-1', email: null }, { ...ENTRY, op: 'cancel', detail: { step: 'launch_server', reason: null } })
    const arg = controllerAudit.mock.calls[0][0]
    expect(arg.metadata).toEqual({ op: 'cancel', tenantId: 't1', slug: 'acme', step: 'launch_server', reason: null })
    expect(arg.request).toBeNull()
    expect(arg.actorEmail).toBeNull()
  })
})
