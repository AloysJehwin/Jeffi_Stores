import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest, NextResponse } from 'next/server'

// ── Mocks (before imports) ────────────────────────────────────────────────────

vi.mock('@/lib/auth/jwt', () => ({ authenticateAdmin: vi.fn(), requireAdminScope: vi.fn() }))
vi.mock('@/lib/auth/scopes', () => ({ hasScope: vi.fn() }))
vi.mock('@/lib/shared/db', () => ({ queryMany: vi.fn(), queryOne: vi.fn(), query: vi.fn() }))
vi.mock('@/lib/tasks/issues', () => ({ createIssue: vi.fn() }))

// ── Imports ───────────────────────────────────────────────────────────────────

import { GET, POST } from '@admin/app/api/(admin)/admin/tasks/route'
import { authenticateAdmin, requireAdminScope } from '@/lib/auth/jwt'
import { createIssue } from '@/lib/tasks/issues'
import { TaskError } from '@/lib/tasks/errors'
import { hasScope } from '@/lib/auth/scopes'
import { queryMany, queryOne } from '@/lib/shared/db'

const mockAuth = vi.mocked(authenticateAdmin)
const mockHasScope = vi.mocked(hasScope)
const mockQueryMany = vi.mocked(queryMany)
const mockQueryOne = vi.mocked(queryOne)

// ── Helpers ───────────────────────────────────────────────────────────────────

const admin = { adminId: 'admin-1', username: 'testadmin', role: 'super_admin', scopes: ['customers'] }

function makeGet(params: Record<string, string> = {}) {
  const url = new URL('http://localhost/api/admin/tasks')
  Object.entries(params).forEach(([k, v]) => url.searchParams.set(k, v))
  const req = new NextRequest(url)
  // nextUrl.searchParams is needed by the route
  return req
}

const sampleTasks = [
  { id: 't1', title: 'Follow up', status: 'pending', priority: 'high', customer_email: 'c@example.com' },
]

// ── Tests ─────────────────────────────────────────────────────────────────────

