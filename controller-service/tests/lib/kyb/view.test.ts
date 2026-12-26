import { describe, it, expect, vi, beforeEach } from 'vitest'

vi.mock('@/lib/tenant-registry', () => ({ hasVerifiedBank: vi.fn(async () => false), listServiceApprovals: vi.fn(async () => []) }))
vi.mock('@controller/lib/catalog/compliance-docs', () => ({ listComplianceDocuments: vi.fn(async () => [{ status: 'rejected', expires_on: null }]) }))
vi.mock('@controller/lib/region/tenant-region', () => ({ readTenantRegion: vi.fn() }))
vi.mock('@controller/lib/kyb/store', () => ({ getKybRecord: vi.fn(async () => null), listKybDocuments: vi.fn(async () => []), LOCKED_WHEN_APPROVED: [] }))
vi.mock('@controller/lib/kyb/analyze', () => ({ analysisCurrent: () => true }))

import { INDIA_REGION, defaultsForCountry } from '@/lib/region/store-region'
import { readTenantRegion } from '@controller/lib/region/tenant-region'
import { loadKybView } from '@controller/lib/kyb/view'

const licences = async () => (await loadKybView({ id: 't1', service_types: ['store'] }, 'o1')).items.licences

describe('loadKybView: licences', () => {
  beforeEach(() => vi.mocked(readTenantRegion).mockReset())

  it('says in India when one was rejected', async () => {
    vi.mocked(readTenantRegion).mockResolvedValue(INDIA_REGION)
    expect(await licences()).toMatchObject({ state: 'invalid' })
  })

  it('asks a store abroad for none, since they are Indian licences', async () => {
    vi.mocked(readTenantRegion).mockResolvedValue({ country: 'DE', isIndia: false, ...defaultsForCountry('DE') })
    expect(await licences()).toEqual({ state: 'not_needed' })
  })
})
