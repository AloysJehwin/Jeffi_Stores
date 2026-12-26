// What a payment proof sets off after the answer still belongs to the store that was asked. Once after() work starts,
// Next refuses to read the request, so a mail left running by itself would go out in the platform's name.
import { beforeEach, describe, expect, it, vi } from 'vitest'

const h = vi.hoisted(() => ({
  jobs: [] as (() => Promise<unknown>)[],
  sent: [] as unknown[][],
  region: { isIndia: true } as { isIndia: boolean; currency?: string },
  locale: 'en',
  method: null as null | { name: string; payee: { account: string } },
  order: { order_number: 'ORD-1', total_amount: '87.40', currency: 'EUR', payment_status: 'pending', status: 'confirmed', customer_email: 'lena@example.com', customer_name: 'Lena' } as Record<string, unknown>,
}))
vi.mock('next/server', async importOriginal => ({ ...(await importOriginal<typeof import('next/server')>()), after: (job: () => Promise<unknown>) => void h.jobs.push(job) }))
vi.mock('next-intl/server', async () => ({ ...(await import('../../helpers/next-intl')).server, getLocale: async () => h.locale }))
vi.mock('@/lib/shared/db', () => ({ queryOne: vi.fn(async () => h.order) }))
vi.mock('@/lib/shared/s3', () => ({ putObjectBuffer: vi.fn(async () => {}), deleteObjectKey: vi.fn(async () => {}) }))
vi.mock('@/lib/region/store-region-server', () => ({ getStoreRegion: async () => h.region }))
vi.mock('@/lib/tenancy/tenant-context', async importOriginal => ({
  ...(await importOriginal<typeof import('@/lib/tenancy/tenant-context')>()),
  resolveTenant: vi.fn(async () => ({ tenantId: 't1', slug: 'brezel' })),
}))
vi.mock('@/lib/email', async () => {
  const { getCurrentTenant } = await import('@/lib/tenancy/tenant-context')
  return { sendPaymentStatusUpdate: async (...a: unknown[]) => void h.sent.push([getCurrentTenant()?.slug, a[0], a[4], (a[7] as { method?: string } | undefined)?.method]) }
})
vi.mock('@/lib/email/recorded-payment', () => ({ sendRecordedPaymentNotification: vi.fn(async () => {}) }))
vi.mock('@/lib/payments/bank-transfer/access', () => ({ orderStaffConfirm: vi.fn(async () => true) }))
vi.mock('@/lib/payments/bank-transfer/read', () => ({ readProof: vi.fn(async () => {}) }))
vi.mock('@/lib/payments/bank-transfer/settings', () => ({ getBankDetails: vi.fn(async () => null) }))
vi.mock('@/lib/payments/manual-methods/settings', () => ({ orderManualMethod: vi.fn(async () => h.method) }))
vi.mock('@/lib/payments/bank-transfer/proofs', async importOriginal => ({
  ...(await importOriginal<typeof import('@/lib/payments/bank-transfer/proofs')>()),
  latestProof: vi.fn(async () => null),
  proofCount: vi.fn(async () => 0),
  insertProof: vi.fn(async (p: { id: string }) => ({ id: p.id, status: 'pending' })),
}))

import { NextRequest } from 'next/server'
import { handleBankTransferPost } from '@/lib/payments/bank-transfer/handlers'
import { insertProof } from '@/lib/payments/bank-transfer/proofs'
import { submitBankProof, submitManualProof } from '@/lib/payments/bank-transfer/submit'
import { handleManualPayPost } from '@/lib/payments/manual-methods/handlers'

const png = { bytes: Buffer.from('89504e470d0a1a0a', 'hex'), name: 'proof.png' }
const proof = { orderId: 'o1', userId: 'u1', amount: 87.4, paidOn: '2026-12-24' }

beforeEach(() => {
  h.jobs.length = 0
  h.sent.length = 0
})

describe('the mail that a payment proof arrived', () => {
  it.each([
    ['a bank transfer in India', true, null, () => submitBankProof({ ...proof, utr: 'HDFC12345678', files: [png] })],
    ['a PayPal payment abroad', false, 'PayPal', () => submitManualProof({ ...proof, utr: '8XW12345', files: [] })],
  ])('goes out in the store’s name after the answer: %s', async (_name, isIndia, method, submit) => {
    h.region = { isIndia }
    h.order.payment_mode = method ? 'manual_method' : 'bank_transfer'
    h.method = method ? { name: method, payee: { account: 'pay@brezel.example' } } : null
    expect(await submit()).toMatchObject({ status: 'pending' })
    expect(h.sent).toEqual([])
    await Promise.all(h.jobs.map(job => job()))
    expect(h.sent).toEqual([['brezel', 'lena@example.com', 'proof_received', method ?? undefined]])
  })
})

describe('the amount a shopper typed', () => {
  // The app sends what stands in its field; the web page a plain number.
  async function sent(post: typeof handleManualPayPost, fields: Record<string, string>, file?: File) {
    const form = new FormData()
    for (const [name, value] of Object.entries({ paidOn: '2026-12-24', ...fields })) form.set(name, value)
    if (file) form.set('files', file)
    vi.mocked(insertProof).mockClear()
    const res = await post(new NextRequest('https://shop.example/api/pay', { method: 'POST', body: form }), '7b0f5b0e-6a3c-4d0b-9f0e-1c2d3e4f5a6b', 'u1')
    return res.status === 201 ? vi.mocked(insertProof).mock.calls[0][0].amount : (await res.json()).code
  }

  it('is read in the signs of the language it was typed in, or asked for again', async () => {
    h.region = { isIndia: false, currency: 'EUR' }
    h.order.payment_mode = 'manual_method'
    h.method = { name: 'PayPal', payee: { account: 'pay@brezel.example' } }
    const read = (amount: string) => sent(handleManualPayPost, { reference: '8XW12345', amount })
    h.locale = 'de'
    expect([await read('913,20'), await read('913.20'), await read('1.234,50'), await read('1,234.50'), await read('1.234')]).toEqual([913.2, 913.2, 1234.5, 1234.5, 1234])
    h.locale = 'en'
    expect([await read('913,20'), await read('1,234'), await read('1.234'), await read('')]).toEqual([913.2, 1234, 'amount', 'amount'])
  })

  it('is read for a bank transfer too', async () => {
    h.region = { isIndia: true, currency: 'INR' }
    h.order.payment_mode = 'bank_transfer'
    const file = new File([png.bytes], png.name)
    const read = (amount: string) => sent(handleBankTransferPost, { utr: 'HDFC12345678', amount }, file)
    expect([await read('1,23,456.50'), await read('913,20'), await read('1.234')]).toEqual([123456.5, 913.2, 'amount'])
  })
})