describe('GET /api/admin/tasks', () => {
  beforeEach(() => vi.clearAllMocks())

  it('returns 401 when not authenticated', async () => {
    mockAuth.mockResolvedValue(null)
    const res = await GET(makeGet())
    expect(res.status).toBe(401)
    expect((await res.json()).error).toMatch(/unauthorized/i)
  })

  it('returns 403 when scope missing', async () => {
    mockAuth.mockResolvedValue(admin)
    mockHasScope.mockReturnValue(false)
    const res = await GET(makeGet())
    expect(res.status).toBe(403)
    expect((await res.json()).error).toMatch(/insufficient/i)
  })

  it('reads the tasks table and adds the issue fields', async () => {
    mockAuth.mockResolvedValue(admin)
    mockHasScope.mockReturnValue(true)
    mockQueryOne.mockResolvedValue({ total: '0' })
    mockQueryMany.mockResolvedValue([])

    await GET(makeGet())
    expect(mockQueryOne.mock.calls[0][0]).toContain('FROM tasks ct')
    const listSql = mockQueryMany.mock.calls[0][0] as string
    expect(listSql).toContain('FROM tasks ct')
    expect(listSql).toContain('AS key')
    expect(listSql).toContain('"statusCategory"')
    expect(listSql).toContain('"projectId"')
    expect(listSql).toContain(`to_char(ct.due_date, 'YYYY-MM-DD') AS "dueDate"`)
    expect(listSql).toContain('LEFT JOIN task_sprints sp ON sp.id = ct.sprint_id')
    expect(listSql).toContain('"updatedAt"')
    expect(listSql).not.toContain('customer_tasks')
  })

  it('search also matches the issue key', async () => {
    mockAuth.mockResolvedValue(admin)
    mockHasScope.mockReturnValue(true)
    mockQueryOne.mockResolvedValue({ total: '0' })
    mockQueryMany.mockResolvedValue([])

    await GET(makeGet({ search: 'OPS-4' }))
    expect(mockQueryOne.mock.calls[0][0]).toContain('task_projects')
  })

  it('returns tasks list with default filters', async () => {
    mockAuth.mockResolvedValue(admin)
    mockHasScope.mockReturnValue(true)
    mockQueryOne.mockResolvedValue({ total: '1' })
    mockQueryMany.mockResolvedValue(sampleTasks as any)

    const res = await GET(makeGet())
    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body.tasks).toHaveLength(1)
    expect(body.total).toBe(1)
    expect(body.page).toBe(1)
    expect(body.pageSize).toBe(25)
  })

  it('filters by scope=mine (uses admin.adminId)', async () => {
    mockAuth.mockResolvedValue(admin)
    mockHasScope.mockReturnValue(true)
    mockQueryOne.mockResolvedValue({ total: '1' })
    mockQueryMany.mockResolvedValue(sampleTasks as any)

    await GET(makeGet({ scope: 'mine' }))
    const countSql = mockQueryOne.mock.calls[0][0] as string
    expect(countSql).toContain('assigned_to')
    const vals = mockQueryOne.mock.calls[0][1] as any[]
    expect(vals).toContain('admin-1')
  })

  it('filters by scope=unassigned', async () => {
    mockAuth.mockResolvedValue(admin)
    mockHasScope.mockReturnValue(true)
    mockQueryOne.mockResolvedValue({ total: '0' })
    mockQueryMany.mockResolvedValue([])

    await GET(makeGet({ scope: 'unassigned' }))
    const countSql = mockQueryOne.mock.calls[0][0] as string
    expect(countSql).toContain('IS NULL')
  })

  it('filters by status=open (pending+in_progress)', async () => {
    mockAuth.mockResolvedValue(admin)
    mockHasScope.mockReturnValue(true)
    mockQueryOne.mockResolvedValue({ total: '2' })
    mockQueryMany.mockResolvedValue([])

    await GET(makeGet({ status: 'open' }))
    const countSql = mockQueryOne.mock.calls[0][0] as string
    expect(countSql).toContain("'pending', 'in_progress'")
  })

  it('filters by status=completed', async () => {
    mockAuth.mockResolvedValue(admin)
    mockHasScope.mockReturnValue(true)
    mockQueryOne.mockResolvedValue({ total: '2' })
    mockQueryMany.mockResolvedValue([])

    await GET(makeGet({ status: 'completed' }))
    const countSql = mockQueryOne.mock.calls[0][0] as string
    expect(countSql).toContain("'completed'")
    expect(countSql).toContain('30 days')
  })

  it('filters by status=overdue', async () => {
    mockAuth.mockResolvedValue(admin)
    mockHasScope.mockReturnValue(true)
    mockQueryOne.mockResolvedValue({ total: '0' })
    mockQueryMany.mockResolvedValue([])

    await GET(makeGet({ status: 'overdue' }))
    const countSql = mockQueryOne.mock.calls[0][0] as string
    expect(countSql).toContain('due_date < (now() AT TIME ZONE (SELECT public.store_tz()))::date')
  })

  it('filters by priority when not all', async () => {
    mockAuth.mockResolvedValue(admin)
    mockHasScope.mockReturnValue(true)
    mockQueryOne.mockResolvedValue({ total: '1' })
    mockQueryMany.mockResolvedValue([])

    await GET(makeGet({ priority: 'urgent' }))
    const countSql = mockQueryOne.mock.calls[0][0] as string
    expect(countSql).toContain('priority')
    const vals = mockQueryOne.mock.calls[0][1] as any[]
    expect(vals).toContain('urgent')
  })

  it('filters by segment=orders uses KIND_SEGMENTS', async () => {
    mockAuth.mockResolvedValue(admin)
    mockHasScope.mockReturnValue(true)
    mockQueryOne.mockResolvedValue({ total: '3' })
    mockQueryMany.mockResolvedValue([])

    await GET(makeGet({ segment: 'orders' }))
    const countSql = mockQueryOne.mock.calls[0][0] as string
    expect(countSql).toContain('source_kind')
    const vals = mockQueryOne.mock.calls[0][1] as any[]
    // The kinds array for 'orders' should be passed
    expect(vals.some(v => Array.isArray(v))).toBe(true)
  })

  it('filters by segment=manual', async () => {
    mockAuth.mockResolvedValue(admin)
    mockHasScope.mockReturnValue(true)
    mockQueryOne.mockResolvedValue({ total: '1' })
    mockQueryMany.mockResolvedValue([])

    await GET(makeGet({ segment: 'manual' }))
    const countSql = mockQueryOne.mock.calls[0][0] as string
    expect(countSql).toContain('auto_created = false')
  })

  it('applies search filter to title and customer fields', async () => {
    mockAuth.mockResolvedValue(admin)
    mockHasScope.mockReturnValue(true)
    mockQueryOne.mockResolvedValue({ total: '0' })
    mockQueryMany.mockResolvedValue([])

    await GET(makeGet({ search: 'john' }))
    const countSql = mockQueryOne.mock.calls[0][0] as string
    expect(countSql).toContain('ILIKE')
    const vals = mockQueryOne.mock.calls[0][1] as any[]
    expect(vals.some(v => typeof v === 'string' && v.includes('john'))).toBe(true)
  })

  it('returns correct pagination metadata', async () => {
    mockAuth.mockResolvedValue(admin)
    mockHasScope.mockReturnValue(true)
    mockQueryOne.mockResolvedValue({ total: '75' })
    mockQueryMany.mockResolvedValue([])

    const res = await GET(makeGet({ page: '2' }))
    const body = await res.json()
    expect(body.page).toBe(2)
    expect(body.pageSize).toBe(25)
    expect(body.totalPages).toBe(3) // ceil(75/25)
  })

  it('uses no WHERE clause when no filters applied (scope=all status=all)', async () => {
    mockAuth.mockResolvedValue(admin)
    mockHasScope.mockReturnValue(true)
    mockQueryOne.mockResolvedValue({ total: '10' })
    mockQueryMany.mockResolvedValue([])

    await GET(makeGet({ scope: 'all', status: 'all', priority: 'all', segment: 'all' }))
    const countSql = mockQueryOne.mock.calls[0][0] as string
    // No WHERE conditions appended
    expect(countSql).not.toContain('WHERE')
  })
})

