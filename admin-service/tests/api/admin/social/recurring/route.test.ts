import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest, NextResponse } from 'next/server'

vi.mock('@/lib/auth/jwt', () => ({ requireAdminScope: vi.fn() }))
vi.mock('@/lib/auth/scopes', () => ({ hasScope: vi.fn() }))
vi.mock('@/lib/channels/route', () => ({ readJson: vi.fn() }))
vi.mock('@/lib/social/owner', () => ({ socialOwner: vi.fn() }))
vi.mock('@/lib/social/recurring', async () => {
  const { z } = await import('zod')
  return { RecurringSchema: z.object({ name: z.string().min(1, 'post'), requireApproval: z.boolean().optional() }), listRecurring: vi.fn(), saveRecurring: vi.fn() }
})

import { GET, POST } from '@admin/app/api/(admin)/admin/social/recurring/route'
import { requireAdminScope } from '@/lib/auth/jwt'
import { hasScope } from '@/lib/auth/scopes'
import { readJson } from '@/lib/channels/route'
import { socialOwner } from '@/lib/social/owner'
import { listRecurring, saveRecurring } from '@/lib/social/recurring'

const req = (method: string) => new NextRequest('http://localhost/api/admin/social/recurring', { method })
const admin = { adminId: 'a1', email: 'a@x.in', role: '', scopes: ['social:write'] }

beforeEach(() => {
  vi.resetAllMocks()
  vi.mocked(requireAdminScope).mockResolvedValue(admin as any)
  vi.mocked(socialOwner).mockResolvedValue('t1')
})

describe('GET /api/admin/social/recurring', () => {
  it('passes a refusal through', async () => {
    vi.mocked(requireAdminScope).mockResolvedValueOnce(NextResponse.json({ error: 'no' }, { status: 403 }))
    expect((await GET(req('GET'))).status).toBe(403)
  })

  it('lists the owner\'s rules', async () => {
    vi.mocked(listRecurring).mockResolvedValue([{ id: 'r1' }] as any)
    expect(await (await GET(req('GET'))).json()).toEqual({ rules: [{ id: 'r1' }] })
    expect(requireAdminScope).toHaveBeenCalledWith(expect.anything(), 'social:read')
    expect(listRecurring).toHaveBeenCalledWith('t1')
  })
})

describe('POST /api/admin/social/recurring', () => {
  it('400 with the generic message for a malformed body', async () => {
    vi.mocked(readJson).mockResolvedValue(null)
    const res = await POST(req('POST'))
    expect(res.status).toBe(400)
    expect((await res.json()).error).toBe('Check the recurring post\'s settings.')
    expect(saveRecurring).not.toHaveBeenCalled()
  })

  it('400 with the specific message when the issue names one', async () => {
    vi.mocked(readJson).mockResolvedValue({ name: '' })
    expect((await (await POST(req('POST'))).json()).error).toBe('Write a caption or add an image')
  })

  it('forces approval on when the admin cannot approve', async () => {
    vi.mocked(readJson).mockResolvedValue({ name: 'Tip', requireApproval: false })
    vi.mocked(hasScope).mockReturnValue(false)
    vi.mocked(saveRecurring).mockResolvedValue({ id: 'r1' } as any)
    expect(await (await POST(req('POST'))).json()).toEqual({ rule: { id: 'r1' } })
    expect(saveRecurring).toHaveBeenCalledWith('t1', { name: 'Tip', requireApproval: true }, { createdBy: 'a@x.in' })
  })

  it('keeps the choice when the admin can approve', async () => {
    vi.mocked(readJson).mockResolvedValue({ name: 'Tip', requireApproval: false })
    vi.mocked(hasScope).mockReturnValue(true)
    vi.mocked(saveRecurring).mockResolvedValue({ id: 'r1' } as any)
    await POST(req('POST'))
    expect(saveRecurring).toHaveBeenCalledWith('t1', { name: 'Tip', requireApproval: false }, expect.anything())
  })
})
