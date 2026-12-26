import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { createElement, type ReactNode } from 'react'
import { render, screen, cleanup } from '@testing-library/react'
import { tenant360 } from './tenant360-fixtures'

const h = vi.hoisted(() => ({
  loadTenant360: vi.fn(),
  notFound: vi.fn(() => {
    throw new Error('NEXT_NOT_FOUND')
  }),
}))
vi.mock('@controller/lib/owner-support/tenant360', () => ({ loadTenant360: h.loadTenant360 }))
const gate = vi.hoisted(() => ({ supportPageGate: vi.fn<(...a: any[]) => any>(async () => ({ adminId: 'a1', controllerUserId: null, name: 'A', email: null, scopes: [] })) }))
vi.mock('@controller/lib/owner-support/access', () => gate)
vi.mock('next/navigation', () => ({ notFound: h.notFound, useRouter: () => ({ refresh: vi.fn() }), usePathname: () => '/support/tenants/t-1', useSearchParams: () => new URLSearchParams() }))
vi.mock('next/link', () => ({ default: ({ href, children, ...rest }: { href: string; children?: ReactNode }) => createElement('a', { href, ...rest }, children) }))

import Page from '@controller/app/(controller)/controller/support/tenants/[id]/page'
import Loading from '@controller/app/(controller)/controller/support/tenants/[id]/loading'

const page = async () => render(await Page({ params: Promise.resolve({ id: 't1' }) }))

beforeEach(() => h.loadTenant360.mockReset().mockResolvedValue(tenant360()))
afterEach(cleanup)

describe('Tenant 360 page', () => {
  it('renders the header, links and the view', async () => {
    await page()
    expect(h.loadTenant360).toHaveBeenCalledWith('t1')
    expect(screen.getByRole('heading', { level: 1, name: /Latte Cafe/ })).toBeTruthy()
    expect(screen.getByText('latte-cafe · Active')).toBeTruthy()
    expect(screen.getByRole('link', { name: /Support/ }).getAttribute('href')).toBe('/support')
    expect(screen.getByRole('link', { name: 'Store detail' }).getAttribute('href')).toBe('/tenants/t1')
    const store = screen.getByRole('link', { name: 'Storefront' })
    expect(store.getAttribute('href')).toBe('https://latte.example.com')
    expect(store.getAttribute('target')).toBe('_blank')
    expect(store.getAttribute('rel')).toContain('noopener')
    expect(screen.getByRole('link', { name: 'Store admin' }).getAttribute('href')).toBe('https://latte-admin.example.com')
    expect(screen.getByRole('heading', { name: 'Health' })).toBeTruthy()
  })

  it('omits the external links when the urls are unknown', async () => {
    const d = tenant360()
    h.loadTenant360.mockResolvedValue({ ...d, tenant: { ...d.tenant, storeUrl: null, adminUrl: null } })
    await page()
    expect(screen.queryByRole('link', { name: 'Storefront' })).toBeNull()
    expect(screen.queryByRole('link', { name: 'Store admin' })).toBeNull()
  })

  it('is a 404 for an unknown store', async () => {
    h.loadTenant360.mockResolvedValue(null)
    await expect(Page({ params: Promise.resolve({ id: 'nope' }) })).rejects.toThrow('NEXT_NOT_FOUND')
    expect(h.notFound).toHaveBeenCalled()
  })

  it('has a loading skeleton', () => {
    render(<Loading />)
    expect(screen.getByRole('status').getAttribute('aria-busy')).toBe('true')
    expect(screen.getByText('Provisioning')).toBeTruthy()
  })
})
