import { describe, it, expect, vi, afterEach } from 'vitest'
import { guardRazorpay } from '@/lib/payments/razorpay-guard'

const client = (post: unknown) => ({ api: { post: post as (...a: unknown[]) => unknown, rq: { defaults: {} as { timeout?: number } } } })

afterEach(() => { vi.unstubAllEnvs() })

describe('guardRazorpay', () => {
  it('sets a time limit and passes results through, by promise or callback', async () => {
    const c = guardRazorpay(client(vi.fn().mockResolvedValue({ id: 'o1' })), 'razorpay:a')
    expect(c.api.rq.defaults.timeout).toBe(60_000)
    await expect(c.api.post({}) as Promise<unknown>).resolves.toEqual({ id: 'o1' })
    const cb = vi.fn()
    await (c.api.post as unknown as (p: unknown, cb: unknown) => Promise<unknown>)({}, cb)
    expect(cb).toHaveBeenCalledWith(null, { id: 'o1' })
  })

  it('never repeats a call, and once open answers like a Razorpay outage', async () => {
    const outage = { statusCode: 502, error: { code: 'GATEWAY_ERROR' } }
    const post = vi.fn().mockRejectedValue(outage)
    const c = guardRazorpay(client(post), 'razorpay:b')
    for (let i = 0; i < 10; i++) await expect(c.api.post({}) as Promise<unknown>).rejects.toBe(outage)
    await expect(c.api.post({}) as Promise<unknown>).rejects.toMatchObject({ statusCode: 503, error: { code: 'SERVER_ERROR' } })
    expect(post).toHaveBeenCalledTimes(10)
  })

  it('leaves the client alone when switched off or when there is nothing to wrap', () => {
    const post = vi.fn()
    expect(guardRazorpay(null)).toBeNull()
    vi.stubEnv('RESILIENCE_RAZORPAY_DISABLED', '1')
    expect(guardRazorpay(client(post)).api.post).toBe(post)
  })
})
