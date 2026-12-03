import { describe, it, expect } from 'vitest'
import { REDACTED, redact, redactHeaders, redactString, redactUrl } from '@controller/lib/outreach/workflows/redact'

describe('redact', () => {
  it('blanks credential keys deep, keeps token counts and harmless keys', () => {
    const out = redact({ a: { api_key: 'k1', Authorization: 'Bearer abcdef', nested: [{ password: 'p' }] }, tokens_used: 5, input_tokens: 3, max_tokens: 9, author: 'Asha', authorName: 'A', auth_token: 'x' })
    expect(out).toEqual({ a: { api_key: REDACTED, Authorization: REDACTED, nested: [{ password: REDACTED }] }, tokens_used: 5, input_tokens: 3, max_tokens: 9, author: 'Asha', authorName: 'A', auth_token: REDACTED })
  })

  it('survives cycles and replaces secret values and bearer/jwt strings', () => {
    const a: any = { s: 'call with hunter2xx here' }
    a.self = a
    const out = redact(a, { secrets: ['hunter2xx'] })
    expect(out.s).toBe(`call with ${REDACTED} here`)
    expect(out.self).toBe(out)
    expect(redactString('Bearer abcdef123 and eyJhbGciOi.eyJzdWIiOiIx.sig_part')).toBe(`Bearer ${REDACTED} and ${REDACTED}`)
  })

  it('masks credential URL params and userinfo, never throws', () => {
    expect(redactUrl('https://u:p@x.com/a?token=abc&q=1&api_key=z')).toBe(`https://x.com/a?token=${REDACTED}&q=1&api_key=${REDACTED}`)
    expect(redactUrl('not a url')).toBe('not a url')
  })

  it('redacts headers from any shape', () => {
    const out = redactHeaders(new Headers({ Authorization: 'Bearer x1234', 'X-Trace': 'abc', 'x-custom-token': 't' }))
    expect(out).toEqual({ authorization: REDACTED, 'x-trace': 'abc', 'x-custom-token': REDACTED })
    expect(redactHeaders([['Cookie', 'a=b']])).toEqual({ cookie: REDACTED })
  })

  it('masks phone numbers to the last four digits when asked', () => {
    expect(redactString('call +919876543210 or 9876543210', { maskPhones: true })).toBe('call ••••3210 or ••••3210')
    expect(redactString('call +919876543210')).toBe('call +919876543210')
  })
})
