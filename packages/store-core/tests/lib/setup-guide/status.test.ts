import { describe, it, expect, vi } from 'vitest'

vi.mock('@/lib/shared/db', () => ({ query: vi.fn(), queryMany: vi.fn(), queryOne: vi.fn() }))
vi.mock('@/lib/tenant-registry', () => ({ controlPlanePool: () => ({ query: vi.fn() }), getIntegrationCredential: vi.fn() }))

import { RESOLVERS, detectAll, visibleSteps, platformStatus, type StatusContext } from '@/lib/setup-guide/status'
import { mergeStatus } from '@/lib/setup-guide/progress'
import { STEPS, PLATFORM_ITEMS } from '@/lib/setup-guide/registry'
import { HOW_TO } from '@/lib/setup-guide/how-to'
import { HOW_TO_ABROAD } from '@/lib/setup-guide/how-to-abroad'
import { INDIA_ONLY_SETUP_STEPS } from '@/lib/region/country-policy'
import { defaultsForCountry } from '@/lib/region/store-region'

const T = '11111111-1111-1111-1111-111111111111'

/** A freshly provisioned store: only what provisioning/seed.ts writes, nothing connected. */
function seededStore(over: Partial<StatusContext> = {}): StatusContext {
  return {
    tenantId: T,
    now: new Date('2026-11-07T00:00:00Z'),
    settings: async () => ({ business_name: 'Acme', business_email: 'owner@crm.test' }),
    credentials: async () => [],
    kyc: async () => null,
    bank: async () => null,
    tenantRow: async () => ({ razorpay_linked_account_id: null, own_razorpay: false }),
    razorpay: async () => ({ kind: 'route', ownFlag: false, keysSet: false, lastWebhookAt: null }),
    shipping: async () => ({ ok: true, mode: 'platform' }),
    pickupLocations: async () => 0,
    codEnabled: async () => true,
    messagingLocks: async () => ({}),
    wallet: async () => null,
    domains: async () => [],
    activeAdmins: async () => 1,
    categories: async () => [{ description: 'Starter category for Apparel. Edit or remove it at any time.' }],
    brands: async () => 0,
    products: async () => ({ total: 10, withImages: 0 }),
    heroSlides: async () => [
      { image_url: null, video_url: null },
      { image_url: '', video_url: null },
    ],
    gsheet: async () => ({ state: 'not_connected' }),
    whatsappTemplates: async () => ({ approved: 0, total: 3 }),
    merchant: async () => ({ connected: false, lastStatus: null }),
    amazon: async () => false,
    marketplace: async () => null,
    enquirySources: async () => [],
    lastImport: async () => null,
    googleAds: async () => ({ connected: false, pendingAccount: false }),
    amazonAds: async () => null,
    metaAds: async () => null,
    social: async () => [],
    alerts: async () => [],
    serviceAccounts: async () => 0,
    cliTokens: async () => 0,
    ...over,
  }
}

const run = (id: string, ctx: StatusContext) => RESOLVERS[id](ctx)

