import { beforeEach, describe, expect, it, vi } from 'vitest'

const m = vi.hoisted(() => ({ cookies: {} as Record<string, string>, owner: null as object | null }))
vi.mock('next/headers', () => ({
  cookies: async () => ({ get: (name: string) => (m.cookies[name] ? { value: m.cookies[name] } : undefined) }),
  headers: async () => new Headers(),
}))
vi.mock('next/font/google', () => ({ Fraunces: () => ({ variable: 'font' }), Instrument_Sans: () => ({ variable: 'text' }) }))
vi.mock('next-intl/server', () => ({ getTranslations: async () => (key: string) => key }))
vi.mock('@/components/i18n/IntlProvider', () => ({ default: () => null }))
vi.mock('@/lib/auth/owner-session', () => ({ OWNER_COOKIE: 'owner_sid', resolveOwnerSession: async () => m.owner }))
vi.mock('@controller/app/(ecom)/ecom/EcomNav', () => ({ default: () => null }))
vi.mock('@controller/app/(ecom)/ecom/EcomFooter', () => ({ default: () => null }))

import EcomLayout from '@controller/app/(ecom)/ecom/layout'
import CouponLink from '@controller/app/(ecom)/ecom/CouponLink'
import EcomMain from '@controller/app/(ecom)/ecom/EcomMain'

/** The props of a component in what the layout drew. */
function propsOf(node: any, type: unknown): any {
  if (Array.isArray(node)) return node.map(n => propsOf(n, type)).find(Boolean)
  if (!node?.props) return undefined
  return node.type === type ? node.props : propsOf(node.props.children, type)
}

beforeEach(() => {
  m.cookies = {}
  m.owner = null
})

describe('the portal’s layout and a coupon’s link', () => {
  it('hands on the kept code, and whether the owner is signed in', async () => {
    expect(propsOf(await EcomLayout({ children: null }), CouponLink)).toEqual({ code: null, signedIn: false })
    m.cookies = { jeffi_coupon: 'START50', owner_sid: 's1' }
    m.owner = { email: 'asha@example.com', name: 'Asha' }
    expect(propsOf(await EcomLayout({ children: null }), CouponLink)).toEqual({ code: 'START50', signedIn: true })
  })

  it('has the page name it to a visitor, not to a signed-in owner', async () => {
    m.cookies = { jeffi_coupon: 'START50' }
    expect(propsOf(await EcomLayout({ children: null }), EcomMain)).toMatchObject({ coupon: 'START50' })
    m.owner = { email: 'asha@example.com', name: 'Asha' }
    expect(propsOf(await EcomLayout({ children: null }), EcomMain)).toMatchObject({ coupon: null })
  })

  it('takes no odd value from the cookie', async () => {
    m.cookies = { jeffi_coupon: '<b>' }
    expect(propsOf(await EcomLayout({ children: null }), CouponLink)).toMatchObject({ code: null })
  })
})
