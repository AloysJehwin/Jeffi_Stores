import { describe, it, expect, vi, beforeEach } from 'vitest'
import {
  paypalMode, paypalApiBase, paypalAllowedFor, paypalAmount, minorFromPaypal, paypalTakes, paypalLocale, paypalWebhookUrl,
} from '@/lib/payments/paypal/mode'
import {
  createPaypalOrder, capturePaypalOrder, refundPaypalCapture, testPaypalKeys, verifyBody, verifyPaypalWebhook, approveLink, forgetPaypalTokens, PaypalError,
} from '@/lib/payments/paypal/client'

const sandbox = { clientId: 'client-id', secret: 'client-secret', mode: 'sandbox' as const }
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status })
const token = () => json({ access_token: 'A21-token', token_type: 'Bearer', expires_in: 32400 })

beforeEach(() => {
  forgetPaypalTokens()
})

describe('the switch', () => {
  it('is off unless set to sandbox or live, and each talks to its own host', () => {
    expect(paypalMode({})).toBe('off')
    expect(paypalMode({ PAYPAL_PAYMENTS: 'test' })).toBe('off')
    expect(paypalMode({ PAYPAL_PAYMENTS: 'Sandbox' })).toBe('sandbox')
    expect(paypalMode({ PAYPAL_PAYMENTS: 'live' })).toBe('live')
    expect(paypalApiBase('sandbox')).toBe('https://api-m.sandbox.paypal.com')
    expect(paypalApiBase('live')).toBe('https://api-m.paypal.com')
  })
  it('never shows PayPal to an Indian store', () => {
    expect(paypalAllowedFor({ isIndia: true }, 'sandbox')).toBe(false)
    expect(paypalAllowedFor({ isIndia: false }, 'off')).toBe(false)
    expect(paypalAllowedFor({ isIndia: false }, 'sandbox')).toBe(true)
  })
  it('puts the webhook on the store host', () => {
    expect(paypalWebhookUrl('https://shop.example.com/', 'halo')).toBe('https://shop.example.com/api/webhooks/paypal/halo')
  })
})

describe('amounts in PayPal decimals', () => {
  it('writes euros with two decimals and yen whole', () => {
    expect(paypalAmount(3300, 'EUR')).toEqual({ ok: true, value: '33.00' })
    expect(paypalAmount(5, 'EUR')).toEqual({ ok: true, value: '0.05' })
    expect(paypalAmount(3300, 'JPY')).toEqual({ ok: true, value: '3300' })
  })
  it('takes forint whole and refuses a total that is not, without rounding', () => {
    expect(paypalAmount(123400, 'HUF')).toEqual({ ok: true, value: '1234' })
    expect(paypalAmount(123450, 'HUF')).toEqual({ ok: false, reason: 'not_whole' })
    expect(paypalAmount(99900, 'TWD')).toEqual({ ok: true, value: '999' })
  })
  it('refuses a currency PayPal does not take', () => {
    expect(paypalTakes('AED')).toBe(false)
    expect(paypalAmount(1000, 'AED')).toEqual({ ok: false, reason: 'currency' })
    expect(paypalTakes('eur')).toBe(true)
  })
  it('reads PayPal amounts back in the store smallest unit', () => {
    expect(minorFromPaypal('12.50', 'EUR')).toBe(1250)
    expect(minorFromPaypal('3300', 'JPY')).toBe(3300)
    expect(minorFromPaypal('1234', 'HUF')).toBe(123400)
    expect(minorFromPaypal('abc', 'EUR')).toBeNaN()
  })
  it('names a locale PayPal knows, else English for the country, else none', () => {
    expect(paypalLocale('de', 'DE')).toBe('de-DE')
    expect(paypalLocale('ta', 'DE')).toBe('en-DE')
    expect(paypalLocale('de', 'XX')).toBeNull()
  })
})

