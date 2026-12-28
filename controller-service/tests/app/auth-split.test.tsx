import { beforeEach, describe, expect, it, vi } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'

const s = vi.hoisted(() => ({ owner: null as { id: string } | null, form: null as Record<string, unknown> | null }))

vi.mock('server-only', () => ({}))
vi.mock('next/headers', () => ({ cookies: async () => ({ get: () => ({ value: 'sid' }) }), headers: async () => new Headers() }))
vi.mock('next/navigation', () => ({
  usePathname: () => '/signup',
  redirect: (to: string) => {
    throw new Error(`redirect ${to}`)
  },
}))
vi.mock('@/lib/auth/owner-session', () => ({ OWNER_COOKIE: 'owner_sid', resolveOwnerSession: async () => s.owner }))
vi.mock('@/lib/tenant-registry', () => ({ listPlans: async () => [{ slug: 'grow' }] }))
vi.mock('@controller/app/(ecom)/ecom/AuthArt', () => ({ default: () => null, authPoints: () => [] }))
vi.mock('@controller/app/(ecom)/ecom/OwnerAuthForm', () => ({
  default: (p: Record<string, unknown>) => {
    s.form = p
    return null
  },
}))

import AuthSplit from '@controller/app/(ecom)/ecom/AuthSplit'

const open = async (p: Parameters<typeof AuthSplit>[0]) => renderToStaticMarkup(await AuthSplit(p))

describe('AuthSplit', () => {
  beforeEach(() => {
    s.owner = null
    s.form = null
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

  it('sends an owner already signed in straight on with it', async () => {
    s.owner = { id: 'o-1' }
    await expect(open({ mode: 'signup', name: 'Asha' })).rejects.toThrow('redirect /onboard?name=Asha')
    await expect(open({ mode: 'signup' })).rejects.toThrow('redirect /dashboard')
  })
})
