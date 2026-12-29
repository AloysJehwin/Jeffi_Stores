import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

const pool = vi.hoisted(() => ({ query: vi.fn(async () => ({ rows: [] })) }))
vi.mock('@/lib/tenant-registry', () => ({
  controlPlanePool: () => pool,
  getIntegrationCredential: vi.fn(),
  saveIntegrationCredential: vi.fn(),
  deleteIntegrationCredential: vi.fn(),
}))
vi.mock('@/lib/shared/db', () => ({ query: vi.fn(), queryOne: vi.fn(async () => ({ id: 'log1' })), queryMany: vi.fn(), getClient: vi.fn() }))
vi.mock('@/lib/tenancy/tenant-context', () => ({ resolveTenantId: vi.fn(async () => null) }))
vi.mock('@/lib/controller-auth/emails', () => ({ controllerBaseUrl: () => 'https://controller.jeffistores.in' }))
vi.mock('@/lib/tenancy/admin-host', () => ({ isControllerHost: (h: string) => h.startsWith('controller.') }))
vi.mock('@/lib/integrations/oauth', () => ({ tenantAdminBase: vi.fn(async () => 'https://admin-shop.jeffistores.in') }))

import {
  ECOM_META_ADS_PATH,
  ecomMetaAdsWriteMode,
  isEcomMetaAds,
  metaAdsCallbackPage,
  metaAdsKeyOfSocial,
  metaAdsOwner,
  metaChangeRunner,
  socialOwnerOfMetaAds,
} from '@/lib/meta-ads/owner'
import { ECOM_SOCIAL_OWNER } from '@/lib/social/owner-id'
import { PLATFORM_TENANT_ID } from '@/lib/import/jobs'

const actor = { adminId: '11111111-1111-1111-1111-111111111111', email: 'a@b.in' }
const spec = (apply = vi.fn(async () => ({ id: '9' })), validate: () => string[] = () => []) => ({
  channel: 'meta_ads' as const,
  action: 'campaign.edit',
  entityType: 'campaign',
  entityId: '9',
  summary: 'Edit campaign',
  validate,
  apply,
})

beforeEach(() => pool.query.mockClear())
afterEach(() => {
  delete process.env.ECOM_META_ADS_WRITES
})

describe('owner mapping', () => {
  it('picks ecom for a controller member and the store key otherwise', async () => {
    expect(await metaAdsOwner({ controller: { userId: 'u' } })).toBe(ECOM_SOCIAL_OWNER)
    expect(await metaAdsOwner({})).toBe(PLATFORM_TENANT_ID)
  })
  it('maps social owners both ways', () => {
    expect(metaAdsKeyOfSocial(null)).toBe(PLATFORM_TENANT_ID)
    expect(metaAdsKeyOfSocial('t1')).toBe('t1')
    expect(socialOwnerOfMetaAds(PLATFORM_TENANT_ID)).toBeNull()
    expect(socialOwnerOfMetaAds(ECOM_SOCIAL_OWNER)).toBe(ECOM_SOCIAL_OWNER)
    expect(isEcomMetaAds(ECOM_SOCIAL_OWNER)).toBe(true)
    expect(isEcomMetaAds(null)).toBe(false)
  })
  it('is live only when ECOM_META_ADS_WRITES=live', () => {
    expect(ecomMetaAdsWriteMode()).toBe('validate')
    process.env.ECOM_META_ADS_WRITES = 'live'
    expect(ecomMetaAdsWriteMode()).toBe('live')
  })
})

describe('metaChangeRunner for ecom', () => {
  it('validates only and logs "validated" when writes are not live', async () => {
    const apply = vi.fn(async () => ({ id: '9' }))
    const out = await metaChangeRunner(ECOM_SOCIAL_OWNER)(spec(apply), actor, false)
    expect(apply).not.toHaveBeenCalled()
    expect(out).toMatchObject({ ok: true, validated: true })
    expect(pool.query).toHaveBeenCalledTimes(1)
    expect((pool.query.mock.calls[0] as any[])[0]).toContain('ecom_meta_ads_change_log')
    expect((pool.query.mock.calls[0] as any[])[1][7]).toBe('validated')
  })
  it('logs nothing for a preview', async () => {
    const out = await metaChangeRunner(ECOM_SOCIAL_OWNER)(spec(), actor, true)
    expect(out.preview).toBe(true)
    expect(pool.query).not.toHaveBeenCalled()
  })
  it('logs "rejected" when validation finds problems', async () => {
    const out = await metaChangeRunner(ECOM_SOCIAL_OWNER)(spec(undefined, () => ['No']), actor, false)
    expect(out.ok).toBe(false)
    expect((pool.query.mock.calls[0] as any[])[1][7]).toBe('rejected')
  })
  it('applies and logs "applied" when live', async () => {
    process.env.ECOM_META_ADS_WRITES = 'live'
    const apply = vi.fn(async () => ({ id: '9' }))
    const out = await metaChangeRunner(ECOM_SOCIAL_OWNER)(spec(apply), actor, false)
    expect(apply).toHaveBeenCalledTimes(1)
    expect(out).toMatchObject({ ok: true, result: { id: '9' } })
    expect((pool.query.mock.calls[0] as any[])[1][7]).toBe('applied')
  })
  it('logs "failed" when the apply throws', async () => {
    process.env.ECOM_META_ADS_WRITES = 'live'
    const out = await metaChangeRunner(ECOM_SOCIAL_OWNER)(spec(vi.fn(async () => { throw new Error('boom') })), actor, false)
    expect(out).toMatchObject({ ok: false, problems: ['boom'] })
    expect((pool.query.mock.calls[0] as any[])[1][7]).toBe('failed')
  })
})

describe('metaChangeRunner for a store', () => {
  it('uses the tenant change log, never the control-plane one', async () => {
    const apply = vi.fn(async () => ({ id: '9' }))
    const out = await metaChangeRunner(PLATFORM_TENANT_ID)(spec(apply), actor, false)
    expect(apply).toHaveBeenCalled()
    expect(out.ok).toBe(true)
    expect(pool.query).not.toHaveBeenCalled()
  })
})

describe('metaAdsCallbackPage', () => {
  const st = (tenantId: string, returnBase?: string) => ({ tenantId, provider: 'meta_ads', nonce: 'n', returnBase })
  it('returns ecom to the controller page', async () => {
    expect(await metaAdsCallbackPage(st(ECOM_SOCIAL_OWNER))).toBe(`https://controller.jeffistores.in${ECOM_META_ADS_PATH}`)
    expect(await metaAdsCallbackPage(st(ECOM_SOCIAL_OWNER, 'https://controller.localhost:3000'))).toBe(`https://controller.localhost:3000${ECOM_META_ADS_PATH}`)
    expect(await metaAdsCallbackPage(st(ECOM_SOCIAL_OWNER, 'https://evil.example.com'))).toBe(`https://controller.jeffistores.in${ECOM_META_ADS_PATH}`)
  })
  it('returns a store to its admin Meta Ads page', async () => {
    expect(await metaAdsCallbackPage(st('t1'))).toBe('https://admin-shop.jeffistores.in/meta-ads')
  })
})
