import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'

const s = vi.hoisted(() => ({
  owner: null as { id: string; phone?: string } | null,
  form: null as Record<string, unknown> | null,
  choice: null as Record<string, unknown> | null,
  rows: [] as unknown[],
  query: vi.fn(),
}))

vi.mock('server-only', () => ({}))
vi.mock('next/headers', () => ({ cookies: async () => ({ get: () => ({ value: 'sid' }) }), headers: async () => new Headers() }))
vi.mock('next/navigation', () => ({
  usePathname: () => '/signup',
  redirect: (to: string) => {
    throw new Error(`redirect ${to}`)
  },
}))
vi.mock('@/lib/auth/owner-session', () => ({ OWNER_COOKIE: 'owner_sid', resolveOwnerSession: async () => s.owner }))
vi.mock('@/lib/tenant-registry', () => ({
  listPlans: async () => [{ slug: 'grow' }],
  controlPlanePool: () => ({ query: s.query }),
  normalizeOwnerPhone: (raw: string) => {
    const d = String(raw ?? '').replace(/\D/g, '').replace(/^91(?=\d{10}$)/, '')
    return /^[6-9]\d{9}$/.test(d) ? { e164: `+91${d}`, local: d } : null
  },
  ownerPhoneE164: (raw: string) => raw,
}))
vi.mock('@/lib/messaging/short-links', () => ({ smsShortUrl: async (u: string) => u }))
vi.mock('@controller/app/(ecom)/ecom/AuthArt', () => ({ default: () => null, authPoints: () => [] }))
vi.mock('@controller/app/(ecom)/ecom/OwnerAuthForm', () => ({
  default: (p: Record<string, unknown>) => {
    s.form = p
    return null
  },
}))
vi.mock('@controller/app/(ecom)/ecom/_auth/LinkChoice', () => ({
  default: (p: Record<string, unknown>) => {
    s.choice = p
    return null
  },
}))

import AuthSplit from '@controller/app/(ecom)/ecom/AuthSplit'
import { ownerSignInPage } from '@controller/lib/ecom/sign-in-link'

const open = async (p: Parameters<typeof AuthSplit>[0]) => renderToStaticMarkup(await AuthSplit(p))

describe('AuthSplit', () => {
  beforeEach(() => {
    s.owner = null
    s.form = null
    s.choice = null
    s.query.mockReset()
    s.query.mockImplementation(async () => ({ rows: s.rows }))
    s.rows = []
  })

  it('carries the shop name typed on the first page to the store step', async () => {
    await open({ mode: 'signup', name: '  Asha   & Sons ' })
    expect(s.form).toMatchObject({ mode: 'signup', onboardQuery: 'name=Asha%20%26%20Sons' })
  })

  it('carries it next to a plan picked on the pricing page', async () => {
    await open({ mode: 'signin', plan: 'grow', interval: 'yearly', name: 'Asha' })
    expect(s.form).toMatchObject({ onboardQuery: 'plan=grow&interval=yearly&name=Asha' })
  })

  it('leaves it out of a Showcase sign-up, and takes no blank name', async () => {
    await open({ mode: 'signup', service: 'showcase', name: 'Asha' })
    expect(s.form).toMatchObject({ onboardQuery: 'service=showcase' })
    await open({ mode: 'signup', name: ' \n ' })
    expect(s.form).toMatchObject({ onboardQuery: null })
  })

  it('carries a store chosen before, with its name, so the sign-up opens on the store', async () => {
    await open({ mode: 'signup', service: 'store', name: 'Asha' })
    expect(s.form).toMatchObject({ onboardQuery: 'service=store&name=Asha' })
    await open({ mode: 'signup', service: 'anything' })
    expect(s.form).toMatchObject({ onboardQuery: null })
  })

  it('sends an owner already signed in straight on with it', async () => {
    s.owner = { id: 'o-1' }
    await expect(open({ mode: 'signup', name: 'Asha' })).rejects.toThrow('redirect /onboard?name=Asha')
    await expect(open({ mode: 'signup' })).rejects.toThrow('redirect /dashboard')
  })

  // A link as the database holds it: the page to land on is sealed under the link's own code.
  let code = ''
  let live = { phone: '+919876543210', next_path: '', sends: 3 }
  beforeAll(async () => {
    s.query.mockImplementation(async () => ({ rows: [] }))
    code = new URL(await ownerSignInPage({ phone: live.phone, next: '/dashboard/showcase/s-1' })).searchParams.get('k')!
    live = { ...live, next_path: s.query.mock.calls.at(-1)![1][2] }
  })

  it('a sign-in link fills the form with the number masked and lands on its page', async () => {
    s.rows = [live]
    await open({ mode: 'signin', k: code })
    expect(s.form).toMatchObject({ returnTo: '/dashboard/showcase/s-1', link: { code, masked: '••••••3210', codes: true }, linkEnded: false })
    expect(JSON.stringify(s.form)).not.toMatch(/98765/)
  })

  it('an unknown, ended or used-up link opens the plain form, which says the link has ended', async () => {
    await open({ mode: 'signin', k: code })
    expect(s.form).toMatchObject({ link: null, returnTo: null, linkEnded: true })
    s.rows = [{ ...live, sends: 10 }]
    await open({ mode: 'signin', k: code })
    expect(s.form).toMatchObject({ link: null, returnTo: null, linkEnded: true })
    s.query.mockClear()
    await open({ mode: 'signin', k: 'not a code' })
    expect(s.query).not.toHaveBeenCalled()
    await open({ mode: 'signin' })
    expect(s.form).toMatchObject({ linkEnded: false })
  })

  it("signed in already: the link's page only for the owner it was made for", async () => {
    s.rows = [live]
    s.owner = { id: 'o-1', phone: '+919876543210' }
    await expect(open({ mode: 'signin', k: code })).rejects.toThrow('redirect /dashboard/showcase/s-1')
    // An ended link sends any signed-in owner on as before.
    s.rows = []
    s.owner = { id: 'o-2', phone: '+919999999999' }
    await expect(open({ mode: 'signin', k: code })).rejects.toThrow(/^redirect \/dashboard$/)
  })

  it('another account, or one without a number, chooses: the number ending in its last four digits, or staying', async () => {
    s.rows = [live]
    for (const owner of [{ id: 'o-2', phone: '+919999999999' }, { id: 'o-3' }]) {
      s.owner = owner
      s.choice = null
      await open({ mode: 'signin', k: code })
      expect(s.choice).toEqual({ last4: '3210', stay: '/dashboard' })
    }
    expect(s.form).toBeNull()
    expect(JSON.stringify(s.choice)).not.toMatch(/98765/)
  })

  it("?next= returns to our own pages only, a store preview's 'make this my store' among them", async () => {
    const take = `/store-preview/${'p'.repeat(22)}/take`
    await open({ mode: 'signin', next: take })
    expect(s.form).toMatchObject({ returnTo: take })
    for (const next of ['//evil.test', 'https://evil.test/dashboard', '/admin']) {
      await open({ mode: 'signin', next })
      expect(s.form).toMatchObject({ returnTo: null })
    }
  })
})
