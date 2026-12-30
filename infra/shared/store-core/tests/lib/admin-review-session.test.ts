import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

const mockQueryOne = vi.fn()
vi.mock('@/lib/shared/db', () => ({
  queryOne: (...args: unknown[]) => mockQueryOne(...args),
  query: vi.fn().mockResolvedValue({ rowCount: 1 }),
  queryMany: vi.fn(),
}))
vi.mock('@/lib/auth/plan-gate', () => ({
  getTenantPlan: vi.fn(async () => ({ scopes: new Set(['social:read', 'customers:read']) })),
}))

import { resolveSession } from '@/lib/auth/auth-sessions'

const SID = '11111111-1111-4111-8111-111111111111'
const row = (over: Record<string, unknown> = {}) => ({
  id: SID,
  principal_type: 'admin',
  principal_id: '22222222-2222-4222-8222-222222222222',
  revoked_at: null,
  expires_at: new Date(Date.now() + 3600_000).toISOString(),
  last_seen_at: new Date().toISOString(),
  role: 'moderator',
  scopes: ['social:read', 'customers:read'],
  approval_status: 'review',
  tenant_id: null,
  email: 'reviewer@example.com',
  ...over,
})

describe('resolveSession on a review session', () => {
  beforeEach(() => {
    vi.stubEnv('ADMIN_REVIEW_LOGIN_EMAIL', 'reviewer@example.com')
    vi.stubEnv('ADMIN_REVIEW_LOGIN_CODE', '111111')
    vi.stubEnv('SERVICE_TENANT_SLUG', '')
    mockQueryOne.mockResolvedValue(row())
  })
  afterEach(() => vi.unstubAllEnvs())

  it('marks it and drops every scope outside the review set', async () => {
    const s = await resolveSession(SID)
    expect(s?.review).toBe(true)
    expect(s?.scopes).toEqual(['social:read'])
    expect(s?.lockedScopes).toEqual([])
  })

  it('ends when the sign-in is switched off', async () => {
    vi.stubEnv('ADMIN_REVIEW_LOGIN_CODE', '')
    expect(await resolveSession(SID)).toBeNull()
  })

  it.each([{ role: 'admin' }, { email: 'other@example.com' }])('ends when the account no longer matches (%o)', async over => {
    mockQueryOne.mockResolvedValue(row(over))
    expect(await resolveSession(SID)).toBeNull()
  })

  it('leaves an ordinary session of the same account alone', async () => {
    mockQueryOne.mockResolvedValue(row({ approval_status: null }))
    const s = await resolveSession(SID)
    expect(s?.review).toBeUndefined()
    expect(s?.scopes).toEqual(['social:read', 'customers:read'])
  })
})