describe('setup guide: placeholder data from provisioning does not count', () => {
  it('shows the seeded catalogue and hero items as todo, not done', async () => {
    const ctx = seededStore()
    expect((await run('categories', ctx)).status).toBe('todo')
    expect((await run('products', ctx)).status).toBe('todo')
    expect((await run('hero', ctx)).status).toBe('todo')
    expect((await run('brands', ctx)).status).toBe('todo')
    expect((await run('categories', ctx)).detail).toMatch(/starter/i)
  })

  it('counts a real category, a product with an image and a banner with an image', async () => {
    const ctx = seededStore({
      categories: async () => [{ description: 'Starter category for Apparel. Edit or remove it at any time.' }, { description: 'Our shirts' }],
      products: async () => ({ total: 12, withImages: 2 }),
      heroSlides: async () => [{ image_url: null, video_url: null }, { image_url: 'https://cdn.crm.test/hero.jpg', video_url: null }],
      brands: async () => 1,
    })
    expect((await run('categories', ctx)).status).toBe('done')
    expect(await run('products', ctx)).toEqual({ status: 'done', detail: '2 of 12 products have images' })
    expect((await run('hero', ctx)).status).toBe('done')
    expect((await run('brands', ctx)).status).toBe('done')
  })

  it('asks a store in the EU for the phone number and email its legal notice must show', async () => {
    const named = { business_legal_name: 'Acme GmbH', business_address: 'Musterstr. 1' }
    const step = (country: string, settings: Record<string, string>) =>
      run('legal-details', seededStore({ tenantId: null, region: { isIndia: country === 'IN', country }, settings: async () => ({ ...named, ...settings }) }))
    expect(await step('DE', {})).toEqual({ status: 'todo', detail: 'Missing: email, phone number' })
    expect(await step('DE', { business_email: 'hallo@crm.test', business_phone: '12' })).toEqual({ status: 'todo', detail: 'Missing: phone number' })
    expect((await step('DE', { business_email: 'hallo@crm.test', business_phone: '+49 30 1234567' })).status).toBe('done')
    // The UK keeps the notice without the phone; India and the US have none.
    expect(await step('GB', {})).toEqual({ status: 'todo', detail: 'Missing: email' })
    expect((await step('US', {})).status).toBe('done')
    expect((await step('IN', {})).status).toBe('done')
  })

  it('a fresh store is mostly todo, and nothing is wrongly done', async () => {
    const d = await detectAll(seededStore(), visibleSteps(T, null))
    expect(d['store-identity']).toEqual({ status: 'todo', detail: 'Missing: logo' })
    expect(d.razorpay.status).toBe('done')
    expect(d.delhivery).toEqual({ status: 'todo', detail: 'Add a pickup location' })
    expect(d['kyc-bank'].status).toBe('todo')
    expect(d['google-ads'].status).toBe('todo')
  })

  it('calls the courier step done on the platform account only while the platform holds its key', async () => {
    const pickup = { pickupLocations: async () => 1 }
    expect(await run('delhivery', seededStore({ ...pickup, platformDelhivery: async () => true }))).toEqual({ status: 'done', detail: 'Platform Delhivery account' })
    expect(await run('delhivery', seededStore({ ...pickup, platformDelhivery: async () => false }))).toEqual({
      status: 'todo',
      detail: "Connect your own Delhivery account: the platform account can't book deliveries yet",
    })
    // A store on its own account doesn't need the platform's key.
    const own = seededStore({ ...pickup, shipping: async () => ({ ok: true, mode: 'own' }), platformDelhivery: async () => false })
    expect(await run('delhivery', own)).toEqual({ status: 'done', detail: 'Your own Delhivery account' })
  })
})

