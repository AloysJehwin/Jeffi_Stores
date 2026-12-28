// @vitest-environment node
import { describe, it, expect, vi, afterEach } from 'vitest'
import { NextRequest } from 'next/server'
import { POST } from '@storefront/app/api/(public)/client-errors/route'

// A browser's fault report (lib/shared/client-errors.ts): one JSON log line under the reference the person was shown.
// What is not a report, too big or too frequent is turned away and logs nothing.

let n = 0
const post = (body: unknown, ip = `198.51.100.${++n}`) =>
  new NextRequest('https://shop.example.com/api/client-errors', {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-forwarded-for': ip, host: 'shop.example.com', 'user-agent': 'Mozilla/5.0 (test)' },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  })

const REPORT = {
  ref: 'C-7K2QX9',
  kind: 'boundary',
  name: 'TypeError',
  message: "Cannot read properties of null (reading 'name')",
  path: '/admin/orders/42?tab=items#lines',
  app: 'admin',
  release: 'abc123',
}

const logged = (spy: ReturnType<typeof vi.spyOn>) => JSON.parse(String(spy.mock.calls[0][0]))

afterEach(() => vi.restoreAllMocks())

describe('POST /api/client-errors', () => {
  it('logs a report as one JSON line under its reference, without the query string', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {})
    const res = await POST(post(REPORT))
    expect(res.status).toBe(204)
    expect(log).toHaveBeenCalledTimes(1)
    expect(logged(log)).toMatchObject({ msg: 'client error', ref: 'C-7K2QX9', kind: 'boundary', path: '/admin/orders/42', app: 'admin', host: 'shop.example.com' })
  })

  it("takes the server's digest as the reference, error code and all", async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {})
    const res = await POST(post({ ref: '2754391877@E394', kind: 'boundary', digest: '2754391877@E394' }))
    expect(res.status).toBe(204)
    expect(logged(log)).toMatchObject({ ref: '2754391877@E394', digest: '2754391877@E394' })
  })

  it('cuts long fields to size', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {})
    await POST(post({ ...REPORT, message: 'm'.repeat(2000), stack: 's'.repeat(5000) }))
    const line = logged(log)
    expect(line.message).toHaveLength(500)
    expect(line.stack).toHaveLength(3000)
  })

  it.each([
    ['no reference', { kind: 'boundary' }],
    ['a reference we never make', { ref: 'DROP TABLE x', kind: 'boundary' }],
    ['an unknown kind', { ref: 'C-ABCDEF', kind: 'spam' }],
    ['a body that is not JSON', 'ref=C-ABCDEF'],
    ['an empty body', ''],
  ])('turns away %s', async (_, body) => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {})
    expect((await POST(post(body))).status).toBe(400)
    expect(log).not.toHaveBeenCalled()
  })

  it('refuses a body over 8 KB', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {})
    expect((await POST(post({ ...REPORT, stack: 'x'.repeat(9000) }))).status).toBe(413)
    expect(log).not.toHaveBeenCalled()
  })

  it('answers 429 past twenty reports a minute from one address', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const codes: number[] = []
    for (let i = 0; i < 21; i++) codes.push((await POST(post(REPORT, '203.0.113.99'))).status)
    expect(codes.slice(0, 20)).toEqual(Array(20).fill(204))
    expect(codes[20]).toBe(429)
    expect((await POST(post(REPORT, '203.0.113.100'))).status).toBe(204)
  })
})
