// @vitest-environment node
import { describe, it, expect, vi, afterEach } from 'vitest'
import { NextRequest } from 'next/server'
import { POST } from '@showcase/app/api/client-errors/route'

// A Showcase page's fault report goes through the stores' handler (lib/shared/client-errors.ts): logged under its
// reference, anything else turned away.

const post = (body: unknown) =>
  new NextRequest('https://site-latte.jeffistores.in/api/client-errors', {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-forwarded-for': '198.51.100.7', host: 'site-latte.jeffistores.in' },
    body: JSON.stringify(body),
  })

afterEach(() => vi.restoreAllMocks())

describe('POST /api/client-errors (Showcase)', () => {
  it('logs a report and answers without a body', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {})
    const res = await POST(post({ ref: 'C-Q4W8ZT', kind: 'global', path: '/' }))
    expect(res.status).toBe(204)
    expect(JSON.parse(String(log.mock.calls[0][0]))).toMatchObject({ msg: 'client error', ref: 'C-Q4W8ZT', kind: 'global', host: 'site-latte.jeffistores.in' })
  })

  it('turns away what is not a report', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {})
    expect((await POST(post({ hello: 'world' }))).status).toBe(400)
    expect(log).not.toHaveBeenCalled()
  })
})
