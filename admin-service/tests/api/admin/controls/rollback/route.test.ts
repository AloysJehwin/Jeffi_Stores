import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest } from 'next/server'

vi.mock('@/lib/auth/jwt', () => ({ authenticateAdmin: vi.fn() }))
vi.mock('@/lib/shared/db', () => ({ queryOne: vi.fn(), queryMany: vi.fn(), query: vi.fn(), withTransaction: vi.fn() }))
vi.mock('@/lib/shared/after-response', () => ({ afterResponse: vi.fn() }))
vi.mock('@admin/app/api/(admin)/admin/controls/jobs', () => ({
  ControlsBusyError: class ControlsBusyError extends Error {},
  JobStartError: class JobStartError extends Error {
    status: number
    constructor(message: string, status: number) {
      super(message)
      this.status = status
    }
  },
  startRollback: vi.fn(),
  runTick: vi.fn(),
  rollbackCheck: vi.fn(),
}))

import core from '../../../../../../infra/shared/i18n/messages/en/admin.core.json'
import { GET, POST } from '@admin/app/api/(admin)/admin/controls/rollback/route'
import { ControlsBusyError, JobStartError, rollbackCheck, runTick, startRollback } from '@admin/app/api/(admin)/admin/controls/jobs'
import { authenticateAdmin } from '@/lib/auth/jwt'
import { queryMany } from '@/lib/shared/db'
import { afterResponse } from '@/lib/shared/after-response'

const msg = core.api.controls
const OWNER = { adminId: 'a1', email: 'owner@shop.test', role: 'super_admin', scopes: ['controls:read', 'controls:write'] }
const LOG = '44444444-4444-4444-8444-444444444444'
const row = (n: number) => ({ id: `log-${n}`, operation: 'set_featured', target: 'products', status: 'done', counts: { products: 3 }, sample: [] })
const list = (query = '') => GET(new NextRequest(`http://localhost/api/admin/controls/rollback${query}`))
const rollback = (body: unknown) =>
  POST(new NextRequest('http://localhost/api/admin/controls/rollback', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }))

beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(authenticateAdmin).mockResolvedValue(OWNER as any)
  vi.mocked(queryMany).mockResolvedValue([row(1), row(2)] as any)
  vi.mocked(startRollback).mockResolvedValue({ id: 'job-9', total: 4 })
})

describe('GET /api/admin/controls/rollback?check= (before a rollback)', () => {
  it('says what the rollback would leave as it is, for the confirm box', async () => {
    vi.mocked(rollbackCheck).mockResolvedValue({ changed: 3, legacy: false })
    const res = await list(`?check=${LOG}`)
    expect([res.status, await res.json()]).toEqual([200, { changed: 3, legacy: false }])
    expect(rollbackCheck).toHaveBeenCalledWith(LOG)
    expect(queryMany).not.toHaveBeenCalled()
  })

  it('knows no entry it cannot find, nor a bad id', async () => {
    vi.mocked(rollbackCheck).mockResolvedValue(null)
    expect((await list(`?check=${LOG}`)).status).toBe(404)
    expect((await list('?check=nope')).status).toBe(404)
    expect(rollbackCheck).toHaveBeenCalledTimes(1)
  })
})

describe('GET /api/admin/controls/rollback (History)', () => {
  it('shows History to the store owner only', async () => {
    vi.mocked(authenticateAdmin).mockResolvedValue(null as any)
    expect((await list()).status).toBe(401)
    vi.mocked(authenticateAdmin).mockResolvedValue({ ...OWNER, role: 'admin' } as any)
    const res = await list()
    expect([res.status, (await res.json()).code]).toEqual([403, 'owner_only'])
    expect(queryMany).not.toHaveBeenCalled()
  })

  it('lists the latest 50 runs with their progress and counts, not their snapshots', async () => {
    expect(await (await list()).json()).toEqual({ logs: [row(1), row(2)] })
    const [sql, params] = vi.mocked(queryMany).mock.calls[0]
    expect(sql).toContain('l.status, l.value, l.total, l.processed, l.failed_count, l.failures, l.error, l.changed_count, l.changed_since')
    expect(sql).toContain('AS counts')
    expect(sql).toContain('AS sample')
    expect(sql).toContain('ORDER BY l.applied_at DESC, l.id LIMIT $1 OFFSET $2')
    expect(params).toEqual([50, 0])
  })

  it('pages the log and says whether more follow', async () => {
    vi.mocked(queryMany).mockResolvedValueOnce([row(1), row(2), row(3)] as any)
    expect(await (await list('?limit=2&offset=4')).json()).toEqual({ logs: [row(1), row(2)], hasMore: true })
    expect(vi.mocked(queryMany).mock.calls[0][1]).toEqual([3, 4])
    expect(await (await list('?limit=10')).json()).toEqual({ logs: [row(1), row(2)], hasMore: false })
  })

  it('keeps the page within bounds', async () => {
    await list('?limit=500&offset=-3')
    await list('?limit=abc')
    expect(vi.mocked(queryMany).mock.calls.map(c => c[1])).toEqual([[51, 0], [11, 0]])
  })
})

describe('POST /api/admin/controls/rollback', () => {
  it('lets nobody but the store owner roll back', async () => {
    vi.mocked(authenticateAdmin).mockResolvedValue({ ...OWNER, role: 'moderator' } as any)
    expect((await rollback({ log_id: LOG })).status).toBe(403)
    vi.mocked(authenticateAdmin).mockResolvedValue({ ...OWNER, scopes: ['controls:read'] } as any)
    expect((await rollback({ log_id: LOG })).status).toBe(403)
    expect(startRollback).not.toHaveBeenCalled()
  })

  it('asks for the entry to roll back', async () => {
    for (const body of [{}, { log_id: 7 }, { log_id: 'log-1' }]) {
      const res = await rollback(body)
      expect([res.status, (await res.json()).error]).toEqual([400, msg.logIdRequired])
    }
    expect(startRollback).not.toHaveBeenCalled()
  })

  it('queues the rollback as a job and starts on it right after answering', async () => {
    const res = await rollback({ log_id: LOG })
    expect(await res.json()).toEqual({ success: true, log_id: 'job-9', rollback_of: LOG, status: 'queued', total: 4 })
    expect(startRollback).toHaveBeenCalledWith(LOG, { email: 'owner@shop.test', adminId: 'a1' })
    await vi.mocked(afterResponse).mock.calls[0][0]()
    expect(runTick).toHaveBeenCalledWith(4 * 60_000)
  })

  it('passes on why an entry cannot be rolled back', async () => {
    vi.mocked(startRollback).mockRejectedValueOnce(new JobStartError(msg.jobs.notFinished, 409))
    const running = await rollback({ log_id: LOG })
    expect([running.status, (await running.json()).error]).toEqual([409, msg.jobs.notFinished])
    vi.mocked(startRollback).mockRejectedValueOnce(new JobStartError(msg.logNotFound, 404))
    expect((await rollback({ log_id: LOG })).status).toBe(404)
    expect(afterResponse).not.toHaveBeenCalled()
  })

  it('waits for the running change, and answers 500 when the rollback cannot be queued', async () => {
    vi.mocked(startRollback).mockRejectedValueOnce(new ControlsBusyError())
    const busy = await rollback({ log_id: LOG })
    expect([busy.status, await busy.json()]).toEqual([409, { error: msg.jobs.busy, code: 'busy' }])
    vi.mocked(startRollback).mockRejectedValueOnce(new Error(''))
    const broken = await rollback({ log_id: LOG })
    expect([broken.status, (await broken.json()).error]).toEqual([500, msg.rollbackFailed])
  })
})
