// @vitest-environment node
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest, NextResponse } from 'next/server'

const h = vi.hoisted(() => ({ handleForm: vi.fn() }))
vi.mock('@controller/lib/outreach/workflows/items/form-trigger', () => ({ handleForm: (...a: unknown[]) => h.handleForm(...a) }))

import { GET, POST } from '@controller/app/api/(public)/webhooks/outreach-workflows/form-test/[...path]/route'

const ctx = { params: Promise.resolve({ path: ['signup', 'step'] }) }

beforeEach(() => {
  vi.clearAllMocks()
  h.handleForm.mockResolvedValue(new NextResponse('ok', { status: 200 }))
})

describe('/api/webhooks/outreach-workflows/form-test/[...path]', () => {
  it('hands GET and POST to the form handler under the form-test prefix', async () => {
    expect((await GET(new NextRequest('http://localhost/x'), ctx)).status).toBe(200)
    expect(h.handleForm).toHaveBeenLastCalledWith(expect.any(NextRequest), ['form-test', 'signup', 'step'])
    await POST(new NextRequest('http://localhost/x', { method: 'POST', body: 'a=1' }), ctx)
    expect(h.handleForm).toHaveBeenCalledTimes(2)
  })
})
