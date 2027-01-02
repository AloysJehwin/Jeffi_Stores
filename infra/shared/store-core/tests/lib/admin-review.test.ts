import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import {
  adminReviewConfig,
  isReviewAccount,
  isReviewAddress,
  reviewCodeFor,
  reviewOtpKey,
  reviewScopes,
  reviewPageAllowed,
  reviewApiAllowed,
  REVIEW_SCOPES,
} from '@/lib/auth/admin-review'
import { FLAGSHIP_TENANT_ID } from '@/lib/tenancy/tenant-context'

const EMAIL = 'reviewer@example.com'
const account = { email: EMAIL, role: 'moderator' }
const headers = (h: Record<string, string> = {}) => new Headers({ 'x-forwarded-host': 'admin.jeffistores.in', ...h })

beforeEach(() => {
  vi.stubEnv('ADMIN_REVIEW_LOGIN_EMAIL', EMAIL)
  vi.stubEnv('ADMIN_REVIEW_LOGIN_CODE', '111111')
  vi.stubEnv('SERVICE_TENANT_SLUG', '')
  vi.stubEnv('PLATFORM_ROOT_DOMAIN', '')
})
afterEach(() => vi.unstubAllEnvs())

describe('adminReviewConfig', () => {
  it('reads a lowercased address and a 6-digit code', () => {
    vi.stubEnv('ADMIN_REVIEW_LOGIN_EMAIL', '  Reviewer@Example.com ')
    expect(adminReviewConfig()).toEqual({ email: EMAIL, code: '111111' })
  })

  it.each([
    ['ADMIN_REVIEW_LOGIN_EMAIL', ''],
    ['ADMIN_REVIEW_LOGIN_EMAIL', 'not-an-email'],
    ['ADMIN_REVIEW_LOGIN_CODE', ''],
    ['ADMIN_REVIEW_LOGIN_CODE', '12345'],
    ['ADMIN_REVIEW_LOGIN_CODE', 'abcdef'],
  ])('is off when %s is "%s"', (name, value) => {
    vi.stubEnv(name, value)
    expect(adminReviewConfig()).toBeNull()
    expect(reviewCodeFor(headers(), account)).toBeNull()
  })

  it("is off on a store's own pods", () => {
    vi.stubEnv('SERVICE_TENANT_SLUG', 'acme')
    expect(adminReviewConfig()).toBeNull()
  })
})

describe('who gets the fixed code', () => {
  it('the configured moderator on the flagship admin host', () => {
    expect(reviewCodeFor(headers(), account)).toBe('111111')
    expect(reviewCodeFor(headers({ 'x-tenant-id': FLAGSHIP_TENANT_ID }), account)).toBe('111111')
  })

  it.each(['super_admin', 'admin', 'service_account', ''])('never the role "%s"', role => {
    expect(reviewCodeFor(headers(), { email: EMAIL, role })).toBeNull()
    expect(isReviewAccount({ email: EMAIL, role })).toBe(false)
  })

  it('no other address', () => {
    expect(reviewCodeFor(headers(), { email: 'someone@example.com', role: 'moderator' })).toBeNull()
    expect(isReviewAddress(headers(), 'someone@example.com')).toBe(false)
  })

  it('never on a store or the controller', () => {
    expect(isReviewAddress(headers({ 'x-tenant-id': '11111111-1111-4111-8111-111111111111' }), EMAIL)).toBe(false)
    expect(isReviewAddress(headers({ 'x-forwarded-host': 'admin-acme.jeffistores.in' }), EMAIL)).toBe(false)
    expect(isReviewAddress(headers({ 'x-forwarded-host': 'admin.acme.com' }), EMAIL)).toBe(false)
    expect(isReviewAddress(headers({ 'x-forwarded-host': 'controller.jeffistores.in' }), EMAIL)).toBe(false)
    expect(isReviewAccount({ ...account, tenantId: '11111111-1111-4111-8111-111111111111' })).toBe(false)
  })

  it('keeps the code under a key no email login can use', () => {
    expect(reviewOtpKey(' Reviewer@Example.com ')).toBe(`admin review:${EMAIL}`)
    expect(reviewOtpKey(EMAIL)).toContain(' ')
  })
})

