import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest } from 'next/server'

vi.mock('server-only', () => ({}))
const logAdminAudit = vi.hoisted(() => vi.fn())
vi.mock('@/lib/shared/admin-audit', () => ({ logAdminAudit: (...a: unknown[]) => logAdminAudit(...a) }))

import { auditInfrastructure } from '@controller/lib/infrastructure/audit'

const ENTRY = { op: 'retry' as const, jobId: 'j1', tenantId: 't1', slug: 'acme', summary: 'Retried acme' }

describe('auditInfrastructure', () => {
  beforeEach(() => {
    logAdminAudit.mockReset().mockResolvedValue(undefined)
  })

  it('logs an update on the provisioning job with the actor and the op', async () => {
    const request = new NextRequest('http://localhost/x', { method: 'POST' })
    await auditInfrastructure({ id: 'a-1', email: 'owner@jeffi.test' }, ENTRY, request)
    expect(logAdminAudit).toHaveBeenCalledWith({
      adminId: 'a-1',
      action: 'update',
      entityType: 'provisioning_job',
      entityId: 'j1',
      summary: 'Retried acme',
      metadata: { op: 'retry', tenantId: 't1', slug: 'acme', by: 'owner@jeffi.test' },
      request,
    })
  })

  it('merges detail into the metadata and passes a null request when none is given', async () => {
    await auditInfrastructure({ id: 'a-1', email: null }, { ...ENTRY, op: 'cancel', detail: { step: 'launch_server', reason: null } })
    const arg = logAdminAudit.mock.calls[0][0]
    expect(arg.metadata).toEqual({ op: 'cancel', tenantId: 't1', slug: 'acme', by: null, step: 'launch_server', reason: null })
    expect(arg.request).toBeNull()
  })
})
