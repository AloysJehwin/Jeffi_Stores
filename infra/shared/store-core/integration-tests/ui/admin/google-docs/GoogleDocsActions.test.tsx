import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'

const confirmFn = vi.fn()
vi.mock('@/contexts/ConfirmContext', () => ({ useConfirm: () => confirmFn }))
let writable = true
vi.mock('@/contexts/AdminScopesContext', () => ({ useCanWrite: () => writable }))

import GoogleDocsActions from '@/components/admin/google-docs/GoogleDocsActions'

const fetchMock = vi.fn()
const reply = (body: unknown) => new Response(JSON.stringify(body), { status: 200 })
const doc = { docId: 'd1', title: 'Product: description', url: 'https://docs.google.com/document/d/d1/edit' }

beforeEach(() => {
  writable = true
  vi.clearAllMocks()
  fetchMock.mockImplementation(async (url: string, init?: RequestInit) => {
    if (url === '/api/admin/drive/google') return reply({ configured: true, connected: true, email: null, features: { sheets: true, drive: false, docs: true }, canManage: true })
    if (!init?.method) return reply({ doc })
    return reply({ ...doc, text: 'Edited in Docs' })
  })
  vi.stubGlobal('fetch', fetchMock)
})

describe('GoogleDocsActions', () => {
  it('renders nothing for someone who cannot write the Drive', () => {
    writable = false
    const { container } = render(<GoogleDocsActions linkKey="product:p1:description" title="t" value="" onChange={() => {}} />)
    expect(container).toBeEmptyDOMElement()
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('pulls the linked doc back after confirming the replacement', async () => {
    const onChange = vi.fn()
    confirmFn.mockResolvedValue(true)
    render(<GoogleDocsActions linkKey="product:p1:description" title="t" value="Old text" onChange={onChange} importable />)
    fireEvent.click(await screen.findByRole('button', { name: /Pull from Google Docs/ }))
    await waitFor(() => expect(onChange).toHaveBeenCalledWith('Edited in Docs'))
    expect(screen.getByRole('button', { name: /Import a Google Doc/ })).toBeInTheDocument()
  })
})