describe('setup guide: detected states', () => {
  it('flags an expiring Meta Ads token and a picked-but-unchosen account', async () => {
    const soon = seededStore({ metaAds: async () => ({ adAccountId: 'act_1', tokenExpiresAt: '2026-11-10T00:00:00Z', capi: true }) })
    expect((await run('meta-ads', soon)).status).toBe('needs_attention')
    const pending = seededStore({ metaAds: async () => ({ adAccountId: null, tokenExpiresAt: null, capi: false }) })
    expect((await run('meta-ads', pending)).detail).toMatch(/Choose the ad account/)
  })

  it('an open critical channel alert needs attention even when connected', async () => {
    const ctx = seededStore({ amazon: async () => true, alerts: async () => [{ severity: 'critical', status: 'open', title: 'Listings suppressed' }] })
    expect(await run('amazon', ctx)).toEqual({ status: 'needs_attention', detail: 'Listings suppressed' })
  })

  it('marketplaces in mock mode wait for the first live call', async () => {
    const ctx = seededStore({ marketplace: async () => ({ mode: 'mock' }) })
    expect((await run('myntra', ctx)).status).toBe('in_progress')
  })

  it('follows the sites enquiries come from: none, not heard of yet, a key they refuse, working', async () => {
    const site = (name: string, over: { problem?: string; heard?: boolean } = {}) => ({ name, problem: null, heard: false, ...over })
    const step = (...on: ReturnType<typeof site>[]) => run('enquiries', seededStore({ enquirySources: async () => on }))
    expect(await step()).toEqual({ status: 'todo', detail: undefined })
    expect(await step(site('JustDial'))).toEqual({ status: 'in_progress', detail: 'JustDial: waiting for the first enquiry' })
    expect(await step(site('IndiaMART', { heard: true }), site('TradeIndia', { problem: 'key' }))).toEqual({
      status: 'needs_attention',
      detail: 'TradeIndia does not take the key or the details you entered',
    })
    // A site that is down for a while is nothing for the store to do.
    expect(await step(site('IndiaMART', { heard: true, problem: 'down' }), site('JustDial'))).toEqual({ status: 'done', detail: 'IndiaMART' })
  })

  it('validates the GSTIN pattern', async () => {
    const bad = seededStore({ settings: async () => ({ business_gstin: '22AAAAA0000A1Z', feature_gst_enabled: 'true' }) })
    expect((await run('gstin', bad)).status).toBe('needs_attention')
    const good = seededStore({ settings: async () => ({ business_gstin: '22AAAAA0000A1Z5', feature_gst_enabled: 'true' }) })
    expect((await run('gstin', good)).status).toBe('done')
  })

  it('one failing check does not fail the rest', async () => {
    const d = await detectAll(seededStore({ brands: async () => Promise.reject(new Error('db down')) }), STEPS.filter(s => ['brands', 'email'].includes(s.id)))
    expect(d.brands).toEqual({ status: 'todo', detail: 'Could not check right now' })
    expect(d.email.status).toBe('done')
  })

  it('asks for the store’s own app before push, without pointing at a field the guide lacks', async () => {
    const r = await run('push', seededStore({ messagingLocks: async () => ({ push: 'app' }) }))
    expect(r.status).toBe('todo')
    expect(r.detail).toMatch(/own mobile app/)
    expect(r.detail).not.toMatch(/above/)
    expect(HOW_TO.push.steps.join(' ')).not.toMatch(/build ID/)
  })

  it('has a resolver and a walkthrough for every step', () => {
    expect(STEPS.filter(s => !RESOLVERS[s.id]).map(s => s.id)).toEqual([])
    expect(new Set(STEPS.map(s => s.id)).size).toBe(STEPS.length)
    expect(STEPS.filter(s => !HOW_TO[s.id]?.steps.length).map(s => s.id)).toEqual([])
    expect(Object.keys(HOW_TO).filter(id => !STEPS.some(s => s.id === id))).toEqual([])
  })
})

describe('setup guide: manual state', () => {
  it('fills in only where the app sees nothing; a detected state wins', () => {
    expect(mergeStatus('done', 'applied')).toBe('done')
    expect(mergeStatus('needs_attention', 'skipped')).toBe('needs_attention')
    expect(mergeStatus('in_progress', 'approved')).toBe('in_progress')
    expect(mergeStatus('todo', 'applied')).toBe('in_progress')
    expect(mergeStatus('todo', 'approved')).toBe('done')
    expect(mergeStatus('todo', 'skipped')).toBe('skipped')
    expect(mergeStatus('todo', null)).toBe('todo')
  })

  it('platform items: missing keys with an approval need attention; key-only items are done with keys', () => {
    const meta = PLATFORM_ITEMS.find(i => i.id === 'meta-app')!
    expect(platformStatus(meta, 'approved', {})).toBe('needs_attention')
    expect(platformStatus(meta, 'applied', { META_APP_ID: '1', META_APP_SECRET: 's' })).toBe('in_progress')
    expect(platformStatus(meta, null, { META_APP_ID: '1', META_APP_SECRET: 's' })).toBe('todo')
    const x = PLATFORM_ITEMS.find(i => i.id === 'x-api')!
    expect(platformStatus(x, null, { X_CLIENT_ID: '1', X_CLIENT_SECRET: 's' })).toBe('done')
  })
})

