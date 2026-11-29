import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest } from 'next/server'

const h = vi.hoisted(() => ({ session: null as any, factors: { passkeys: 1, totp: true } as any }))
vi.mock('@/lib/shared/db', () => ({ query: vi.fn(), queryMany: vi.fn(), queryOne: vi.fn(async () => h.factors) }))
vi.mock('@/lib/controller-auth/sessions', async () => {
  const actual = await vi.importActual<typeof import('@/lib/controller-auth/sessions')>('@/lib/controller-auth/sessions')
  return { ...actual, resolveControllerSession: vi.fn(async () => h.session) }
})

import { controllerStepUpVerdict, requireController, stepUpMethodsFor } from '@/lib/controller-auth/gate'
import { controllerApiVerdict, controllerLoginUrl } from '@/lib/auth/controller-access'

const fresh = () => new Date().toISOString()
const member = (over: Record<string, unknown> = {}) => ({ sid: 'x', sessionId: 's1', userId: 'u1', email: 'u@x.test', name: null, role: 'developer', methods: [], stepUpAt: null, certCN: null, createdAt: fresh(), expiresAt: fresh(), deadlineAt: fresh(), ...over })
const req = (path: string, method = 'GET') => new NextRequest(`http://controller.localhost${path}`, { method, headers: { host: 'controller.localhost' } })

beforeEach(() => {
  h.session = null
  h.factors = { passkeys: 1, totp: true }
})

describe('controller API gate', () => {
  it('takes only controller members, within their role', () => {
    expect(controllerApiVerdict(null, '/api/admin/ecom/customers', 'GET')).toMatchObject({ status: 401 })
    expect(controllerApiVerdict({ kind: 'service_account' }, '/api/admin/ecom/customers', 'GET')).toMatchObject({ status: 401 })
    expect(controllerApiVerdict({ kind: 'session' }, '/api/admin/ecom/customers', 'GET')).toMatchObject({ status: 401, reason: 'controller:credential' })
    const dev = { kind: 'session', controller: { role: 'developer' } as any }
    expect(controllerApiVerdict(dev, '/api/admin/ecom/customers/overview', 'GET')).toBeNull()
    expect(controllerApiVerdict(dev, '/api/admin/ecom/customers/x/provision', 'POST')).toMatchObject({ status: 403, reason: 'controller:scope:tenants:write' })
    expect(controllerApiVerdict(dev, '/api/controller/team/members', 'GET')).toMatchObject({ status: 403 })
  })

  it('holds a member to their custom scopes, not their role', () => {
    const c = (scopes: string[] | null) => ({ kind: 'session', controller: { role: 'developer', scopes } as any })
    expect(controllerApiVerdict(c(['billing:read']), '/api/admin/ecom/billing/x', 'GET')).toBeNull()
    expect(controllerApiVerdict(c(['billing:read']), '/api/admin/ecom/customers/overview', 'GET')).toMatchObject({ status: 403, reason: 'controller:scope:tenants:read' })
    expect(controllerApiVerdict(c(null), '/api/admin/ecom/customers/overview', 'GET')).toBeNull()
  })

  it('asks for a step-up before any change older than 15 minutes', async () => {
    expect(await controllerStepUpVerdict({ userId: 'u1', stepUpAt: null }, 'GET', 'controller.localhost')).toBeNull()
    expect(await controllerStepUpVerdict({ userId: 'u1', stepUpAt: fresh() }, 'POST', 'controller.localhost')).toBeNull()
    expect(await controllerStepUpVerdict({ userId: 'u1', stepUpAt: null }, 'PATCH', 'controller.localhost')).toEqual({
      status: 403,
      body: expect.objectContaining({ step_up_required: true, methods: ['passkey', 'totp'] }),
    })
    h.factors = { passkeys: 0, totp: true }
    expect(await stepUpMethodsFor('u1', 'controller.localhost:3000')).toEqual(['totp'])
  })

  it('requireController: signed in, scoped, stepped up', async () => {
    expect((await requireController(req('/api/controller/team/members'), 'team:read')) as any).toHaveProperty('status', 401)
    h.session = member()
    expect(((await requireController(req('/api/controller/team/members'), 'team:read')) as any).status).toBe(403)
    expect(await requireController(req('/api/controller/profile'), null)).toMatchObject({ userId: 'u1' })
    h.session = member({ role: 'manager' })
    expect(((await requireController(req('/api/controller/team/members', 'POST'), 'team:write')) as any).status).toBe(403)
    h.session = member({ role: 'manager', stepUpAt: fresh() })
    expect(await requireController(req('/api/controller/team/members', 'POST'), 'team:write')).toMatchObject({ role: 'manager' })
    // No scope given: the path decides.
    h.session = member({ role: 'viewer' })
    expect(((await requireController(req('/api/controller/team/members'))) as any).status).toBe(403)
  })

  it('builds a safe login link', () => {
    expect(controllerLoginUrl('/team?tab=grants')).toBe('/login?next=%2Fteam%3Ftab%3Dgrants')
    expect(controllerLoginUrl('//evil.test')).toBe('/login')
  })
})
