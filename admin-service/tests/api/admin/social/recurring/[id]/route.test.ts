import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest, NextResponse } from 'next/server'

vi.mock('@/lib/auth/jwt', () => ({ requireAdminScope: vi.fn() }))
vi.mock('@/lib/auth/scopes', () => ({ hasScope: vi.fn() }))
vi.mock('@/lib/channels/route', () => ({ readJson: vi.fn() }))
vi.mock('@/lib/social/owner', () => ({ socialOwner: vi.fn() }))
vi.mock('@/lib/social/recurring', async () => {
  const { z } = await import('zod')
  return {
    RecurringSchema: z.object({ name: z.string().min(1), requireApproval: z.boolean().optional() }),
    StatusSchema: z.object({ status: z.enum(['active', 'paused']) }),
    deleteRecurring: vi.fn(),
    saveRecurring: vi.fn(),
    setRecurringStatus: vi.fn(),
  }
})

import { PATCH, DELETE } from '@admin/app/api/(admin)/admin/social/recurring/[id]/route'
import { requireAdminScope } from '@/lib/auth/jwt'
import { hasScope } from '@/lib/auth/scopes'
import { readJson } from '@/lib/channels/route'
import { socialOwner } from '@/lib/social/owner'
import { deleteRecurring, saveRecurring, setRecurringStatus } from '@/lib/social/recurring'

const req = (method: string) => new NextRequest('http://localhost/api/admin/social/recurring/r1', { method })
const ctx = { params: Promise.resolve({ id: 'r1' }) }

beforeEach(() => {
  vi.resetAllMocks()
  vi.mocked(requireAdminScope).mockResolvedValue({ adminId: 'a1', role: '', scopes: [] } as any)
  vi.mocked(socialOwner).mockResolvedValue('t1')
})

describe('PATCH /api/admin/social/recurring/[id]', () => {
  it('passes a refusal through', async () => {
    vi.mocked(requireAdminScope).mockResolvedValueOnce(NextResponse.json({ error: 'no' }, { status: 401 }))
    expect((await PATCH(req('PATCH'), ctx)).status).toBe(401)
  })

  it('a lone status pauses the rule', async () => {
    vi.mocked(readJson).mockResolvedValue({ status: 'paused' })
    vi.mocked(setRecurringStatus).mockResolvedValue({ id: 'r1', status: 'paused' } as any)
    const res = await PATCH(req('PATCH'), ctx)
    expect(await res.json()).toEqual({ rule: { id: 'r1', status: 'paused' } })
    expect(setRecurringStatus).toHaveBeenCalledWith('t1', 'r1', 'paused')
    expect(saveRecurring).not.toHaveBeenCalled()
  })

  it('400 for a status that is not allowed, 404 when the rule is gone', async () => {
    vi.mocked(readJson).mockResolvedValue({ status: 'ended' })
    expect((await PATCH(req('PATCH'), ctx)).status).toBe(400)
    vi.mocked(readJson).mockResolvedValue({ status: 'active' })
    vi.mocked(setRecurringStatus).mockResolvedValue(null)
    expect((await PATCH(req('PATCH'), ctx)).status).toBe(404)
  })

  it('a full body replaces the rule', async () => {
    vi.mocked(readJson).mockResolvedValue({ name: 'Tip', requireApproval: false })
    vi.mocked(hasScope).mockReturnValue(false)
    vi.mocked(saveRecurring).mockResolvedValue({ id: 'r1' } as any)
    expect((await PATCH(req('PATCH'), ctx)).status).toBe(200)
    expect(saveRecurring).toHaveBeenCalledWith('t1', { name: 'Tip', requireApproval: true }, { id: 'r1' })
  })

  it('400 for an invalid body and 404 when the save finds no rule', async () => {
    vi.mocked(readJson).mockResolvedValue({ name: '' })
    expect((await PATCH(req('PATCH'), ctx)).status).toBe(400)
    vi.mocked(readJson).mockResolvedValue({ name: 'Tip' })
    vi.mocked(saveRecurring).mockResolvedValue(null)
    expect((await PATCH(req('PATCH'), ctx)).status).toBe(404)
  })
})

describe('DELETE /api/admin/social/recurring/[id]', () => {
  it('deletes the rule, or 404s', async () => {
    vi.mocked(deleteRecurring).mockResolvedValueOnce(true)
    expect(await (await DELETE(req('DELETE'), ctx)).json()).toEqual({ ok: true })
    expect(deleteRecurring).toHaveBeenCalledWith('t1', 'r1')
    vi.mocked(deleteRecurring).mockResolvedValueOnce(false)
    expect((await DELETE(req('DELETE'), ctx)).status).toBe(404)
  })
})
