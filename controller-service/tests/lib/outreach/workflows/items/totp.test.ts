import { describe, it, expect, vi } from 'vitest'
import { base32Decode, totp, TOTP_EXECUTORS } from '@controller/lib/outreach/workflows/items/nodes/totp'
import { fakeCtx, items } from './fake-ctx'

// RFC 6238 appendix B: the ASCII seeds "1234567890" repeated, in base32.
const SHA1_KEY = 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ'
const SHA256_KEY = 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQGEZA'
const at = (s: number) => new Date(s * 1000)

describe('TOTP', () => {
  it('matches the RFC 6238 vectors', () => {
    expect(totp(base32Decode(SHA1_KEY), at(59), { digits: 8 }).token).toBe('94287082')
    expect(totp(base32Decode(SHA1_KEY), at(1111111109), { digits: 8 }).token).toBe('07081804')
    expect(totp(base32Decode(SHA256_KEY), at(59), { digits: 8, algorithm: 'SHA256' }).token).toBe('46119246')
    expect(totp(base32Decode(SHA1_KEY), at(59)).secondsRemaining).toBe(1)
  })

  it('reads the key from a platform secret by name and adds the code to each item', async () => {
    const ctx = fakeCtx('core.totp', { secret: 'GITHUB_TOTP', options: { digits: 8 } }, items({ a: 1 }), { now: at(59) })
    vi.mocked(ctx.helpers.secret).mockReturnValue(SHA1_KEY)
    const res = await TOTP_EXECUTORS['core.totp'].run(ctx)
    expect(ctx.helpers.secret).toHaveBeenCalledWith('GITHUB_TOTP')
    expect(res.kind === 'output' && res.outputs[0][0].json).toEqual({ token: '94287082', secondsRemaining: 1 })
  })

  it('says what is wrong with a missing or malformed secret', async () => {
    await expect(TOTP_EXECUTORS['core.totp'].run(fakeCtx('core.totp', { secret: 'NOPE' }, items({})))).rejects.toThrow('has no value')
    const ctx = fakeCtx('core.totp', { secret: 'BAD' }, items({}))
    vi.mocked(ctx.helpers.secret).mockReturnValue('not-base32!')
    await expect(TOTP_EXECUTORS['core.totp'].run(ctx)).rejects.toThrow('not a base32 key')
  })
})
