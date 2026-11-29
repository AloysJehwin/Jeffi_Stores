import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest, NextResponse } from 'next/server'

vi.mock('server-only', () => ({}))
const gate = vi.hoisted(() => ({ requireController: vi.fn<(...a: any[]) => any>() }))
vi.mock('@/lib/controller-auth/gate', () => gate)
const page = vi.hoisted(() => ({ controllerPageScope: vi.fn<(...a: any[]) => any>() }))
vi.mock('@/lib/controller-auth/page', () => page)

import { infrastructurePageActor, requireInfrastructure } from '@controller/lib/infrastructure/access'

const SESSION = { userId: 'u1', email: 'owner@jeffi.test', role: 'administrator', sessionId: 's1' }
const call = (method = 'POST') => new NextRequest('http://localhost/api/x', { method })

describe('requireInfrastructure', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    gate.requireController.mockResolvedValue(SESSION)
  })

  it('asks the controller gate for infrastructure:write on a write and :read on a read', async () => {
    const req = call('POST')
    await requireInfrastructure(req, 'write')
    expect(gate.requireController).toHaveBeenLastCalledWith(req, 'infrastructure:write')
    await requireInfrastructure(req, 'read')
    expect(gate.requireController).toHaveBeenLastCalledWith(req, 'infrastructure:read')
  })

  it('passes the gate refusals (sign-in, role, step-up) through unchanged', async () => {
    const step = NextResponse.json({ error: 'Confirm it’s you to continue.', step_up_required: true, methods: ['passkey'] }, { status: 403 })
    gate.requireController.mockResolvedValue(step)
    const res = (await requireInfrastructure(call(), 'write')) as Response
    expect(res).toBe(step)
    expect(res.status).toBe(403)
  })

  it('returns the controller member as the actor', async () => {
    expect(await requireInfrastructure(call(), 'write')).toEqual({ id: 'u1', email: 'owner@jeffi.test' })
  })
})

describe('infrastructurePageActor', () => {
  beforeEach(() => page.controllerPageScope.mockReset())

  it('returns the member when their role holds infrastructure:read', async () => {
    page.controllerPageScope.mockResolvedValue(SESSION)
    expect(await infrastructurePageActor()).toEqual({ id: 'u1', email: 'owner@jeffi.test' })
    expect(page.controllerPageScope).toHaveBeenCalledWith('infrastructure:read')
  })

  it('is null without a controller session or the scope', async () => {
    page.controllerPageScope.mockResolvedValue(null)
    expect(await infrastructurePageActor()).toBeNull()
  })
})
