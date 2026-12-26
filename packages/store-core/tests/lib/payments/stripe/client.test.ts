import { describe, it, expect, vi } from 'vitest'
import { createHmac } from 'crypto'
import { formEncode, createCheckoutSession, createRefund, testStripeKey, STRIPE_API_VERSION, StripeError } from '@/lib/payments/stripe/client'
import { verifyStripeSignature, parseSignatureHeader } from '@/lib/payments/stripe/signature'
import { keyProblem, stripeMode, stripeAllowedFor, keyUsable } from '@/lib/payments/stripe/mode'

const ok = (body: unknown) => vi.fn(async () => new Response(JSON.stringify(body), { status: 200 })) as unknown as typeof fetch

describe('the switch and the key', () => {
  it('is off unless set to test or live', () => {
    expect(stripeMode({})).toBe('off')
    expect(stripeMode({ STRIPE_PAYMENTS: 'yes' })).toBe('off')
    expect(stripeMode({ STRIPE_PAYMENTS: 'TEST' })).toBe('test')
    expect(stripeMode({ STRIPE_PAYMENTS: 'live' })).toBe('live')
  })
  it('takes only a restricted key of the mode it runs in', () => {
    const rkTest = 'rk_test_' + 'a'.repeat(24)
    const rkLive = 'rk_live_' + 'a'.repeat(24)
    expect(keyProblem(rkTest, 'off')).toBe('off')
    expect(keyProblem('sk_test_' + 'a'.repeat(24), 'test')).toBe('secret_key')
    expect(keyProblem('sk_live_' + 'a'.repeat(24), 'live')).toBe('secret_key')
    expect(keyProblem('pk_test_' + 'a'.repeat(24), 'test')).toBe('not_restricted')
    expect(keyProblem(rkTest, 'test')).toBeNull()
    expect(keyProblem(rkLive, 'test')).toBe('wrong_mode')
    expect(keyProblem(rkTest, 'live')).toBe('wrong_mode')
    expect(keyUsable(rkTest, 'live')).toBe(false)
  })
  it('never shows Stripe to an Indian store', () => {
    expect(stripeAllowedFor({ isIndia: true }, 'test')).toBe(false)
    expect(stripeAllowedFor({ isIndia: false }, 'off')).toBe(false)
    expect(stripeAllowedFor({ isIndia: false }, 'test')).toBe(true)
  })
})

describe('requests', () => {
  it('encodes nested params the way Stripe reads them', () => {
    expect(formEncode({ a: 1, line_items: [{ price_data: { currency: 'eur' } }], metadata: { k: 'v w' }, skip: undefined })).toBe(
      'a=1&line_items%5B0%5D%5Bprice_data%5D%5Bcurrency%5D=eur&metadata%5Bk%5D=v%20w'
    )
  })
  it('creates a card session in payment mode with a pinned version and an idempotency key', async () => {
    const f = ok({ id: 'cs_test_1', url: 'https://checkout.stripe.com/c/pay/cs_test_1' })
    const s = await createCheckoutSession(
      'rk_test_x',
      { amountMinor: 3300, currency: 'JPY', description: 'Order', successUrl: 'https://s/ok', cancelUrl: 'https://s/back', clientReferenceId: 'u1', metadata: { tenant: 'acme' } },
      'idem-1',
      f
    )
    expect(s.id).toBe('cs_test_1')
    const [url, init] = (f as any).mock.calls[0]
    expect(url).toBe('https://api.stripe.com/v1/checkout/sessions')
    expect(init.headers['Stripe-Version']).toBe(STRIPE_API_VERSION)
    expect(init.headers['Idempotency-Key']).toBe('idem-1')
    expect(init.headers.Authorization).toBe('Bearer rk_test_x')
    expect(init.body).toContain('mode=payment')
    expect(init.body).toContain('line_items%5B0%5D%5Bprice_data%5D%5Bunit_amount%5D=3300')
    expect(init.body).toContain('line_items%5B0%5D%5Bprice_data%5D%5Bcurrency%5D=jpy')
  })
  it('refuses a fractional amount before calling Stripe', () => {
    expect(() => createCheckoutSession('rk', { amountMinor: 19.5, currency: 'EUR', description: '', successUrl: '', cancelUrl: '', clientReferenceId: '', metadata: {} }, 'k')).toThrow(StripeError)
  })
  it('refunds against the payment intent', async () => {
    const f = ok({ id: 're_1', amount: 500, currency: 'eur', status: 'succeeded' })
    await createRefund('rk', { paymentIntent: 'pi_1', amountMinor: 500, metadata: { jeffi_purpose: 'return' } }, 'rf-1', f)
    const [url, init] = (f as any).mock.calls[0]
    expect(url).toBe('https://api.stripe.com/v1/refunds')
    expect(init.body).toContain('payment_intent=pi_1')
    expect(init.body).toContain('amount=500')
  })
  it('reports a refused key', async () => {
    const f = vi.fn(async () => new Response(JSON.stringify({ error: { message: 'The provided key does not have the required permissions' } }), { status: 403 })) as unknown as typeof fetch
    expect(await testStripeKey('rk_test_x', f)).toMatchObject({ ok: false, status: 403 })
  })
})

describe('webhook signature', () => {
  const secret = 'whsec_test_secret'
  const body = '{"id":"evt_1"}'
  const sign = (t: number) => createHmac('sha256', secret).update(`${t}.${body}`).digest('hex')
  it('accepts a fresh v1 signature among others and ignores v0', () => {
    const t = 1_800_000_000
    const header = `t=${t},v0=${'0'.repeat(64)},v1=${'f'.repeat(64)},v1=${sign(t)},secret=whsec_***`
    expect(parseSignatureHeader(header).v1).toHaveLength(2)
    expect(verifyStripeSignature(body, header, secret, t + 10)).toBe('ok')
  })
  it('refuses a changed body, a missing header and an old timestamp', () => {
    const t = 1_800_000_000
    expect(verifyStripeSignature(body + ' ', `t=${t},v1=${sign(t)}`, secret, t)).toBe('mismatch')
    expect(verifyStripeSignature(body, null, secret, t)).toBe('missing')
    expect(verifyStripeSignature(body, `t=${t},v0=${sign(t)}`, secret, t)).toBe('missing')
    expect(verifyStripeSignature(body, `t=${t},v1=${sign(t)}`, secret, t + 301)).toBe('stale')
  })
})