describe('POST /api/admin/tasks', () => {
  const U = '11111111-1111-4111-8111-111111111111'
  const writer = { adminId: U, role: 'admin', scopes: ['tasks:write'] }
  const post = (body: unknown) =>
    new NextRequest('http://localhost/api/admin/tasks', { method: 'POST', body: typeof body === 'string' ? body : JSON.stringify(body) })

  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(requireAdminScope).mockResolvedValue(writer as any)
  })

  it('relays 401 and 403 and needs tasks:write', async () => {
    vi.mocked(requireAdminScope).mockResolvedValue(NextResponse.json({ error: 'no' }, { status: 401 }))
    expect((await POST(post({ title: 'x' }))).status).toBe(401)
    vi.mocked(requireAdminScope).mockResolvedValue(NextResponse.json({ error: 'no' }, { status: 403 }))
    expect((await POST(post({ title: 'x' }))).status).toBe(403)
    expect(requireAdminScope).toHaveBeenCalledWith(expect.anything(), 'tasks:write')
    expect(createIssue).not.toHaveBeenCalled()
  })

  it('400s without a title or with a bad field', async () => {
    expect((await POST(post({ priority: 'high' }))).status).toBe(400)
    expect((await POST(post({ title: '  ' }))).status).toBe(400)
    expect((await POST(post({ title: 'x', type: 'saga' }))).status).toBe(400)
    expect((await POST(post({ title: 'x', records: [{ kind: 'order', id: 'nope' }] }))).status).toBe(400)
    expect((await POST(post('nope'))).status).toBe(400)
    expect(createIssue).not.toHaveBeenCalled()
  })

  it('creates the issue as the caller', async () => {
    vi.mocked(createIssue).mockResolvedValue({ id: U, key: 'OPS-7' } as any)
    const body = { title: ' Refund the order ', type: 'bug', priority: 'high', records: [{ kind: 'order', id: U }] }
    const res = await POST(post(body))
    expect(res.status).toBe(201)
    expect(await res.json()).toEqual({ issue: { id: U, key: 'OPS-7' } })
    expect(createIssue).toHaveBeenCalledWith(U, { ...body, title: 'Refund the order' }, { id: U, role: 'admin', scopes: ['tasks:write'] })
  })

  it('relays a record the caller cannot read as 403', async () => {
    vi.mocked(createIssue).mockRejectedValueOnce(new TaskError(403, 'recordForbidden'))
    expect((await POST(post({ title: 'x', records: [{ kind: 'invoice', id: U }] }))).status).toBe(403)
  })
})
