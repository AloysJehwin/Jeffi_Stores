import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest } from 'next/server'

vi.mock('server-only', () => ({}))
const resolveAdminPrincipal = vi.hoisted(() => vi.fn())
const controllerSessionVerdict = vi.hoisted(() => vi.fn())
vi.mock('@/lib/auth/admin-principal', () => ({ resolveAdminPrincipal: (...a: unknown[]) => resolveAdminPrincipal(...a) }))
const getAdminSession = vi.hoisted(() => vi.fn())
vi.mock('@/lib/auth/admin-auth', () => ({ getAdminSession: (...a: unknown[]) => getAdminSession(...a) }))
vi.mock('@/lib/auth/controller-session', () => ({ controllerSessionVerdict: (...a: unknown[]) => controllerSessionVerdict(...a) }))

import { infrastructureScopeRefusal, infrastructurePageRefusal, infrastructurePageActor, requireInfrastructure } from '@controller/lib/infrastructure/access'

const OWNER = { kind: 'session', role: 'administrator', email: 'owner@jeffi.test', tenantId: null, adminId: 'a1', sessionId: 's1', scopes: [] } as any
const call = (method = 'POST') => new NextRequest('http://localhost/api/x', { method })

describe('requireInfrastructure', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    process.env.CONTROLLER_OWNER_EMAILS = 'owner@jeffi.test'
    resolveAdminPrincipal.mockResolvedValue(OWNER)
    controllerSessionVerdict.mockResolvedValue(null)
  })

  it('401s without a principal', async () => {
    resolveAdminPrincipal.mockResolvedValue(null)
    const res = (await requireInfrastructure(call(), 'read')) as Response
    expect(res.status).toBe(401)
    expect(controllerSessionVerdict).not.toHaveBeenCalled()
  })

  it('403s a non-owner email and a tenant-scoped principal', async () => {
    resolveAdminPrincipal.mockResolvedValue({ ...OWNER, email: 'other@jeffi.test' })
    const a = (await requireInfrastructure(call(), 'read')) as Response
    expect(a.status).toBe(403)
    expect(await a.json()).toEqual({ error: 'Not available on the controller' })
    resolveAdminPrincipal.mockResolvedValue({ ...OWNER, tenantId: '11111111-1111-1111-1111-111111111111' })
    expect(((await requireInfrastructure(call(), 'read')) as Response).status).toBe(403)
    expect(controllerSessionVerdict).not.toHaveBeenCalled()
  })

  it('401s a token principal', async () => {
    resolveAdminPrincipal.mockResolvedValue({ ...OWNER, kind: 'cli' })
    expect(((await requireInfrastructure(call(), 'read')) as Response).status).toBe(401)
  })

  it('passes a write through the controller session check as POST and returns its step-up body', async () => {
    const body = { error: 'Confirm it’s you to continue.', step_up_required: true, methods: ['passkey'] }
    controllerSessionVerdict.mockResolvedValue({ status: 403, body })
    const res = (await requireInfrastructure(call('POST'), 'write')) as Response
    expect(controllerSessionVerdict).toHaveBeenCalledWith(OWNER, 'POST')
    expect(res.status).toBe(403)
    expect(await res.json()).toEqual(body)
  })

  it('checks a read as GET whatever the request method', async () => {
    await requireInfrastructure(call('POST'), 'read')
    expect(controllerSessionVerdict).toHaveBeenCalledWith(OWNER, 'GET')
  })

  it('returns the actor (id and email), not the principal, when everything passes', async () => {
    expect(await requireInfrastructure(call(), 'write')).toEqual({ id: 'a1', email: 'owner@jeffi.test' })
    resolveAdminPrincipal.mockResolvedValue({ ...OWNER, email: undefined })
    resolveAdminPrincipal.mockResolvedValue({ ...OWNER, email: null })
    controllerSessionVerdict.mockResolvedValue(null)
  })

  it('passes a refused controller session through', async () => {
    controllerSessionVerdict.mockResolvedValue({ status: 401, body: { error: 'Sign in to the controller.' } })
    const res = (await requireInfrastructure(call('GET'), 'read')) as Response
    expect(res.status).toBe(401)
  })
})

describe('infrastructurePageRefusal / infrastructureScopeRefusal', () => {
  beforeEach(() => {
    process.env.CONTROLLER_OWNER_EMAILS = 'owner@jeffi.test'
  })

  it('allows the owner and prefixes the reason otherwise', () => {
    expect(infrastructurePageRefusal(OWNER)).toBeNull()
    expect(infrastructurePageRefusal(null)).toBe('controller:credential')
    expect(infrastructurePageRefusal({ ...OWNER, email: 'x@y.test' })).toBe('controller:not_owner')
    expect(infrastructurePageRefusal({ ...OWNER, tenantId: '11111111-1111-1111-1111-111111111111' })).toBe('controller:tenant_scoped')
    expect(infrastructurePageRefusal({ ...OWNER, role: 'super_admin' })).toBe('controller:not_administrator')
  })

  it('has no scope restriction yet', () => {
    expect(infrastructureScopeRefusal(OWNER, 'read')).toBeNull()
    expect(infrastructureScopeRefusal(OWNER, 'write')).toBeNull()
  })
})

describe('infrastructurePageActor', () => {
  const SESSION = { adminId: 'a1', email: 'owner@jeffi.test', role: 'administrator', tenantId: null, scopes: [] }
  beforeEach(() => {
    process.env.CONTROLLER_OWNER_EMAILS = 'owner@jeffi.test'
    getAdminSession.mockReset()
  })

  it('returns the actor for an owner session', async () => {
    getAdminSession.mockResolvedValue(SESSION)
    expect(await infrastructurePageActor()).toEqual({ id: 'a1', email: 'owner@jeffi.test' })
  })

  it('is null without a session or when the page refuses the caller', async () => {
    getAdminSession.mockResolvedValue(null)
    expect(await infrastructurePageActor()).toBeNull()
    getAdminSession.mockResolvedValue({ ...SESSION, email: 'other@jeffi.test' })
    expect(await infrastructurePageActor()).toBeNull()
    getAdminSession.mockResolvedValue({ ...SESSION, role: 'super_admin' })
    expect(await infrastructurePageActor()).toBeNull()
  })
})
