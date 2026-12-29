import { describe, it, expect, vi, beforeEach } from 'vitest'

// lib/showcase/billing.ts: putting a site on the subscription, with the languages add-on taken along or not.

const applyChange = vi.hoisted(() => vi.fn<(...a: any[]) => any>())
const businessWorkspace = vi.hoisted(() => vi.fn<(...a: any[]) => any>())
const store = vi.hoisted(() => ({ getShowcaseById: vi.fn<(...a: any[]) => any>(), resumeShowcase: vi.fn(), tenantIsUnbilled: vi.fn(async () => false) }))
vi.mock('@controller/lib/billing/subscription', () => ({ applyChange }))
vi.mock('@controller/lib/billing/lines', () => ({ getOpenLine: vi.fn(async () => null) }))
vi.mock('@/lib/showcase/store', () => store)
vi.mock('@/lib/showcase/workspace', () => ({ ensureShowcaseWorkspace: vi.fn(), businessWorkspace }))
vi.mock('@/lib/showcase/host', () => ({ showcaseHost: (slug: string) => `site-${slug}.example.test` }))
vi.mock('@/lib/tenant-registry', () => ({ controlPlanePool: () => ({ query: vi.fn() }), getOwnerById: async () => ({ email: 'owner@example.com', name: 'Owner' }), getOwnerTenants: async () => [] }))
vi.mock('@/lib/tenant-registry/shared', () => ({ ROOT_DOMAIN: 'example.test' }))
vi.mock('@/lib/shared/ecom-emails', () => ({ sendShowcaseEmail: vi.fn() }))
vi.mock('@/lib/email/recipient', () => ({ mailFor: vi.fn() }))

import { addShowcaseToSubscription, showcaseWalletTenant } from '@controller/lib/showcase/billing'

const trialEndsAt = new Date(Date.now() + 3 * 86_400_000).toISOString()
const site = { id: 's1', slug: 'acme', status: 'live', publishedAt: '2026-12-20T00:00:00Z', trialEndsAt, tenantId: 't1', ownerId: 'o1', workspaceSuspended: false }

beforeEach(() => {
  applyChange.mockReset().mockResolvedValue({ status: 'checkout', checkoutUrl: 'https://rzp.example.test/sub' })
  store.getShowcaseById.mockResolvedValue(site)
})

describe('showcaseWalletTenant', () => {
  it('is the site\'s own workspace, else its business\'s, never another business of the owner', async () => {
    expect(await showcaseWalletTenant({ tenantId: 't1', ownerId: 'o1', business: { name: 'Acme' } })).toBe('t1')
    businessWorkspace.mockResolvedValueOnce('t-acme')
    expect(await showcaseWalletTenant({ tenantId: null, ownerId: 'o1', business: { name: 'Acme' } })).toBe('t-acme')
    expect(businessWorkspace).toHaveBeenLastCalledWith('o1', 'Acme')
    businessWorkspace.mockResolvedValueOnce(null)
    expect(await showcaseWalletTenant({ tenantId: null, ownerId: 'o1', business: { name: 'Other Shop' } })).toBeNull()
    businessWorkspace.mockRejectedValueOnce(new Error('db'))
    expect(await showcaseWalletTenant({ tenantId: null, ownerId: 'o1', business: { name: 'Acme' } })).toBeNull()
  })
})

describe('addShowcaseToSubscription', () => {
  it('puts the site on the subscription from the end of its free days', async () => {
    const r = await addShowcaseToSubscription('s1')
    expect(applyChange).toHaveBeenCalledWith('t1', { add: [{ kind: 'showcase_site', ref: 's1', trialEndsAt }] }, { email: 'owner@example.com', name: 'Owner' })
    expect(r).toMatchObject({ ok: false, code: 'checkout', checkoutUrl: 'https://rzp.example.test/sub', error: 'Pay ₹200/month on your subscription to keep site-acme.example.test live.' })
  })

  it('takes the languages along in the same payment, starting with the site', async () => {
    const r = await addShowcaseToSubscription('s1', { languages: true })
    expect(applyChange.mock.calls[0][1]).toEqual({
      add: [
        { kind: 'showcase_site', ref: 's1', trialEndsAt },
        { kind: 'showcase_multilingual', ref: 's1', trialEndsAt },
      ],
    })
    expect(r).toMatchObject({ ok: false, code: 'checkout', error: 'Pay ₹299/month on your subscription to keep site-acme.example.test live.' })
  })

  it('charges nothing for a draft', async () => {
    store.getShowcaseById.mockResolvedValue({ ...site, status: 'draft', publishedAt: null })
    const r = await addShowcaseToSubscription('s1', { languages: true })
    expect(r).toMatchObject({ ok: false, code: 'draft' })
    expect(applyChange).not.toHaveBeenCalled()
  })
})
