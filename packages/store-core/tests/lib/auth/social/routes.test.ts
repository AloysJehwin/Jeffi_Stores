import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'

// Sign-in with a provider comes back to the shop page it left from, in the language of that page.

const m = vi.hoisted(() => {
  process.env.JWT_SECRET = 'test-secret-that-is-long-enough-for-hs256'
  return { jar: new Map<string, string>(), find: vi.fn(), signIn: vi.fn() }
})
vi.mock('next/headers', () => ({
  cookies: async () => ({
    get: (name: string) => (m.jar.has(name) ? { value: m.jar.get(name) } : undefined),
    set: (name: string, value: string) => void m.jar.set(name, value),
  }),
}))
vi.mock('@/lib/integrations/owner', () => ({ credentialOwnerId: async () => 'owner' }))
vi.mock('@/lib/auth/social/config', () => ({ listSignInMethods: vi.fn(), readSocialCredentials: async () => ({ clientId: 'c', clientSecret: 's' }) }))
vi.mock('@/lib/auth/social/providers', () => ({
  SOCIAL_PROVIDER_MODULES: {
    google: {
      authorizeUrl: ({ state }: { state: string }) => `https://provider.example/authorize?state=${encodeURIComponent(state)}`,
      exchange: async () => ({ subject: 'sub-1', email: 'jonas@example.com', emailVerified: true }),
    },
  },
}))
vi.mock('@/lib/auth/social/account', () => ({ completeSocialSignup: vi.fn(), findSocialUser: m.find, signInSocialUser: m.signIn }))

import { socialCallbackGET, socialStartGET } from '@/lib/auth/social/routes'

const ctx = { params: Promise.resolve({ provider: 'google' }) }
const ask = (path: string) => new NextRequest(`https://shop.example${path}`, { headers: { host: 'shop.example' } })

/** Leaves from a page and comes back from the provider; where the shop sends the browser then. */
async function roundTrip(redirect: string, answer = 'code=abc', portal = 'store') {
  const start = await socialStartGET(ask(`/api/auth/oauth/google/start?portal=${portal}&redirect=${encodeURIComponent(redirect)}`), ctx)
  const state = new URL(start.headers.get('location')!).searchParams.get('state')!
  const back = await socialCallbackGET(ask(`/api/auth/oauth/google/callback?${answer}&state=${encodeURIComponent(state)}`), ctx)
  return back.headers.get('location')
}

beforeEach(() => {
  m.jar.clear()
  m.find.mockReset().mockResolvedValue(null)
  m.signIn.mockReset().mockResolvedValue({ status: 'ok' })
})

describe('the way back from a provider', () => {
  it('opens the sign-up in the language of the page', async () => {
    expect(await roundTrip('/de')).toBe('/de/signup?oauth=google&from=login&redirect=%2Fde')
    expect(await roundTrip('/de/checkout?step=2')).toBe('/de/signup?oauth=google&from=login&redirect=%2Fde%2Fcheckout%3Fstep%3D2')
    expect(await roundTrip('/de?ref=mail')).toBe('/de/signup?oauth=google&from=login&redirect=%2Fde%3Fref%3Dmail')
  })

  it('finishes the sign-in, and says what failed, in it too', async () => {
    m.find.mockResolvedValue({ id: 'u1' })
    expect(await roundTrip('/de/cart')).toBe('/de/login?oauth=done&redirect=%2Fde%2Fcart')
    expect(await roundTrip('/de/cart', 'error=access_denied')).toBe('/de/login?oauth_error=cancelled&redirect=%2Fde%2Fcart')
  })

  it('stays as it was in the first language of the store and on the business portal', async () => {
    expect(await roundTrip('/')).toBe('/signup?oauth=google&from=login')
    expect(await roundTrip('/cart')).toBe('/signup?oauth=google&from=login&redirect=%2Fcart')
    expect(await roundTrip('/business/orders', 'code=abc', 'business')).toBe('/business/signup?oauth=google&from=login&redirect=%2Fbusiness%2Forders')
  })
})
