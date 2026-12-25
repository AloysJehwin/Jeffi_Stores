// What a payment proof sets off after the answer still belongs to the store that was asked. Once after() work starts,
// Next refuses to read the request, so a mail left running by itself would go out in the platform's name.
import { beforeEach, describe, expect, it, vi } from 'vitest'

const h = vi.hoisted(() => ({
  jobs: [] as (() => Promise<unknown>)[],
  sent: [] as unknown[][],
  region: { isIndia: true },
  method: null as null | { name: string; payee: { account: string } },
  order: { order_number: 'ORD-1', total_amount: '87.40', currency: 'EUR', payment_status: 'pending', status: 'confirmed', customer_email: 'lena@example.com', customer_name: 'Lena' } as Record<string, unknown>,
}))
vi.mock('next/server', () => ({ after: (job: () => Promise<unknown>) => void h.jobs.push(job) }))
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

import { submitBankProof, submitManualProof } from '@/lib/payments/bank-transfer/submit'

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
