import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'

// Setting a store's Razorpay Route account up again, after a part of it failed at approval.

vi.mock('server-only', () => ({}))
const auth = vi.hoisted(() => ({ authenticateAdmin: vi.fn() }))
vi.mock('@/lib/auth/jwt', () => auth)
const reg = vi.hoisted(() => ({
  getTenant: vi.fn(), getKyc: vi.fn(), getOwnerById: vi.fn(), getTenantWarehouse: vi.fn(), getOwnerBankAccount: vi.fn(), getOwnerBankWithRoute: vi.fn(),
  saveLinkedAccountId: vi.fn(), persistLinkedAccountToOwnerBank: vi.fn(), recordTenantStepEvent: vi.fn(),
}))
vi.mock('@/lib/tenant-registry', () => reg)
const route = vi.hoisted(() => ({ createLinkedAccount: vi.fn(), createRouteStakeholder: vi.fn(), configureRouteSettlement: vi.fn() }))
vi.mock('@/lib/payments/razorpay-route', async orig => ({ ...(await orig<object>()), ...route }))
const region = vi.hoisted(() => ({ readTenantRegion: vi.fn() }))
vi.mock('@controller/lib/region/tenant-region', () => region)
vi.mock('@controller/lib/provisioning/alerts', () => ({ alertProvisioningFailure: vi.fn() }))

import { POST } from '@controller/app/api/(admin)/admin/ecom/[tenantId]/payout-account/route'

const call = () => POST(new NextRequest('http://localhost/api/admin/ecom/t-1/payout-account', { method: 'POST' }), { params: Promise.resolve({ tenantId: 't-1' }) })

beforeEach(() => {
  vi.clearAllMocks()
  auth.authenticateAdmin.mockResolvedValue({ adminId: 'a-1', role: 'administrator', scopes: [] })
  reg.getTenant.mockResolvedValue({ id: 't-1', slug: 'acme', display_name: 'Acme', razorpay_linked_account_id: 'acc_1' })
  reg.getKyc.mockResolvedValue({ owner_id: 'o-1', status: 'approved', business_name: 'Acme', business_type: 'proprietor', pan: null, product_categories: 'sarees', business_address: '1 Road, Madurai, 625001' })
  reg.getOwnerById.mockResolvedValue({ id: 'o-1', email: 'owner@example.com', name: 'Asha' })
  reg.getOwnerBankAccount.mockResolvedValue({ account_number: '1', ifsc: 'X', holder_name: 'Asha', verified_name: null })
  reg.getOwnerBankWithRoute.mockResolvedValue(null)
  reg.getTenantWarehouse.mockResolvedValue({ sellerPhone: '9876543210', originPincode: '625001' })
  for (const save of [reg.saveLinkedAccountId, reg.persistLinkedAccountToOwnerBank, reg.recordTenantStepEvent]) save.mockResolvedValue(undefined)
  region.readTenantRegion.mockResolvedValue({ country: 'IN' })
  route.createLinkedAccount.mockResolvedValue('acc_new')
  route.createRouteStakeholder.mockResolvedValue('sth_1')
  route.configureRouteSettlement.mockResolvedValue({ ok: true })
})

describe('POST /api/admin/ecom/[tenantId]/payout-account', () => {
  it('is for the platform administrator only', async () => {
    auth.authenticateAdmin.mockResolvedValue(null)
    expect((await call()).status).toBe(401)
    auth.authenticateAdmin.mockResolvedValue({ adminId: 'a-2', role: 'super_admin', scopes: [] })
    expect((await call()).status).toBe(403)
    expect(route.createRouteStakeholder).not.toHaveBeenCalled()
  })

  it('needs an approved application of a store in India', async () => {
    reg.getKyc.mockResolvedValueOnce({ owner_id: 'o-1', status: 'pending' })
    expect((await call()).status).toBe(409)
    region.readTenantRegion.mockResolvedValueOnce({ country: 'DE' })
    expect((await call()).status).toBe(409)
    reg.getTenant.mockResolvedValueOnce(null)
    expect((await call()).status).toBe(404)
  })

  it('keeps the account there is, and sets up its stakeholder and bank', async () => {
    expect(await (await call()).json()).toEqual({ linkedAccountId: 'acc_1', problems: [] })
    expect(route.createLinkedAccount).not.toHaveBeenCalled()
    expect(route.createRouteStakeholder).toHaveBeenCalledWith('acc_1', expect.objectContaining({ email: 'owner@example.com' }))
    expect(route.configureRouteSettlement).toHaveBeenCalledWith('acc_1', { accountNumber: '1', ifsc: 'X', beneficiaryName: 'Asha' })
  })

  it('makes the account where approval could not, and says which part still fails', async () => {
    reg.getTenant.mockResolvedValue({ id: 't-1', slug: 'acme', display_name: 'Acme', razorpay_linked_account_id: null })
    route.configureRouteSettlement.mockResolvedValue({ ok: false, error: 'invalid IFSC' })
    expect(await (await call()).json()).toEqual({ linkedAccountId: 'acc_new', problems: [{ part: 'bank', reason: 'invalid IFSC' }] })
    expect(reg.saveLinkedAccountId).toHaveBeenCalledWith('t-1', 'acc_new')
    expect(reg.recordTenantStepEvent).toHaveBeenCalledWith('t-1', 'razorpay_route_bank', 'error', 'invalid IFSC', {})
  })
})