describe('setup guide: visibility', () => {
  it('hides steps the plan does not sell, and store-only steps on the flagship', () => {
    const basic = new Set(['settings:read', 'orders:read', 'products:read', 'categories:read', 'brands:read', 'delhivery:read'])
    const ids = visibleSteps(T, basic).map(s => s.id)
    expect(ids).toContain('razorpay')
    expect(ids).toContain('wallet')
    expect(ids).not.toContain('google-ads')
    expect(ids).not.toContain('myntra')
    const flagship = visibleSteps(null, null).map(s => s.id)
    expect(flagship).toContain('google-ads')
    expect(flagship).not.toContain('kyc-bank')
    expect(flagship).not.toContain('custom-domain')
  })

  it('hides the India-only steps outside India, and only there', () => {
    expect(INDIA_ONLY_SETUP_STEPS.filter(id => !STEPS.some(s => s.id === id))).toEqual([])
    const all = visibleSteps(T, null).map(s => s.id)
    expect(visibleSteps(T, null, { isIndia: true }).map(s => s.id)).toEqual(all)
    const abroad = visibleSteps(T, null, { isIndia: false }).map(s => s.id)
    expect(abroad).toEqual(all.filter(id => !INDIA_ONLY_SETUP_STEPS.includes(id)))
    expect(abroad).toContain('products')
    expect(abroad).toContain('wallet')
  })

  it('asks a store abroad for a shipping zone on the zones page, where India keeps its shipping charges', async () => {
    const india = visibleSteps(T, null, { isIndia: true }).find(s => s.id === 'shipping-rates')
    expect(india).toMatchObject({ title: 'Shipping charges', href: '/admin/settings/site-controls?tab=orders', optional: true })
    const abroad = visibleSteps(T, null, { isIndia: false }).find(s => s.id === 'shipping-rates')
    expect(abroad).toMatchObject({ title: 'Shipping zones', textId: 'shipping-rates-abroad', href: '/admin/settings/shipping', optional: false })
    expect(india?.textId).toBeUndefined()
    expect(HOW_TO_ABROAD['shipping-rates'].steps[0]).toContain('Shipping zones')

    const zones = vi.fn(async () => 0)
    expect(await run('shipping-rates', seededStore({ region: { isIndia: true }, activeZones: zones }))).toEqual({ status: 'todo', detail: 'Using the default shipping charges' })
    expect(zones).not.toHaveBeenCalled()
    expect(await run('shipping-rates', seededStore({ region: { isIndia: false }, activeZones: zones }))).toEqual({
      status: 'todo',
      detail: 'Add a shipping zone: checkout refuses every address until you do',
    })
    zones.mockResolvedValue(2)
    expect((await run('shipping-rates', seededStore({ region: { isIndia: false }, activeZones: zones }))).status).toBe('done')
  })
})

