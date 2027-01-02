import { describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'

const notFound = vi.hoisted(() => vi.fn(() => { throw new Error('NEXT_NOT_FOUND') }))
vi.mock('next/navigation', () => ({ notFound, usePathname: () => '/dashboard/nowhere', useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }) }))

import DashboardNotFound from '@controller/app/(ecom)/ecom/dashboard/not-found'
import MissingDashboardPage from '@controller/app/(ecom)/ecom/dashboard/[...missing]/page'

describe('a dashboard address that leads nowhere', () => {
  it('is answered inside the dashboard, with the way back', async () => {
    expect(() => MissingDashboardPage()).toThrow('NEXT_NOT_FOUND')
    render(await DashboardNotFound())
    expect(screen.getByRole('heading', { level: 1 }).textContent).toContain('Page not found')
    expect(screen.getByRole('link', { name: 'Go to your dashboard' }).getAttribute('href')).toBe('/dashboard')
  })
})
