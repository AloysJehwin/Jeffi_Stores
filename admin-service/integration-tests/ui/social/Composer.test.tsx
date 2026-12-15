import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'

vi.mock('@/contexts/ToastContext', () => ({ useToast: () => ({ showToast: vi.fn() }) }))
vi.mock('@/components/admin/kit', () => ({ useActionToast: () => ({ result: vi.fn() }) }))
vi.mock('@/components/admin/kit/skeleton', () => ({ Sk: () => <div /> }))
const apiMock = vi.fn()
vi.mock('@/components/admin/channels/ui', () => ({
  api: (...a: any[]) => apiMock(...a),
  btnGhost: '',
  btnPrimary: '',
  inputCls: '',
  Banner: ({ children }: any) => <div>{children}</div>,
  Section: ({ title, children }: any) => (
    <section>
      <h3>{title}</h3>
      {children}
    </section>
  ),
}))
vi.mock('@/components/admin/ImageUrlInput', () => ({ default: () => <div /> }))
vi.mock('@/components/admin/media/VideoUrlInput', () => ({ default: () => <div /> }))
vi.mock('@/components/admin/AdminSelect', () => ({ default: () => <div /> }))
vi.mock('@/components/admin/AdminTypeahead', () => ({ default: () => <div>product-typeahead</div> }))
vi.mock('@/components/admin/AIEnrichButton', () => ({ default: ({ children }: any) => <div>{children}</div> }))
vi.mock('@/components/ui/DateTimePicker', () => ({ default: () => <div /> }))
vi.mock('@/components/admin/social/ProductTagPicker', () => ({ default: () => <div>tag-picker</div> }))
vi.mock('@/components/admin/social/PostIdeas', () => ({ default: () => <div>post-ideas</div> }))
vi.mock('@/components/admin/social/ServicePicker', () => ({ default: ({ services }: any) => <div>service-picker:{services.length}</div> }))

import Composer from '@/components/admin/social/Composer'
import { SocialSurfaceProvider } from '@/components/admin/social/surface-context'
import { AdminScopesProvider } from '@/contexts/AdminScopesContext'

const networks: any[] = [{ network: 'instagram', status: 'connected' }]
const services: any[] = [
  { id: 'plan:pro', kind: 'plan', name: 'Pro', blurb: '', url: 'https://ecom.example/pro' },
  { id: 'app:crm', kind: 'app', name: 'CRM', blurb: '', url: 'https://ecom.example/crm' },
]

const renderIt = (surface?: any) => {
  const body = (
    <AdminScopesProvider role="" scopes={['social:write']}>
      <Composer networks={networks} canApprove goAccounts={vi.fn()} onCreated={vi.fn()} />
    </AdminScopesProvider>
  )
  return render(surface ? <SocialSurfaceProvider surface={surface}>{body}</SocialSurfaceProvider> : body)
}

beforeEach(() => {
  apiMock.mockResolvedValue({ ok: true, data: { templates: [] } })
})

describe('Composer surface', () => {
  it('store: product picker and product tagging, no service picker', () => {
    renderIt()
    expect(screen.getByText('product-typeahead')).toBeInTheDocument()
    expect(screen.queryByText(/service-picker/)).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('checkbox', { name: 'Instagram' }))
    expect(screen.getByText('tag-picker')).toBeInTheDocument()
  })

  it('ecom: service picker instead of the product picker, and no product tagging', () => {
    renderIt({ kind: 'ecom', services })
    expect(screen.getByText('service-picker:2')).toBeInTheDocument()
    expect(screen.queryByText('product-typeahead')).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('checkbox', { name: 'Instagram' }))
    expect(screen.queryByText('tag-picker')).not.toBeInTheDocument()
  })
})
