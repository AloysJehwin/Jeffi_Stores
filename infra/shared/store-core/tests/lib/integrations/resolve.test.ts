/**
 * Tests for src/lib/integrations/resolve.ts — the tenant-or-env credential resolver.
 *
 * The rule pinned here keeps tenants isolated: when a tenant is in the AsyncLocalStorage context
 * AND has a 'connected' credential row, use THAT tenant's decrypted creds; when a tenant is in
 * context but has NOT connected, THROW — a tenant must never fall through to the platform env
 * (that would silently sync into Jeffi's own Merchant Center / Seller account). The platform env
 * fallback is reachable only off-tenant (getCurrentTenant() === null), i.e. Jeffi's own use.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest'

// ---------------------------------------------------------------------------
// Seams: tenant context, the credential store, decryption, and the env service account.
// ---------------------------------------------------------------------------
// resolve.ts reads the tenant through the header-aware resolveTenant/resolveTenantId; both derive
// from the same getCurrentTenant stub so every case below drives them by setting getCurrentTenant.
const ctx = {
  getCurrentTenant: vi.fn(),
  resolveTenant: vi.fn(async () => ctx.getCurrentTenant()),
  resolveTenantId: vi.fn(async () => ctx.getCurrentTenant()?.tenantId ?? null),
  FLAGSHIP_TENANT_ID: 'flagship-id',
}
vi.mock('@/lib/tenancy/tenant-context', () => ctx)

const central = vi.hoisted(() => ({ centralRazorpay: vi.fn(async () => ({ key_id: 'rzp_live_platform', key_secret: 'platform-secret', webhook_secret: 'platform-wh' })) }))
vi.mock('@/lib/integrations/central', () => central)

const ownRzp = vi.fn()
const registry = { getIntegrationCredential: vi.fn(), controlPlanePool: () => ({ query: ownRzp }) }
vi.mock('@/lib/tenant-registry', () => registry)

// decryptToken is a passthrough here — the row's config_enc is already plain JSON in tests.
vi.mock('@/lib/crypto/token-cipher', () => ({
  decryptToken: (s: string) => s,
}))

const google = { loadGoogleServiceAccount: vi.fn() }
vi.mock('@/lib/shared/google-credentials', () => google)

// A 'connected' credential row whose config_enc (after passthrough decrypt) is plain JSON.
function credRow(config: Record<string, any>, status = 'connected') {
  return { status, config_enc: JSON.stringify(config) } as any
}

describe('integrations/resolve', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    // Default: no tenant in context (single-tenant / platform path).
    ctx.getCurrentTenant.mockReturnValue(null)
    ctx.resolveTenant.mockImplementation(async () => ctx.getCurrentTenant())
    ctx.resolveTenantId.mockImplementation(async () => ctx.getCurrentTenant()?.tenantId ?? null)
    registry.getIntegrationCredential.mockResolvedValue(null)
    google.loadGoogleServiceAccount.mockReturnValue({
      client_email: 'platform@jeffi.iam.gserviceaccount.com',
      private_key: 'PLATFORM_PK',
    })
    // Platform env fallbacks.
    process.env.GMC_MERCHANT_ID = 'env-merchant-1'
    process.env.AMAZON_LWA_CLIENT_ID = 'env-cid'
    process.env.AMAZON_LWA_CLIENT_SECRET = 'env-csecret'
    process.env.AMAZON_LWA_REFRESH_TOKEN = 'env-rtok'
    process.env.AMAZON_SELLER_ID = 'env-seller'
    process.env.AMAZON_MARKETPLACE_ID = 'env-marketplace'
  })

  describe('resolveGoogleMerchantCreds', () => {
    it('falls back to the platform env service account when there is no tenant', async () => {
      const { resolveGoogleMerchantCreds } = await import('@/lib/integrations/resolve')
      const creds = await resolveGoogleMerchantCreds()
      expect(creds).toEqual({
        clientEmail: 'platform@jeffi.iam.gserviceaccount.com',
        privateKey: 'PLATFORM_PK',
        merchantId: 'env-merchant-1',
      })
      // The flagship looks for its own stored row (platform tenant id) before falling back to env.
      expect(registry.getIntegrationCredential).toHaveBeenCalledWith('00000000-0000-0000-0000-000000000000', 'google_merchant')
    })

    it('uses the flagship\'s connected google_merchant creds when it has them', async () => {
      registry.getIntegrationCredential.mockResolvedValue(
        credRow({ client_email: 'flag@jeffi.iam.gserviceaccount.com', private_key: 'FLAG_PK', merchant_id: 'flag-merchant' })
      )
      const { resolveGoogleMerchantCreds } = await import('@/lib/integrations/resolve')
      const creds = await resolveGoogleMerchantCreds()
      expect(creds.merchantId).toBe('flag-merchant')
      expect(creds.clientEmail).toBe('flag@jeffi.iam.gserviceaccount.com')
    })

    it("uses the TENANT's connected google_merchant creds (merchantId from the row, not env)", async () => {
      ctx.getCurrentTenant.mockReturnValue({ tenantId: 't-1' })
      registry.getIntegrationCredential.mockResolvedValue(
        credRow({
          client_email: 'tenant@acme.iam.gserviceaccount.com',
          private_key: 'TENANT_PK',
          merchant_id: 'tenant-merchant-99',
        })
      )
      const { resolveGoogleMerchantCreds } = await import('@/lib/integrations/resolve')
      const creds = await resolveGoogleMerchantCreds()
      expect(registry.getIntegrationCredential).toHaveBeenCalledWith('t-1', 'google_merchant')
      expect(creds).toEqual({
        clientEmail: 'tenant@acme.iam.gserviceaccount.com',
        privateKey: 'TENANT_PK',
        merchantId: 'tenant-merchant-99',
      })
      // Tenant creds win — the platform env service account is never loaded.
      expect(google.loadGoogleServiceAccount).not.toHaveBeenCalled()
    })

    it("uses a tenant's Google sign-in refresh token when there is no service account", async () => {
      ctx.getCurrentTenant.mockReturnValue({ tenantId: 't-1' })
      registry.getIntegrationCredential.mockResolvedValue(
        credRow({ oauth_refresh_token: 'rt-1', merchant_id: '5550001' })
      )
      const { resolveGoogleMerchantCreds } = await import('@/lib/integrations/resolve')
      expect(await resolveGoogleMerchantCreds()).toEqual({
        clientEmail: '',
        privateKey: '',
        refreshToken: 'rt-1',
        merchantId: '5550001',
        dataSource: undefined,
      })
      expect(google.loadGoogleServiceAccount).not.toHaveBeenCalled()
    })

    it('googleOAuthAccessToken refreshes with the platform OAuth client and surfaces Google errors', async () => {
      process.env.GOOGLE_OAUTH_CLIENT_ID = 'gcid'
      process.env.GOOGLE_OAUTH_CLIENT_SECRET = 'gsecret'
      const fetchMock = vi.fn()
      vi.stubGlobal('fetch', fetchMock)
      fetchMock.mockResolvedValueOnce({ ok: true, json: async () => ({ access_token: 'at', expires_in: 1200 }) })
      const { googleOAuthAccessToken } = await import('@/lib/integrations/resolve')
      expect(await googleOAuthAccessToken('rt-1')).toEqual({ token: 'at', expiresInSec: 1200 })
      const body = String(fetchMock.mock.calls[0][1].body)
      expect(body).toContain('grant_type=refresh_token')
      expect(body).toContain('client_id=gcid')
      fetchMock.mockResolvedValueOnce({ ok: false, json: async () => ({ error: 'invalid_grant' }) })
      await expect(googleOAuthAccessToken('rt-1', 'Google Merchant')).rejects.toThrow(
        'Google Merchant token refresh failed: invalid_grant'
      )
      vi.unstubAllGlobals()
    })

    it('un-escapes a private_key stored with literal "\\n" sequences', async () => {
      ctx.getCurrentTenant.mockReturnValue({ tenantId: 't-1' })
      registry.getIntegrationCredential.mockResolvedValue(
        credRow({
          client_email: 'tenant@acme.iam.gserviceaccount.com',
          private_key: '-----BEGIN-----\\nLINE\\n-----END-----',
          merchant_id: 'tenant-merchant-99',
        })
      )
      const { resolveGoogleMerchantCreds } = await import('@/lib/integrations/resolve')
      const creds = await resolveGoogleMerchantCreds()
      expect(creds.privateKey).toBe('-----BEGIN-----\nLINE\n-----END-----')
    })

    it('THROWS when the tenant has no google_merchant row — never falls back to platform env', async () => {
      ctx.getCurrentTenant.mockReturnValue({ tenantId: 't-1' })
      registry.getIntegrationCredential.mockResolvedValue(null)
      const { resolveGoogleMerchantCreds } = await import('@/lib/integrations/resolve')
      await expect(resolveGoogleMerchantCreds()).rejects.toThrow(/not connected/i)
      expect(google.loadGoogleServiceAccount).not.toHaveBeenCalled()
    })

    it('THROWS when the tenant row is not connected — never falls back to platform env', async () => {
      ctx.getCurrentTenant.mockReturnValue({ tenantId: 't-1' })
      registry.getIntegrationCredential.mockResolvedValue(
        credRow(
          {
            client_email: 'x',
            private_key: 'y',
            merchant_id: 'z',
          },
          'disconnected'
        )
      )
      const { resolveGoogleMerchantCreds } = await import('@/lib/integrations/resolve')
      await expect(resolveGoogleMerchantCreds()).rejects.toThrow(/not connected/i)
      expect(google.loadGoogleServiceAccount).not.toHaveBeenCalled()
    })
  })

  describe('resolveAmazonCreds', () => {
    it('falls back to the platform env creds when there is no tenant', async () => {
      const { resolveAmazonCreds } = await import('@/lib/integrations/resolve')
      const creds = await resolveAmazonCreds()
      expect(creds).toEqual({
        clientId: 'env-cid',
        clientSecret: 'env-csecret',
        refreshToken: 'env-rtok',
        sellerId: 'env-seller',
        marketplaceId: 'env-marketplace',
      })
      expect(registry.getIntegrationCredential).toHaveBeenCalledWith('00000000-0000-0000-0000-000000000000', 'amazon_seller')
    })

    it("uses the TENANT's connected amazon_seller creds", async () => {
      ctx.getCurrentTenant.mockReturnValue({ tenantId: 't-1' })
      registry.getIntegrationCredential.mockResolvedValue(
        credRow({
          client_id: 'tenant-cid',
          client_secret: 'tenant-csecret',
          refresh_token: 'tenant-rtok',
          seller_id: 'tenant-seller',
          marketplace_id: 'tenant-marketplace',
        })
      )
      const { resolveAmazonCreds } = await import('@/lib/integrations/resolve')
      const creds = await resolveAmazonCreds()
      expect(registry.getIntegrationCredential).toHaveBeenCalledWith('t-1', 'amazon_seller')
      expect(creds).toEqual({
        clientId: 'tenant-cid',
        clientSecret: 'tenant-csecret',
        refreshToken: 'tenant-rtok',
        sellerId: 'tenant-seller',
        marketplaceId: 'tenant-marketplace',
        spApiHost: process.env.AMAZON_SP_API_HOST || 'https://sellingpartnerapi-eu.amazon.com',
      })
    })

    it('defaults a tenant marketplace_id to env when the row omits it', async () => {
      ctx.getCurrentTenant.mockReturnValue({ tenantId: 't-1' })
      registry.getIntegrationCredential.mockResolvedValue(
        credRow({
          client_id: 'tenant-cid',
          refresh_token: 'tenant-rtok',
        })
      )
      const { resolveAmazonCreds } = await import('@/lib/integrations/resolve')
      const creds = await resolveAmazonCreds()
      expect(creds.clientId).toBe('tenant-cid')
      expect(creds.marketplaceId).toBe('env-marketplace')
      // Missing optional fields degrade to empty strings, not env.
      expect(creds.clientSecret).toBe('')
      expect(creds.sellerId).toBe('')
    })

    it('THROWS for a store whose saved client is the platform app: stores bring their own', async () => {
      process.env.AMAZON_LWA_APP_CLIENT_ID = 'platform-cid'
      ctx.getCurrentTenant.mockReturnValue({ tenantId: 't-1' })
      registry.getIntegrationCredential.mockResolvedValue(credRow({ client_id: 'platform-cid', refresh_token: 'tenant-rtok' }))
      const { resolveAmazonCreds } = await import('@/lib/integrations/resolve')
      await expect(resolveAmazonCreds()).rejects.toThrow(/not connected/i)
      delete process.env.AMAZON_LWA_APP_CLIENT_ID
    })

    it('THROWS when the tenant has no amazon_seller row — never falls back to platform env', async () => {
      ctx.getCurrentTenant.mockReturnValue({ tenantId: 't-1' })
      registry.getIntegrationCredential.mockResolvedValue(null)
      const { resolveAmazonCreds } = await import('@/lib/integrations/resolve')
      await expect(resolveAmazonCreds()).rejects.toThrow(/not connected/i)
    })
  })

  describe('resolveRazorpayCreds', () => {
    const saved = credRow({ key_id: 'rzp_live_own', key_secret: 'own-secret', webhook_secret: 'own-wh' })
    it('falls back to the central account, not a store row, for a store on Route', async () => {
      registry.getIntegrationCredential.mockResolvedValue(saved)
      ownRzp.mockResolvedValue({ rows: [{ own_razorpay: false }] })
      const { resolveRazorpayCreds } = await import('@/lib/integrations/resolve')
      const creds = await resolveRazorpayCreds('t-route')
      expect(creds).toMatchObject({ key_id: 'rzp_live_platform', webhook_secret: 'platform-wh', isOwn: false })
    })

    it('puts Jeffi Stores on the central account without reading the collection mode', async () => {
      ownRzp.mockClear()
      const { resolveRazorpayCreds } = await import('@/lib/integrations/resolve')
      expect(await resolveRazorpayCreds('flagship-id')).toMatchObject({ key_id: 'rzp_live_platform', isOwn: false })
      expect(ownRzp).not.toHaveBeenCalled()
    })

    it('uses the saved keys once the store collects on its own account', async () => {
      registry.getIntegrationCredential.mockResolvedValue(saved)
      ownRzp.mockResolvedValue({ rows: [{ own_razorpay: true }] })
      const { resolveRazorpayCreds, storedRazorpayKeys } = await import('@/lib/integrations/resolve')
      expect(await resolveRazorpayCreds('t-own')).toMatchObject({ key_id: 'rzp_live_own', webhook_secret: 'own-wh', isOwn: true })
      expect(await storedRazorpayKeys('t-route-2')).toMatchObject({ key_id: 'rzp_live_own' })
    })

    it('throws when the collection mode cannot be read', async () => {
      ownRzp.mockRejectedValue(new Error('control plane down'))
      const { resolveRazorpayCreds } = await import('@/lib/integrations/resolve')
      await expect(resolveRazorpayCreds('t-unknown')).rejects.toThrow(/control plane down/)
    })
  })
})
