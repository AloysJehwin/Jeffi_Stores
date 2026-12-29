import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest } from 'next/server'

vi.mock('@/lib/auth/jwt', () => ({ authenticateAdmin: vi.fn() }))
vi.mock('@/lib/shared/db', () => ({ queryOne: vi.fn(), queryMany: vi.fn(), query: vi.fn(), withTransaction: vi.fn() }))
vi.mock('@/lib/shared/after-response', () => ({ afterResponse: vi.fn() }))
vi.mock('@admin/app/api/(admin)/admin/controls/jobs', () => ({ runTick: vi.fn() }))

import core from '../../../../../../../infra/shared/i18n/messages/en/admin.core.json'
import { GET } from '@admin/app/api/(admin)/admin/controls/jobs/[id]/route'
import { runTick } from '@admin/app/api/(admin)/admin/controls/jobs'
import { authenticateAdmin } from '@/lib/auth/jwt'
import { queryOne } from '@/lib/shared/db'
import { afterResponse } from '@/lib/shared/after-response'

const OWNER = { adminId: 'a1', email: 'owner@shop.test', role: 'super_admin', scopes: ['controls:read'] }
const ID = '33333333-3333-4333-8333-333333333333'
const JOB = { id: ID, operation: 'set_featured', target: 'brands', status: 'running', total: 40, processed: 12, failed_count: 1, failures: [{ id: 'b9', name: 'Old', reason: 'locked' }] }
const get = (id = ID) => GET(new NextRequest(`http://localhost/api/admin/controls/jobs/${id}`), { params: Promise.resolve({ id }) })

beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(authenticateAdmin).mockResolvedValue(OWNER as any)
})

describe('GET /api/admin/controls/jobs/[id]', () => {
  it('shows a job to the store owner only', async () => {
    vi.mocked(authenticateAdmin).mockResolvedValue(null as any)
    expect((await get()).status).toBe(401)
    vi.mocked(authenticateAdmin).mockResolvedValue({ ...OWNER, role: 'admin' } as any)
    expect((await get()).status).toBe(403)
    expect(queryOne).not.toHaveBeenCalled()
  })

  it('answers 404 for an id that is not one or a job that is gone', async () => {
    const bad = await get('../../etc')
    expect([bad.status, (await bad.json()).error]).toEqual([404, core.api.controls.jobNotFound])
    expect(queryOne).not.toHaveBeenCalled()
    vi.mocked(queryOne).mockResolvedValue(null)
    expect((await get()).status).toBe(404)
  })

  it('returns the progress of a running job', async () => {
    vi.mocked(queryOne).mockResolvedValue({ ...JOB, stalled: false } as any)
    expect(await (await get()).json()).toEqual({ job: JOB })
    expect(vi.mocked(queryOne).mock.calls[0][1]).toEqual([ID])
    expect(afterResponse).not.toHaveBeenCalled()
  })

  it('picks up a job nobody works on since a restart', async () => {
    vi.mocked(queryOne).mockResolvedValue({ ...JOB, status: 'queued', stalled: true } as any)
    expect(await (await get()).json()).toEqual({ job: { ...JOB, status: 'queued' } })
    expect(afterResponse).toHaveBeenCalledTimes(1)
    await vi.mocked(afterResponse).mock.calls[0][0]()
    expect(runTick).toHaveBeenCalledWith(4 * 60_000)
  })
})
