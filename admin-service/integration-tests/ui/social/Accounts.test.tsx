import { describe, it, expect, vi } from 'vitest'
import { render, screen } from '@testing-library/react'

vi.mock('@/contexts/ToastContext', () => ({ useToast: () => ({ showToast: vi.fn() }) }))
vi.mock('@/components/admin/kit/skeleton', () => ({ LoadingSection: () => <div>loading</div>, LoadingLines: () => <div /> }))
vi.mock('@/components/admin/channels/ui', () => ({
  api: vi.fn(),
  btnGhost: '',
  btnPrimary: '',
  inputCls: '',
  when: (v: string) => v,
  Badge: ({ children }: any) => <span>{children}</span>,
  Section: ({ title, children }: any) => (
    <section>
      <h3>{title}</h3>
      {children}
    </section>
  ),
}))
vi.mock('@/components/ui/IconButton', () => ({ default: ({ label, onClick }: any) => <button onClick={onClick}>{label}</button> }))
vi.mock('@/components/admin/AdminSelect', () => ({ default: () => <div /> }))
vi.mock('@/components/admin/integrations/OwnAppPanel', () => ({ default: ({ family }: any) => <div>own-app:{family}</div> }))

import Accounts from '@/components/admin/social/Accounts'
import { SocialSurfaceProvider } from '@/components/admin/social/surface-context'
import { AdminScopesProvider } from '@/contexts/AdminScopesContext'

const networks: any[] = [
  {
    network: 'pinterest', label: 'Pinterest', status: 'connected', target: 'Board 1', tokenExpiry: null, via: 'signin', ownApp: false,
    configured: true, redirectUri: null, limits: { caption: 500 }, requires: {}, features: { insights: true, inbox: false, reply: false },
  },
]
const ui = () => (
  <AdminScopesProvider role="" scopes={['social:write']}>
    <Accounts networks={networks} autoPick={null} onChange={vi.fn()} />
  </AdminScopesProvider>
)

describe('Accounts', () => {
  it('store: lists the networks with each one\'s own-app panel', () => {
    render(ui())
    expect(screen.getByText('Pinterest')).toBeInTheDocument()
    expect(screen.getByText('Board 1')).toBeInTheDocument()
    expect(screen.getByText('own-app:pinterest')).toBeInTheDocument()
  })

  it('ecom: same list, no own-app panel', () => {
    render(<SocialSurfaceProvider surface={{ kind: 'ecom', services: [] }}>{ui()}</SocialSurfaceProvider>)
    expect(screen.getByText('Pinterest')).toBeInTheDocument()
    expect(screen.queryByText(/own-app:/)).not.toBeInTheDocument()
  })

  it('shows a skeleton while the networks load', () => {
    render(<Accounts networks={null} autoPick={null} onChange={vi.fn()} />)
    expect(screen.getByText('loading')).toBeInTheDocument()
  })
})