describe('the client', () => {
  it('asks for a token once, keeps it, and sends a request id on money calls', async () => {
    const f = vi.fn().mockResolvedValueOnce(token()).mockResolvedValueOnce(json({ id: 'ORDER1', status: 'PAYER_ACTION_REQUIRED', links: [{ rel: 'payer-action', href: 'https://www.sandbox.paypal.com/checkoutnow?token=ORDER1' }] }, 201)).mockResolvedValueOnce(json({ id: 'ORDER1', status: 'COMPLETED' }, 201))
    const order = await createPaypalOrder(sandbox, { value: '33.00', currency: 'EUR', brandName: 'Halo Audio', locale: 'de-DE', returnUrl: 'https://s/r', cancelUrl: 'https://s/c', customId: 'jeffi:halo', description: 'Halo Audio' }, 'jeffi-pp-1', f as any)
    await capturePaypalOrder(sandbox, 'ORDER1', 'jeffi-cap-1', f as any)
    expect(approveLink(order)).toContain('token=ORDER1')
    expect(f).toHaveBeenCalledTimes(3)
    expect(f.mock.calls[0][0]).toBe('https://api-m.sandbox.paypal.com/v1/oauth2/token')
    const [url, init] = f.mock.calls[1]
    expect(url).toBe('https://api-m.sandbox.paypal.com/v2/checkout/orders')
    expect(init.headers['PayPal-Request-Id']).toBe('jeffi-pp-1')
    const body = JSON.parse(init.body)
    expect(body.intent).toBe('CAPTURE')
    expect(body.purchase_units).toHaveLength(1)
    expect(body.payment_source.paypal.experience_context).toMatchObject({ shipping_preference: 'NO_SHIPPING', user_action: 'PAY_NOW', brand_name: 'Halo Audio', locale: 'de-DE' })
    expect(f.mock.calls[2][1].headers['PayPal-Request-Id']).toBe('jeffi-cap-1')
  })

  it('asks for a new token once after a 401', async () => {
    const f = vi.fn().mockResolvedValueOnce(token()).mockResolvedValueOnce(json({}, 401)).mockResolvedValueOnce(token()).mockResolvedValueOnce(json({ id: 'R1', status: 'COMPLETED' }, 201))
    const r = await refundPaypalCapture(sandbox, 'CAP1', { currency_code: 'JPY', value: '3300' }, 'refund', 'jeffi-rf-1', f as any)
    expect(r.id).toBe('R1')
    expect(f).toHaveBeenCalledTimes(4)
    expect(JSON.parse(f.mock.calls[3][1].body).amount).toEqual({ currency_code: 'JPY', value: '3300' })
  })

  it('tests the keys against the switch host and says why PayPal refused', async () => {
    const f = vi.fn().mockResolvedValueOnce(json({ error: 'invalid_client', error_description: 'Client Authentication failed' }, 401))
    expect(await testPaypalKeys({ ...sandbox, mode: 'live' }, f as any)).toEqual({ ok: false, status: 401, message: 'Client Authentication failed' })
    expect(f.mock.calls[0][0]).toBe('https://api-m.paypal.com/v1/oauth2/token')
  })

  it('throws PayPal errors with their issue', async () => {
    const f = vi.fn().mockResolvedValueOnce(token()).mockResolvedValueOnce(json({ name: 'UNPROCESSABLE_ENTITY', details: [{ issue: 'ORDER_ALREADY_CAPTURED' }], debug_id: 'd1' }, 422))
    const err = await capturePaypalOrder(sandbox, 'ORDER1', 'k', f as any).catch(e => e)
    expect(err).toBeInstanceOf(PaypalError)
    expect([err.status, err.issue]).toEqual([422, 'ORDER_ALREADY_CAPTURED'])
  })

  it('verifies a webhook with the body exactly as it arrived', async () => {
    const raw = '{"id":"WH-1","event_type":"CHECKOUT.ORDER.APPROVED",  "resource":{"id":"ORDER1"}}'
    const sig = { authAlgo: 'SHA256withRSA', certUrl: 'https://api.paypal.com/cert', transmissionId: 't1', transmissionSig: 's1', transmissionTime: '2026-12-25T10:00:00Z' }
    const body = verifyBody(raw, sig, 'WH-ID')
    expect(body.endsWith(`"webhook_event":${raw}}`)).toBe(true)
    expect(JSON.parse(body).webhook_id).toBe('WH-ID')
    const f = vi.fn().mockResolvedValueOnce(token()).mockResolvedValueOnce(json({ verification_status: 'FAILURE' }))
    expect(await verifyPaypalWebhook(sandbox, raw, sig, 'WH-ID', f as any)).toBe(false)
    expect(f.mock.calls[1][1].body).toBe(body)
  })
})
