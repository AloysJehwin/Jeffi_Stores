/**
 * POST /api/support/presence — the support page's beat while no chat is open.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest } from 'next/server'

vi.mock('@/lib/auth/jwt', () => ({ authenticateAnyUser: vi.fn() }))
vi.mock('@/lib/support/presence', () => ({ touchVisitor: vi.fn() }))

import { POST } from '@storefront/app/api/(public)/support/presence/route'
import { authenticateAnyUser } from '@/lib/auth/jwt'
import { touchVisitor } from '@/lib/support/presence'

const req = (body?: string) => new NextRequest('http://localhost/api/support/presence', { method: 'POST', body })

beforeEach(() => {
  vi.mocked(authenticateAnyUser).mockReset().mockResolvedValue({ userId: 'u1' } as never)
  vi.mocked(touchVisitor).mockReset().mockResolvedValue('T1')
})

describe('POST /api/support/presence', () => {
  it('rejects a signed-out visitor', async () => {
    vi.mocked(authenticateAnyUser).mockResolvedValue(null)
    expect((await POST(req())).status).toBe(401)
    expect(touchVisitor).not.toHaveBeenCalled()
  })

  it('records the signed-in customer', async () => {
    expect(await (await POST(req('{}'))).json()).toEqual({ ok: true, at: 'T1' })
    expect(touchVisitor).toHaveBeenCalledWith('u1', { leaving: false })
  })

  it('records leaving', async () => {
    await POST(req('{"leaving":true}'))
    expect(touchVisitor).toHaveBeenCalledWith('u1', { leaving: true })
  })

  it('answers 500 when presence cannot be recorded', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    vi.mocked(touchVisitor).mockRejectedValue(new Error('db'))
    expect((await POST(req())).status).toBe(500)
  })
})