describe('setup guide: stores abroad', () => {
  const abroad = { isIndia: false }
  const paypal = { id: 'pp1', type: 'paypal', name: 'PayPal', payee: { account: 'shop@example.com' }, enabled: true }
  const methods = (...m: unknown[]) => JSON.stringify(m)

  it('asks a store abroad how customers pay it, in place of the Indian KYC and payout account', () => {
    const india = visibleSteps(T, null, { isIndia: true }).find(s => s.id === 'kyc-bank')
    expect(india).toMatchObject({ title: 'KYC and payout bank account', href: 'owner:/dashboard/payouts', scope: null })
    expect(india?.textId).toBeUndefined()
    expect(visibleSteps(T, null, abroad).find(s => s.id === 'kyc-bank')).toMatchObject({
      title: 'How customers pay you',
      textId: 'kyc-bank-abroad',
      href: '/admin/settings/site-controls?tab=payments',
      scope: 'settings:read',
      optional: false,
    })
  })

  it('is done abroad only once checkout offers a way to pay, and reads no KYC there', async () => {
    const kyc = vi.fn(async () => null)
    const store = (settings: Record<string, string>) => seededStore({ region: abroad, kyc, settings: async () => settings })
    const none = { status: 'todo', detail: 'Add a way to pay: checkout offers none until you do' }
    expect(await run('kyc-bank', store({}))).toEqual(none)
    expect(await run('kyc-bank', store({ manual_payment_methods: methods(paypal) }))).toEqual({
      status: 'todo',
      detail: 'Turn on "Offer these methods at checkout": customers can’t pay until you do',
    })
    const unusable = methods({ ...paypal, enabled: false }, { ...paypal, id: 'pp2', payee: {} })
    expect(await run('kyc-bank', store({ feature_manual_payments_enabled: 'true', manual_payment_methods: unusable }))).toEqual(none)
    expect(await run('kyc-bank', store({ feature_manual_payments_enabled: 'true', manual_payment_methods: methods(paypal) }))).toEqual({ status: 'done' })
    expect(kyc).not.toHaveBeenCalled()

    expect(await run('kyc-bank', seededStore({ region: { isIndia: true }, kyc }))).toEqual({ status: 'todo', detail: 'Submit KYC in the owner portal' })
    expect(kyc).toHaveBeenCalledTimes(1)
  })

  it('asks a store abroad for an invoice prefix and seal only, where India also needs its bank account', async () => {
    const step = visibleSteps(T, null, abroad).find(s => s.id === 'invoice-setup')
    expect(step).toMatchObject({ title: 'Invoice prefix and seal', textId: 'invoice-setup-abroad' })
    expect(step?.why).not.toMatch(/bank/i)
    expect(visibleSteps(T, null, { isIndia: true }).find(s => s.id === 'invoice-setup')?.textId).toBeUndefined()

    const settings = async () => ({ invoice_prefix: 'ABC/', business_seal_url: 'https://cdn.test/seal.png' })
    expect(await run('invoice-setup', seededStore({ settings }))).toEqual({ status: 'todo', detail: 'Missing: bank account' })
    expect(await run('invoice-setup', seededStore({ region: abroad, settings }))).toEqual({ status: 'done' })
    expect(await run('invoice-setup', seededStore({ region: abroad, settings: async () => ({ invoice_prefix: 'ABC/' }) }))).toEqual({
      status: 'todo',
      detail: 'Missing: seal',
    })
  })

  it('names neither shipments nor marketplaces to a store abroad on the wallet and brand steps', () => {
    const why = (india: boolean, id: string) => visibleSteps(T, null, { isIndia: india }).find(s => s.id === id)
    expect(why(true, 'wallet')?.textId).toBeUndefined()
    expect(why(false, 'wallet')).toMatchObject({ title: 'Wallet balance', textId: 'wallet-abroad' })
    expect(why(false, 'wallet')?.why).not.toMatch(/shipment|courier/i)
    expect(why(true, 'brands')?.textId).toBeUndefined()
    expect(why(false, 'brands')).toMatchObject({ title: 'At least one brand', textId: 'brands-abroad' })
    expect(why(false, 'brands')?.why).not.toMatch(/marketplace/i)
  })

  it('walks a store abroad through without Indian forms, numbers or ways to pay', () => {
    const indian = /\b(GST|GSTIN|PAN|IFSC|UPI|INR|MRP|HSN|Razorpay|India)\b|[Pp]incode|net banking|₹/
    const words = (id: string) => {
      const h = HOW_TO_ABROAD[id]
      return [...(h.before ?? []), ...h.steps, ...(h.notes ?? []), h.wait ?? '', ...(h.links ?? []).map(l => l.label)].join('\n')
    }
    for (const id of ['legal-details', 'invoice-setup', 'google-tag', 'kyc-bank', 'wallet', 'products', 'brands']) {
      expect(HOW_TO_ABROAD[id]).not.toEqual(HOW_TO[id])
      expect(words(id)).not.toMatch(indian)
    }
    expect(HOW_TO_ABROAD['kyc-bank'].steps[0]).toContain('Other ways to pay')
    expect(words('wallet')).not.toMatch(/\b(card|add money)\b/i)
    expect(words('brands')).not.toMatch(/Amazon|marketplace/i)
    expect(Object.keys(HOW_TO_ABROAD).filter(id => !STEPS.some(s => s.id === id))).toEqual([])
    expect(STEPS.filter(s => s.abroad && !HOW_TO_ABROAD[s.id]).map(s => s.id)).toEqual([])
  })

  it('says what a low wallet stops: no courier labels abroad', async () => {
    const low = { wallet: async () => ({ balance: 0, minBalance: 100 }) }
    expect((await run('wallet', seededStore(low as never))).detail).toContain('keep shipping and messaging running')
    expect((await run('wallet', seededStore({ ...low, region: { country: 'DE', isIndia: false, ...defaultsForCountry('DE') } } as never))).detail).toContain('keep AI and messaging running')
  })

  it('writes the balance in the wallet currency, the minus before the sign', async () => {
    const at = async (w: object) => (await run('wallet', seededStore({ wallet: async () => w } as never))).detail
    expect(await at({ balance: 1234.4, minBalance: 100 })).toContain('Balance ₹1,234')
    expect(await at({ balance: -2, minBalance: 100 })).toContain('Balance -₹2.')
    expect(await at({ balance: 1234.5, minBalance: 100, currency: 'EUR' })).toContain('Balance €1,234.50')
  })
})
