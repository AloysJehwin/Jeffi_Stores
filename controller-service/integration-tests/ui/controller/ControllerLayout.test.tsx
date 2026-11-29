import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen } from '@testing-library/react'

const getAdminSession = vi.fn<(...a: any[]) => any>()
const controllerRefusal = vi.fn<(...a: any[]) => any>()
let cookieVal: string | undefined

vi.mock('next/headers', () => ({ cookies: async () => ({ get: () => (cookieVal ? { value: cookieVal } : undefined) }) }))
vi.mock('@/lib/auth/admin-auth', () => ({ getAdminSession: (...a: any[]) => getAdminSession(...a) }))
vi.mock('@/lib/auth/controller-access', () => ({ controllerRefusal: (...a: any[]) => controllerRefusal(...a) }))
vi.mock('@/lib/tenancy/get-host', () => ({ getHost: async () => 'controller.test' }))
vi.mock('@controller/components/controller/logout-action', () => ({ controllerLogoutAction: vi.fn() }))
vi.mock('@controller/components/controller/ControllerShell', () => ({
  default: (p: any) => (
    <div data-testid="shell" data-name={p.displayName} data-initial={p.usernameInitial} data-collapsed={String(p.initialCollapsed)} data-nav={p.navLinks.map((l: any) => l.label).join(',')}>
      {p.logoutForm}
      {p.children}
    </div>
  ),
}))

import ControllerLayout from '@controller/components/controller/ControllerLayout'

const renderLayout = async () => render(await ControllerLayout({ children: <p>child</p> }))

describe('ControllerLayout', () => {
  beforeEach(() => {
    cookieVal = undefined
    getAdminSession.mockReset()
    controllerRefusal.mockReset().mockReturnValue(null)
  })

  it('renders only the children without a session', async () => {
    getAdminSession.mockResolvedValue(null)
    await renderLayout()
    expect(screen.getByText('child')).toBeInTheDocument()
    expect(screen.queryByTestId('shell')).toBeNull()
  })

  it('renders only the children when the caller is refused', async () => {
    getAdminSession.mockResolvedValue({ email: 'x@y.z', role: 'staff', tenantId: 't1' })
    controllerRefusal.mockReturnValue('not allowed')
    await renderLayout()
    expect(screen.queryByTestId('shell')).toBeNull()
    expect(screen.getByText('child')).toBeInTheDocument()
  })

  it('wraps an allowed caller in the shell with name, initial, collapsed cookie and logout', async () => {
    getAdminSession.mockResolvedValue({ email: 'a@b.c', role: 'administrator', tenantId: 'p', first_name: 'Asha', last_name: 'Rao', scopes: [] })
    cookieVal = 'true'
    await renderLayout()
    const shell = screen.getByTestId('shell')
    expect(shell).toHaveAttribute('data-name', 'Asha Rao')
    expect(shell).toHaveAttribute('data-initial', 'A')
    expect(shell).toHaveAttribute('data-collapsed', 'true')
    expect(shell.getAttribute('data-nav')).toContain('Overview')
    expect(screen.getByTitle('Log out')).toBeInTheDocument()
    expect(screen.getByText('child')).toBeInTheDocument()
  })

  it('falls back to Admin and the email initial', async () => {
    getAdminSession.mockResolvedValue({ email: 'zed@b.c', role: 'administrator', tenantId: 'p' })
    await renderLayout()
    const shell = screen.getByTestId('shell')
    expect(shell).toHaveAttribute('data-name', 'Admin')
    expect(shell).toHaveAttribute('data-initial', 'Z')
  })
})
