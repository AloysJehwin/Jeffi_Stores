import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'

vi.mock('@/components/admin/AdminSidebarNav', () => ({
  default: ({ collapsed, navLinks }: any) => <nav data-testid="sidebar" data-collapsed={String(collapsed)}>{navLinks.map((l: any) => l.label).join(',')}</nav>,
}))
vi.mock('@/components/admin/AdminMobileNav', () => ({ default: () => <div /> }))
vi.mock('@controller/components/controller/ControllerSessionWatch', () => ({ default: () => null }))
vi.mock('next/link', () => ({ default: ({ href, children, ...p }: any) => <a href={href} {...p}>{children}</a> }))
vi.mock('@/components/ThemeToggle', () => ({ default: () => <button>theme</button> }))

import ControllerShell from '@controller/components/controller/ControllerShell'

const view = (initialCollapsed = false) =>
  render(
    <ControllerShell
      navLinks={[{ href: '/', label: 'Overview' }, { href: '/billing', label: 'Billing' }]}
      displayName="Asha Rao"
      usernameInitial="A"
      role="administrator"
      scopes={[]}
      host="controller.test"
      logoutForm={<button>Logout</button>}
      initialCollapsed={initialCollapsed}
    >
      <p>page body</p>
    </ControllerShell>,
  )

describe('ControllerShell', () => {
  beforeEach(() => {
    document.cookie = 'controller_sidebar_collapsed=; path=/; max-age=0'
  })

  it('renders the user, nav, logout slot and children', () => {
    view()
    expect(screen.getByText('Asha Rao')).toBeInTheDocument()
    expect(screen.getByText('administrator')).toBeInTheDocument()
    expect(screen.getByTestId('sidebar')).toHaveTextContent('Overview,Billing')
    expect(screen.getByRole('button', { name: 'Logout' })).toBeInTheDocument()
    expect(screen.getByText('page body')).toBeInTheDocument()
  })

  it('toggles the sidebar and remembers it in a cookie', () => {
    view()
    expect(screen.getByTestId('sidebar')).toHaveAttribute('data-collapsed', 'false')
    fireEvent.click(screen.getByTitle('Collapse sidebar'))
    expect(screen.getByTestId('sidebar')).toHaveAttribute('data-collapsed', 'true')
    expect(document.cookie).toContain('controller_sidebar_collapsed=true')
    expect(screen.getByTitle('Expand sidebar')).toBeInTheDocument()
  })

  it('starts collapsed from the initial prop', () => {
    view(true)
    expect(screen.getByTestId('sidebar')).toHaveAttribute('data-collapsed', 'true')
  })
})