describe('what a review session reaches', () => {
  it('keeps only review scopes, whatever was granted', () => {
    expect(reviewScopes(['social:read', 'customers:read', 'orders:write', 'settings:write', 'meta_ads:read'])).toEqual(['social:read', 'meta_ads:read'])
    expect(REVIEW_SCOPES.filter(s => /^(customers|orders|financial|payments|settings|team(?!_hub)|dashboard)/.test(s))).toEqual([])
  })

  it('opens the review pages only', () => {
    for (const p of ['/admin/social-posts', '/admin/meta-ads', '/admin/google-ads/campaigns', '/admin/whatsapp', '/admin/data-source', '/admin/drive', '/admin/products/1/edit', '/admin/team-hub', '/admin/login']) {
      expect(reviewPageAllowed(p)).toBe(true)
    }
    for (const p of ['/admin', '/admin/dashboard', '/admin/orders', '/admin/customers/1', '/admin/team', '/admin/settings', '/admin/social-posts-x']) {
      expect(reviewPageAllowed(p)).toBe(false)
    }
  })

  it.each([
    ['GET', '/api/admin/social-posts'],
    ['POST', '/api/admin/social-posts'],
    ['DELETE', '/api/admin/social-posts/1'],
    ['GET', '/api/admin/meta-ads/campaigns'],
    ['POST', '/api/admin/google-ads/sync'],
    ['GET', '/api/admin/google-ads/audiences'],
    ['GET', '/api/admin/integrations/google/connect'],
    ['POST', '/api/admin/data-source/google/connect'],
    ['GET', '/api/admin/products'],
    ['GET', '/api/admin/whatsapp/chats'],
    ['POST', '/api/admin/whatsapp/chats/1/messages'],
    ['POST', '/api/admin/auth/email-otp/verify'],
    ['POST', '/api/admin/logout'],
    ['OPTIONS', '/api/admin/orders'],
    ['GET', '/api/admin/drive'],
    ['POST', '/api/admin/drive/folders'],
    ['POST', '/api/admin/drive/files'],
    ['GET', '/api/admin/drive/files/1/content'],
    ['GET', '/api/admin/drive/google/connect'],
    ['POST', '/api/admin/drive/google/finish'],
    ['POST', '/api/admin/drive/google/disconnect'],
    ['GET', '/api/admin/drive/google/files/1/preview'],
    ['POST', '/api/admin/drive/google/docs'],
    ['POST', '/api/admin/drive/google/save'],
    ['POST', '/api/admin/drive/google/sync/1'],
    ['DELETE', '/api/admin/drive/google/sync/1'],
    ['GET', '/api/admin/team-hub/members'],
    ['POST', '/api/admin/team-hub/meetings'],
    ['DELETE', '/api/admin/team-hub/meetings/1'],
    ['POST', '/api/admin/team-hub/email'],
    ['POST', '/api/admin/team-hub/google/callback'],
    ['POST', '/api/admin/data-source/google/disconnect'],
    ['DELETE', '/api/admin/social/networks/youtube'],
    ['DELETE', '/api/admin/google-ads/connection'],
    ['POST', '/api/admin/merchant/sync'],
  ])('allows %s %s', (method, path) => {
    expect(reviewApiAllowed(path, method)).toBe(true)
  })

  it.each([
    ['GET', '/api/admin/orders'],
    ['GET', '/api/admin/customers'],
    ['GET', '/api/admin/team-hub/channels'],
    ['GET', '/api/admin/team-hub/channels/1/messages'],
    ['GET', '/api/admin/team-hub/search'],
    ['POST', '/api/admin/google-ads/conversions/upload'],
    ['POST', '/api/admin/merchant/console/actions'],
    ['POST', '/api/admin/merchant/console/refresh'],
    ['POST', '/api/admin/merchant/gmc-status/refresh'],
    ['POST', '/api/admin/export/products/google-sheets'],
    ['DELETE', '/api/admin/integrations'],
    ['GET', '/api/admin/payments'],
    ['GET', '/api/admin/users'],
    ['GET', '/api/admin/settings'],
    ['GET', '/api/admin/audit/mail-log'],
    ['GET', '/api/admin/notifications'],
    ['POST', '/api/admin/products'],
    ['GET', '/api/admin/products/1/supplier-details'],
    ['DELETE', '/api/admin/products/1'],
    ['DELETE', '/api/admin/data-source/google'],
    ['DELETE', '/api/admin/integrations/google'],
    ['POST', '/api/admin/social/accounts'],
    ['POST', '/api/admin/social/networks/youtube/manual'],
    ['PUT', '/api/admin/meta-ads/account'],
    ['POST', '/api/admin/google-ads/audiences'],
    ['PUT', '/api/admin/google-ads/alerts'],
    ['POST', '/api/admin/google-ads/digest'],
    ['DELETE', '/api/admin/google-ads/conversions/action'],
    ['POST', '/api/admin/social/autopost'],
    ['GET', '/api/admin/whatsapp/chats/1/context'],
    ['POST', '/api/admin/support/send-document'],
    ['POST', '/api/admin/support/text/order/1'],
    ['GET', '/api/admin/merchant/amazon/orders'],
    ['POST', '/api/admin/session/continue'],
    ['GET', '/api/orders'],
    ['GET', '/api/user/profile'],
    ['PUT', '/api/admin/products/1'],
    ['GET', '/api/admin/drive/people'],
    ['PATCH', '/api/admin/drive/folders/1'],
    ['DELETE', '/api/admin/drive/files/1'],
    ['POST', '/api/admin/drive/files/1/shares'],
    ['POST', '/api/admin/drive/files/1/publish'],
    ['GET', '/api/admin/drive/documents/invoices/1'],
    ['GET', '/api/admin/agent/attach-drive'],
  ])('refuses %s %s', (method, path) => {
    expect(reviewApiAllowed(path, method)).toBe(false)
  })
})
