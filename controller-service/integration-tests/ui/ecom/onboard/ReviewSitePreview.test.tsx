import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'

// The site on the Review step: its preview once built, its progress while the application can be sent, the payment still
// owed, a paid design waiting for the AI, and one button that tries a stopped design again.

const m = vi.hoisted(() => ({ get: vi.fn(), stream: vi.fn() }))
vi.mock('@controller/app/(ecom)/ecom/onboard/_studio/api', async orig => ({ ...(await orig<object>()), studioGet: m.get, studioStream: m.stream }))
vi.mock('@controller/app/(ecom)/ecom/onboard/_studio/StudioPreview', () => ({ default: () => <p>The preview</p>, DeviceToggle: () => null, usePreviewDevice: () => ['desktop', () => {}] }))
vi.mock('@controller/app/(ecom)/ecom/onboard/_studio/PageAssembling', () => ({ default: ({ children }: { children: React.ReactNode }) => <div>{children}</div> }))

import ReviewSitePreview from '@controller/app/(ecom)/ecom/onboard/_studio/ReviewSitePreview'

const plan = { pages: [{ key: 'store:home', label: 'Home', enabled: true, sections: [] }, { key: 'store:about', label: 'About', enabled: true, sections: [] }], themed: [] }
const base = { id: 's1', product: 'store', status: 'direction', answers: {}, brief: { storeName: 'Asha Silks', references: [] }, directions: [], direction: { id: 'd1', name: 'Ink and paper' }, pages: {}, plan, design_paid_at: null, free_promised_at: null, free_used_at: null }
const paidAi = { design_paid_at: '2026-12-29T09:00:00Z', design_kind: 'ai' }
const view = (session: object, allowance: object = {}, over: object = {}) => ({
  ai: { available: true }, quote: { pay: 'india' }, session: { ...base, ...session }, allowance: { free: 'available', payFirst: true, ...allowance }, ...over,
})

beforeEach(() => {
  m.get.mockReset()
  m.stream.mockReset()
})

describe('ReviewSitePreview', () => {
  it('shows the finished site', async () => {
    m.get.mockResolvedValue(view({ ...paidAi, status: 'ready', pages: { 'store:home': {}, 'store:about': {} } }, { free: 'resume', payFirst: false, designPaid: 'ai' }))
    render(<ReviewSitePreview />)
    expect(await screen.findByText('The preview')).toBeInTheDocument()
  })

  it('while it is built: its progress, and the application can be sent meanwhile', async () => {
    m.get.mockResolvedValue(view({ ...paidAi, status: 'building' }, { free: 'resume', payFirst: false, designPaid: 'ai' }))
    render(<ReviewSitePreview />)
    expect(await screen.findByText(/still being built \(0 of 2 pages\)/)).toBeInTheDocument()
    expect(screen.getByText('You can submit your application now: the AI keeps building your site.')).toBeInTheDocument()
  })

  it('a design not paid for leads back to Your site, beside our free standard design', async () => {
    const onEdit = vi.fn()
    m.get.mockResolvedValue(view({}))
    render(<ReviewSitePreview onEdit={onEdit} />)
    fireEvent.click(await screen.findByRole('button', { name: 'Pay for it in Your site' }))
    expect(onEdit).toHaveBeenCalled()
    expect(screen.getByRole('status')).toHaveTextContent(/take our standard design, which is free/)
  })

  it('a theme paid for and none picked yet: the store opens with the default theme', async () => {
    m.get.mockResolvedValue(view({ design_paid_at: '2026-12-29T09:00:00Z', design_kind: 'theme' }, { designPaid: 'theme' }))
    render(<ReviewSitePreview themeMode />)
    expect(await screen.findByRole('status')).toHaveTextContent(/Your theme is paid for/)
  })

  it('a paid design waits for the AI with nothing to press', async () => {
    m.get.mockResolvedValue(view(paidAi, { payFirst: false, designPaid: 'ai' }, { ai: { available: false } }))
    render(<ReviewSitePreview />)
    expect(await screen.findByText('Your design is paid for. The AI builds it as soon as it is back.')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Try again/ })).toBeNull()
  })

  it('a paid design that stopped is tried again with one button, and read again', async () => {
    m.get.mockResolvedValue(view({ ...paidAi, status: 'failed' }, { free: 'resume', payFirst: false, designPaid: 'ai' }))
    m.stream.mockImplementation(async (_path: string, _body: object, onEvent: (e: string) => void) => onEvent('start'))
    render(<ReviewSitePreview />)
    expect(await screen.findByText('Your site stopped part-way through building. Try again to finish it.')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: /Try again/ }))
    await waitFor(() => expect(m.get.mock.calls.length).toBeGreaterThanOrEqual(2))
    expect(m.stream).toHaveBeenCalledWith('generate', {}, expect.any(Function))
  })
})
