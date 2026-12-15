import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen } from '@testing-library/react'

vi.mock('@/contexts/ToastContext', () => ({ useToast: () => ({ showToast: vi.fn() }) }))
vi.mock('@/contexts/ConfirmContext', () => ({ useConfirm: () => vi.fn().mockResolvedValue(true) }))
vi.mock('@/components/admin/kit/pager', () => ({ Pager: () => null, usePagedRows: (rows: any[]) => ({ shown: rows, pager: {} }) }))
vi.mock('@/components/admin/kit/skeleton', () => ({ LoadingLines: () => <div>loading</div> }))
const apiMock = vi.fn()
vi.mock('@/components/admin/channels/ui', () => ({
  api: (...a: any[]) => apiMock(...a),
  btnGhost: '',
  btnPrimary: '',
  inputCls: '',
  Badge: ({ children }: any) => <span>{children}</span>,
  Empty: ({ msg }: any) => <div>{msg}</div>,
  Section: ({ title, children }: any) => (
    <section>
      <h3>{title}</h3>
      {children}
    </section>
  ),
}))
vi.mock('@/components/ui/IconButton', () => ({ default: ({ label, onClick }: any) => <button onClick={onClick}>{label}</button> }))
vi.mock('@/components/admin/AdminSelect', () => ({ default: () => <div /> }))
vi.mock('@/components/admin/AIEnrichButton', () => ({ default: ({ children }: any) => <div>{children}</div> }))

import Library from '@/components/admin/social/Library'
import { SocialSurfaceProvider } from '@/components/admin/social/surface-context'

beforeEach(() => {
  apiMock.mockImplementation(async (url: string) =>
    url.includes('templates')
      ? { ok: true, data: { templates: [{ id: 't1', name: 'Launch', caption: 'Hello', hashtags: null }] } }
      : { ok: true, data: { rules: [] } }
  )
})

describe('Library', () => {
  it('store: templates and the auto-post rules', async () => {
    render(<Library />)
    expect(await screen.findByText('Launch')).toBeInTheDocument()
    expect(screen.getByText('Auto-post rules')).toBeInTheDocument()
    expect(apiMock).toHaveBeenCalledWith('/api/admin/social/autopost')
  })

  it('ecom: templates only, no auto-post rules', async () => {
    render(
      <SocialSurfaceProvider surface={{ kind: 'ecom', services: [] }}>
        <Library />
      </SocialSurfaceProvider>
    )
    expect(await screen.findByText('Launch')).toBeInTheDocument()
    expect(screen.queryByText('Auto-post rules')).not.toBeInTheDocument()
    expect(apiMock).not.toHaveBeenCalledWith('/api/admin/social/autopost')
  })
})
