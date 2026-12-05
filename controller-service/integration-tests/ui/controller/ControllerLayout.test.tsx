import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen } from '@testing-library/react'

const getAdminSession = vi.fn<(...a: any[]) => any>()
let cookieVal: string | undefined

vi.mock('next/headers', () => ({ cookies: async () => ({ get: () => (cookieVal ? { value: cookieVal } : undefined) }) }))
vi.mock('@/lib/auth/admin-auth', () => ({ getAdminSession: (...a: any[]) => getAdminSession(...a) }))
vi.mock('@/lib/tenancy/get-host', () => ({ getHost: async () => 'controller.test' }))
vi.mock('@/components/admin/security/StepUpGuard', () => ({ default: (p: any) => <i data-testid="step-up" data-endpoint={p.endpoint} /> }))
vi.mock('@controller/components/controller/logout-action', () => ({ controllerLogoutAction: vi.fn() }))
vi.mock('@controller/lib/team-access/github-notice', () => ({ githubNotice: async () => null }))
vi.mock('@/components/i18n/IntlProvider', () => ({ default: ({ children }: { children: React.ReactNode }) => <>{children}</> }))
vi.mock('@controller/components/controller/ControllerShell', () => ({
  default: (p: any) => (
    <div
      data-testid="shell"
      data-name={p.displayName}
      data-initial={p.usernameInitial}
      data-role={p.role}
      data-role-label={p.roleLabel}
      data-collapsed={String(p.initialCollapsed)}
      data-nav={p.navLinks.map((l: any) => l.label).join(',')}
    >
      {p.logoutForm}
      {p.children}
    </div>
  ),
}))

import ControllerLayout from '@controller/components/controller/ControllerLayout'

const renderLayout = async () => render(await ControllerLayout({ children: <p>child</p> }))
const member = (role: string, over: Record<string, unknown> = {}) => ({ adminId: 'u1', role: 'administrator', controller: { userId: 'u1', email: 'asha@jeffi.test', name: 'Asha Rao', role, sessionId: 's1', stepUpAt: null, methods: [], ...over } })

describe('ControllerLayout', () => {
  beforeEach(() => {
    cookieVal = undefined
    getAdminSession.mockReset()
  })

  it('renders only the children without a controller member', async () => {
    getAdminSession.mockResolvedValue(null)
    await renderLayout()
    expect(screen.getByText('child')).toBeInTheDocument()
    expect(screen.queryByTestId('shell')).toBeNull()
    // A session without a controller member (an admin session) gets no shell either.
    getAdminSession.mockResolvedValue({ adminId: 'a', role: 'administrator', email: 'admin@jeffistores.in' })
    await renderLayout()
    expect(screen.queryAllByTestId('shell')).toHaveLength(0)
  })

  it('wraps a member in the shell with name, role, collapsed cookie, logout and step-up', async () => {
    getAdminSession.mockResolvedValue(member('administrator'))
    cookieVal = 'true'
    await renderLayout()
    const shell = screen.getByTestId('shell')
    expect(shell).toHaveAttribute('data-name', 'Asha Rao')
    expect(shell).toHaveAttribute('data-initial', 'A')
    expect(shell).toHaveAttribute('data-role', 'administrator')
    expect(shell).toHaveAttribute('data-role-label', 'Administrator')
    expect(shell).toHaveAttribute('data-collapsed', 'true')
    expect(shell.getAttribute('data-nav')).toContain('Team & access')
    expect(screen.getByTitle('Log out')).toBeInTheDocument()
    expect(screen.getByTestId('step-up')).toHaveAttribute('data-endpoint', '/api/controller/auth/step-up')
  })

  it('hides the links outside the member’s role', async () => {
    getAdminSession.mockResolvedValue(member('developer', { name: null }))
    await renderLayout()
    const shell = screen.getByTestId('shell')
    const nav = shell.getAttribute('data-nav') || ''
    expect(nav).toContain('Overview')
    expect(nav).toContain('Instances')
    expect(nav).not.toContain('Billing')
    expect(nav).not.toContain('Team & access')
    expect(shell).toHaveAttribute('data-name', 'asha@jeffi.test')
    expect(shell).toHaveAttribute('data-role-label', 'Developer')
  })
})
