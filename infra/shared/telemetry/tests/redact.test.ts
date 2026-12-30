import { describe, it, expect } from 'vitest'
import { redactRoute, redactString, redactUrl, redactValue } from '../src/redact'

describe('redactString', () => {
  it.each([
    ['mail asha.k@example.co.in now', 'mail [email] now'],
    ['to asha%40example.com', 'to [email]'],
    ['call +91 98765 43210', 'call [phone]'],
    ['call 09876543210 or 9876543210', 'call [phone] or [phone]'],
    ['Authorization: Bearer abcdefghijklmnop1234', 'Authorization: Bearer [redacted]'],
    [`jwt ${['eyJhbGciOiJIUzI1NiJ9', 'eyJzdWIiOiIxIn0', 'sig_abcdefgh'].join('.')}`, 'jwt [jwt]'],
    ['key jk_live_AbC123xyz456AbC123xyz456', 'key [key]'],
    ['postgres://app:s3cret@db.internal:5432/jeffi', 'postgres://[redacted]@db.internal:5432/jeffi'],
    ['GET https://x.test/a?token=abc123&page=2', 'GET https://x.test/a?token=[redacted]&page=2'],
    ['https://x.test/view/9f8a7b6c5d4e3f2a1b0c', 'https://x.test/view/[redacted]'],
    ['retry password=hunter2 failed', 'retry password=[redacted] failed'],
    ['{"access_token":"abc","n":1}', '{"access_token":"[redacted]","n":1}'],
  ])('%s', (input, expected) => {
    expect(redactString(input)).toBe(expected)
  })

  it.each([
    'order ORD-9876543210 total 1234567890.50',
    'id 550e8400-e29b-41d4-a716-446655440000',
    'at 1764806400000',
    'ts 2026-12-04T10:11:12.345Z',
    'invoice INV/2026-27/000123',
    'Basic information is required',
    'error code=ECONNRESET',
  ])('leaves "%s" alone', input => {
    expect(redactString(input)).toBe(input)
  })
})

describe('redactUrl and redactRoute', () => {
  it('drops link tokens, OAuth codes and long opaque segments, keeps ids and slugs', () => {
    expect(redactUrl('/d/AbCdEf123456AbCdEf123456/pdf')).toBe('/d/[redacted]/pdf')
    expect(redactUrl('/s/ab12CD34')).toBe('/s/[redacted]')
    expect(redactUrl('/cb?code=xyz&x=1')).toBe('/cb?code=[redacted]&x=1')
    expect(redactUrl('/x/9f8a7b6c5d4e3f2a1b0c9f8a7b6c5d4e')).toBe('/x/[token]')
    const kept = '/products/stainless-steel-hex-bolt-m10-100pcs'
    expect(redactUrl(kept)).toBe(kept)
  })

  it('blanks what the route names a token, whatever it looks like', () => {
    expect(redactRoute('/t/invoice/550e8400-e29b-41d4-a716-446655440000?x=1', '/t/:app/:token')).toBe('/t/invoice/[redacted]?x=1')
    expect(redactRoute('/orders/12', '/orders/:id')).toBe('/orders/12')
  })
})

describe('redactValue', () => {
  it('drops credential and contact fields by name, keeps counters and ids', () => {
    const out = redactValue({
      authorization: 'Bearer x',
      password: 'p',
      apiKey: 'k',
      customerEmail: 'x',
      nested: { 'x-api-key': 'z', mobile_number: 1234567 },
      input_tokens: 42,
      hasToken: true,
      sessionId: 'abc',
    })
    expect(out).toEqual({
      authorization: '[redacted]',
      password: '[redacted]',
      apiKey: '[redacted]',
      customerEmail: '[redacted]',
      nested: { 'x-api-key': '[redacted]', mobile_number: '[redacted]' },
      input_tokens: 42,
      hasToken: true,
      sessionId: 'abc',
    })
  })

  it('handles errors, cycles and binary data', () => {
    const circular: Record<string, unknown> = {}
    circular.self = circular
    const err = Object.assign(new Error('bad asha@example.com'), { code: '23505', detail: 'Key (email)=(asha@example.com)' })
    const out = redactValue({ circular, buf: Buffer.from('hi'), err }) as Record<string, any>
    expect(out.circular).toEqual({ self: '[circular]' })
    expect(out.buf).toBe('[bytes 2]')
    expect(out.err).toMatchObject({ type: 'Error', message: 'bad [email]', code: '23505', detail: 'Key (email)=([email])' })
    expect(out.err.stack).not.toContain('asha@')
  })

  it("keeps Next's digest, so the reference on a fault page is found in the log", () => {
    for (const digest of ['2754391877', '4294967295@E394', '1803']) {
      const out = redactValue({ err: Object.assign(new Error('render failed'), { digest }) }) as Record<string, any>
      expect(out.err.digest).toBe(digest)
    }
  })
})
