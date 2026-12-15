import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'

const apiMock = vi.fn()
vi.mock('@/components/admin/channels/ui', () => ({
  api: (...a: any[]) => apiMock(...a),
  btnGhost: '',
  btnPrimary: '',
  inputCls: '',
}))

import PostIdeas from '@/components/admin/social/PostIdeas'
import { AdminScopesProvider } from '@/contexts/AdminScopesContext'

const renderIt = (scopes: string[], onUse = vi.fn()) =>
  render(
    <AdminScopesProvider role="" scopes={scopes}>
      <PostIdeas subject="Pro plan" onUse={onUse} />
    </AdminScopesProvider>
  )

beforeEach(() => {
  apiMock.mockResolvedValue({ ok: true, data: { ideas: [{ caption: 'Sell more', hashtags: ['#a', '#b'] }] } })
})

describe('PostIdeas', () => {
  it('renders nothing without the AI scope', () => {
    const { container } = renderIt(['social:write'])
    expect(container).toBeEmptyDOMElement()
  })

  it('generates ideas for the subject and hands the chosen one to onUse', async () => {
    const onUse = vi.fn()
    renderIt(['social:write', 'catalog_enrichment:write'], onUse)
    fireEvent.click(screen.getByRole('button', { name: /Ideas/ }))
    fireEvent.change(screen.getByLabelText('Angle for the ideas'), { target: { value: 'festive' } })
    fireEvent.click(screen.getByRole('button', { name: 'Get ideas' }))
    expect(await screen.findByText('Sell more')).toBeInTheDocument()
    expect(apiMock).toHaveBeenCalledWith('/api/admin/social/ideas', { method: 'POST', json: { subject: 'Pro plan', brief: 'festive', count: 3 } })
    fireEvent.click(screen.getByRole('button', { name: 'Use' }))
    expect(onUse).toHaveBeenCalledWith({ caption: 'Sell more', hashtags: ['#a', '#b'] })
  })

  it('shows the error when the request fails', async () => {
    apiMock.mockResolvedValue({ ok: false, data: { error: 'No credits' } })
    renderIt(['social:write', 'catalog_enrichment:write'])
    fireEvent.click(screen.getByRole('button', { name: /Ideas/ }))
    fireEvent.click(screen.getByRole('button', { name: 'Get ideas' }))
    await waitFor(() => expect(screen.getByText('No credits')).toBeInTheDocument())
  })
})
