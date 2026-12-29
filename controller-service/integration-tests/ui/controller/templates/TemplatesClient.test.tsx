import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'

const replace = vi.fn()
let sp = new URLSearchParams()
vi.mock('next/navigation', () => ({
  useRouter: () => ({ replace, push: vi.fn() }),
  usePathname: () => '/templates',
  useSearchParams: () => sp,
}))
const showToast = vi.fn<(...a: any[]) => any>()
vi.mock('@/contexts/ToastContext', () => ({ useToast: () => ({ showToast }), useToastOptional: () => ({ showToast }) }))
let canWrite = true
vi.mock('@/contexts/AdminScopesContext', () => ({ useCanWrite: () => canWrite }))
vi.mock('@/components/admin/messaging-templates/TemplateEditor', () => ({
  toEditorTemplate: (t: any) => ({ ...t }),
  default: (p: any) => (
    <div>
      <p>editor:{p.value.channel}:{p.value.slug}:{p.value.name}:{p.value.blocks_format}</p>
      <p>
        api:{p.apiBase}|ai:{p.aiEndpoint}|scenario:{p.scenarioFillEndpoint}|platform:{String(p.isPlatformLibrary)}|reset:
        {String(p.canResetToPlatform)}|readonly:{String(p.readOnly)}
      </p>
      {p.banner}
      <button onClick={() => p.onChange({ ...p.value, name: 'Edited' })}>edit-name</button>
      <button onClick={() => p.onSave(false)}>save-draft</button>
      <button onClick={() => p.onSave(true)}>save-publish</button>
      <button onClick={p.onCancel}>close-editor</button>
      <p>main:{p.saveLabel ?? 'Publish'}</p>
    </div>
  ),
}))

import TemplatesClient from '@controller/app/(controller)/controller/templates/TemplatesClient'

const items = [
  { id: 't1', slug: 'order/confirmed', channel: 'email', name: 'Order confirmed', category: 'orders' },
  { id: 't2', slug: 'order/shipped', channel: 'email', name: 'Order shipped', category: 'orders' },
  { id: 't3', slug: 'welcome', channel: 'email', name: '', category: null },
]
const json = (ok: boolean, body: unknown = {}, status = ok ? 200 : 500) => ({ ok, status, json: async () => body })
const fetchMock = vi.fn()

describe('TemplatesClient', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    sp = new URLSearchParams()
    canWrite = true
    fetchMock.mockReset()
    fetchMock.mockImplementation(async (url: string) => {
      if (url.startsWith('/api/admin/ecom/templates?channel=')) return json(true, { items })
      return json(true, { id: 't1', slug: 'order/confirmed', channel: 'email', name: 'Order confirmed' })
    })
    vi.stubGlobal('fetch', fetchMock)
  })

  it('lists the standards grouped by category with the three channel tabs', async () => {
    render(<TemplatesClient />)
    expect(await screen.findByText('Order confirmed')).toBeInTheDocument()
    expect(fetchMock).toHaveBeenCalledWith('/api/admin/ecom/templates?channel=email')
    const tabs = screen.getAllByRole('tab')
    expect(tabs).toHaveLength(3)
    expect(tabs[0]).toHaveTextContent(/Email/)
    expect(tabs[1]).toHaveTextContent('SMS')
    expect(tabs[2]).toHaveTextContent('WhatsApp')
    expect(screen.getByText('orders')).toBeInTheDocument()
    expect(screen.getByText('uncategorised')).toBeInTheDocument()
    expect(screen.getByText('Select a template')).toBeInTheDocument()
  })

  it('shows a skeleton while loading', () => {
    fetchMock.mockImplementation(() => new Promise(() => {}))
    render(<TemplatesClient />)
    expect(screen.queryByText('Order confirmed')).not.toBeInTheDocument()
    expect(screen.queryByText('Templates did not load')).not.toBeInTheDocument()
  })

  it('shows an error with Try again when the list fails, then recovers', async () => {
    fetchMock.mockResolvedValueOnce(json(false, {}, 502))
    render(<TemplatesClient />)
    expect(await screen.findByText('Templates did not load')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }))
    expect(await screen.findByText('Order confirmed')).toBeInTheDocument()
  })

  it('shows the empty state for a channel with none', async () => {
    sp = new URLSearchParams('channel=sms')
    fetchMock.mockResolvedValue(json(true, { items: [] }))
    render(<TemplatesClient />)
    expect(await screen.findByText('No SMS templates yet')).toBeInTheDocument()
    expect(screen.getByText(/Create one with/)).toBeInTheDocument()
  })

  it('shows WhatsApp approval states in the list', async () => {
    sp = new URLSearchParams('channel=whatsapp')
    fetchMock.mockResolvedValue(
      json(true, {
        items: [
          { id: 'w1', slug: 'a', channel: 'whatsapp', name: 'A', approval_status: 'approved', aws_approval_status: 'pending' },
          { id: 'w2', slug: 'b', channel: 'whatsapp', name: 'B', approval_status: 'rejected' },
          { id: 'w3', slug: 'c', channel: 'whatsapp', name: 'C', approval_status: 'pending' },
        ],
      })
    )
    render(<TemplatesClient />)
    // One badge per provider: TW for Twilio, AWS for AWS.
    expect(await screen.findByText('TW approved')).toBeInTheDocument()
    expect(screen.getByText('AWS pending')).toHaveAttribute('title', 'AWS: pending')
    expect(screen.getByText('TW rejected')).toBeInTheDocument()
    expect(screen.getByText('TW pending')).toBeInTheDocument()
  })

  it('switching channel updates the URL', async () => {
    render(<TemplatesClient />)
    await screen.findByText('Order confirmed')
    fireEvent.click(screen.getByRole('tab', { name: /WhatsApp/ }))
    expect(replace).toHaveBeenCalledWith('?channel=whatsapp', { scroll: false })
  })

  it('filters by name, slug or category', async () => {
    render(<TemplatesClient />)
    await screen.findByText('Order confirmed')
    const filter = screen.getByLabelText('Filter templates')
    fireEvent.change(filter, { target: { value: 'shipped' } })
    expect(screen.queryByText('Order confirmed')).not.toBeInTheDocument()
    expect(screen.getByText('Order shipped')).toBeInTheDocument()
    expect(replace).toHaveBeenCalledWith('?q=shipped', { scroll: false })
    fireEvent.change(filter, { target: { value: 'zzz' } })
    expect(screen.getByText('No templates match')).toBeInTheDocument()
  })

  it('opens the template named by ?slug= with the controller endpoints and the Publish note', async () => {
    sp = new URLSearchParams('slug=order/confirmed')
    render(<TemplatesClient />)
    expect(await screen.findByText(/^editor:email:order\/confirmed:Order confirmed:/)).toBeInTheDocument()
    expect(fetchMock).toHaveBeenCalledWith('/api/admin/ecom/templates/email/order%2Fconfirmed')
    expect(
      screen.getByText(
        'api:/api/admin/ecom/templates|ai:/api/admin/ecom/templates/ai|scenario:/api/admin/ecom/templates/scenario|platform:true|reset:false|readonly:false'
      )
    ).toBeInTheDocument()
    expect(screen.getByText('Publish goes live for every store and the flagship at once.')).toBeInTheDocument()
  })

  it('names the DLT and Meta caveats on SMS and WhatsApp', async () => {
    sp = new URLSearchParams('channel=sms&slug=x')
    fetchMock.mockImplementation(async (url: string) =>
      url.includes('?channel=') ? json(true, { items: [] }) : json(true, { id: 's1', slug: 'x', channel: 'sms', name: 'X' })
    )
    const { unmount } = render(<TemplatesClient />)
    expect(await screen.findByText(/must match its DLT template/)).toBeInTheDocument()
    unmount()
    sp = new URLSearchParams('channel=whatsapp&slug=y')
    fetchMock.mockImplementation(async (url: string) =>
      url.includes('?channel=') ? json(true, { items: [] }) : json(true, { id: 'w1', slug: 'y', channel: 'whatsapp', name: 'Y' })
    )
    render(<TemplatesClient />)
    expect(await screen.findByText(/stores keep sending the approved text until then/)).toBeInTheDocument()
  })

  it('New template starts a blank draft with the channel format and a slug field', async () => {
    render(<TemplatesClient />)
    await screen.findByText('Order confirmed')
    fireEvent.click(screen.getByRole('button', { name: /New template/ }))
    expect(screen.getByText('editor:email:::tiptap')).toBeInTheDocument()
    fireEvent.change(screen.getByPlaceholderText('e.g. order/confirmed'), { target: { value: 'my/slug' } })
    expect(screen.getByText('editor:email:my/slug::tiptap')).toBeInTheDocument()
  })

  it('publishing a new template POSTs it and says every store uses it now', async () => {
    fetchMock.mockImplementation(async (url: string, init?: any) => {
      if (init?.method === 'POST') return json(true, { id: 'new1', slug: 'my/slug', channel: 'email', name: '' })
      return json(true, { items })
    })
    render(<TemplatesClient />)
    await screen.findByText('Order confirmed')
    fireEvent.click(screen.getByRole('button', { name: /New template/ }))
    fireEvent.change(screen.getByPlaceholderText('e.g. order/confirmed'), { target: { value: 'my/slug' } })
    fireEvent.click(screen.getByRole('switch', { name: 'Publish to stores' }))
    fireEvent.click(screen.getByRole('button', { name: 'save-publish' }))
    await waitFor(() => expect(showToast).toHaveBeenCalledWith('Published. Every store and the flagship use it now.', 'success'))
    const [url, init] = fetchMock.mock.calls.find(c => c[1]?.method === 'POST')!
    expect(url).toBe('/api/admin/ecom/templates')
    expect(JSON.parse(init.body)).toMatchObject({ slug: 'my/slug', publish: true, in_stores: true })
    expect(replace).toHaveBeenCalledWith('?slug=my%2Fslug', { scroll: false })
  })

  it('a new template stays in the controller until it is marked for the stores', async () => {
    fetchMock.mockImplementation(async (url: string, init?: any) =>
      init?.method === 'POST' ? json(true, { id: 'new1', slug: 'my/slug', channel: 'email', name: '', in_stores: false }) : json(true, { items })
    )
    render(<TemplatesClient />)
    await screen.findByText('Order confirmed')
    fireEvent.click(screen.getByRole('button', { name: /New template/ }))
    expect(screen.getByRole('switch', { name: 'Publish to stores' })).toHaveAttribute('aria-checked', 'false')
    expect(screen.getByText('main:Save')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'save-publish' }))
    await waitFor(() => expect(showToast).toHaveBeenCalledWith('Saved. Only the controller uses it.', 'success'))
    expect(JSON.parse(fetchMock.mock.calls.find(c => c[1]?.method === 'POST')![1].body).in_stores).toBe(false)
  })

  it('marks a saved one in the list and keeps the edits on screen', async () => {
    sp = new URLSearchParams('slug=diwali')
    const own = { id: 't4', slug: 'diwali', channel: 'email', name: 'Diwali', category: 'offers', in_stores: false }
    fetchMock.mockImplementation(async (url: string) => (url.includes('?channel=') ? json(true, { items: [...items, own] }) : json(true, own)))
    render(<TemplatesClient />)
    await screen.findByText(/^editor:email:diwali:Diwali:/)
    expect(await screen.findAllByText('Controller only')).toHaveLength(1)
    fireEvent.click(screen.getByRole('button', { name: 'edit-name' }))
    fireEvent.click(screen.getByRole('switch', { name: 'Publish to stores' }))
    await waitFor(() => expect(screen.queryByText('Controller only')).not.toBeInTheDocument())
    expect(fetchMock.mock.calls.at(-1)![0]).toBe('/api/admin/ecom/templates/t4/stores')
    expect(screen.getByText(/^editor:email:diwali:Edited:/)).toBeInTheDocument()
    expect(screen.getByText('main:Publish')).toBeInTheDocument()
  })

  it('shows what the stores have or what stays in the controller', async () => {
    const own = { id: 't4', slug: 'diwali', channel: 'email', name: 'Diwali', category: 'offers', in_stores: false }
    fetchMock.mockImplementation(async () => json(true, { items: [...items, own] }))
    const { unmount } = render(<TemplatesClient />)
    await screen.findByText('Diwali')
    fireEvent.click(screen.getByRole('combobox', { name: 'Show' }))
    expect(screen.getAllByRole('option').map(o => o.textContent)).toEqual(['All templates (4)', 'In stores (3)', 'Controller only (1)'])
    fireEvent.click(screen.getByRole('option', { name: 'Controller only (1)' }))
    expect(replace).toHaveBeenCalledWith('?show=controller', { scroll: false })
    unmount()
    sp = new URLSearchParams('show=controller')
    render(<TemplatesClient />)
    expect(await screen.findByText('Diwali')).toBeInTheDocument()
    expect(screen.queryByText('Order confirmed')).not.toBeInTheDocument()
  })

  it('says when the stores have none, or all', async () => {
    sp = new URLSearchParams('show=controller')
    const { unmount } = render(<TemplatesClient />)
    expect(await screen.findByText('Every Email template is published to the stores')).toBeInTheDocument()
    unmount()
    sp = new URLSearchParams('show=stores&channel=sms')
    fetchMock.mockImplementation(async () => json(true, { items: [{ id: 's1', slug: 'x', channel: 'sms', name: 'X', in_stores: false }] }))
    render(<TemplatesClient />)
    expect(await screen.findByText('No SMS template is published to the stores')).toBeInTheDocument()
  })

  it('saving an existing template as a draft PUTs to its id', async () => {
    sp = new URLSearchParams('slug=order/confirmed')
    fetchMock.mockImplementation(async (url: string, init?: any) => {
      if (init?.method === 'PUT') return json(true, { id: 't1', slug: 'order/confirmed', channel: 'email', name: 'Edited' })
      if (url.includes('?channel=')) return json(true, { items })
      return json(true, { id: 't1', slug: 'order/confirmed', channel: 'email', name: 'Order confirmed' })
    })
    render(<TemplatesClient />)
    await screen.findByText(/editor:email:order\/confirmed/)
    fireEvent.click(screen.getByRole('button', { name: 'save-draft' }))
    await waitFor(() => expect(showToast).toHaveBeenCalledWith('Draft saved.', 'success'))
    const [url, init] = fetchMock.mock.calls.find(c => c[1]?.method === 'PUT')!
    expect(url).toBe('/api/admin/ecom/templates/t1')
    expect(JSON.parse(init.body).publish).toBe(false)
  })

  it('toasts the API message when a save fails', async () => {
    fetchMock.mockImplementation(async (url: string, init?: any) =>
      init?.method === 'POST' ? json(false, { message: 'Slug taken' }, 409) : json(true, { items })
    )
    render(<TemplatesClient />)
    await screen.findByText('Order confirmed')
    fireEvent.click(screen.getByRole('button', { name: /New template/ }))
    fireEvent.click(screen.getByRole('button', { name: 'save-draft' }))
    await waitFor(() => expect(showToast).toHaveBeenCalledWith('Save failed: Slug taken', 'error'))
  })

  it('closing the editor returns to the placeholder', async () => {
    render(<TemplatesClient />)
    await screen.findByText('Order confirmed')
    fireEvent.click(screen.getByRole('button', { name: /New template/ }))
    fireEvent.click(screen.getByRole('button', { name: 'close-editor' }))
    expect(screen.getByText('Select a template')).toBeInTheDocument()
  })

  it('on a phone a tapped template takes the place of the list, with a way back to its row', async () => {
    vi.stubGlobal('matchMedia', (query: string) => ({ matches: query.includes('max-width: 1023.98px'), media: query, addEventListener: vi.fn(), removeEventListener: vi.fn() }))
    const seen: string[] = []
    Element.prototype.scrollIntoView = vi.fn(function (this: Element) { seen.push(this.tagName) })
    const { rerender } = render(<TemplatesClient />)
    const row = (await screen.findByText('Order confirmed')).closest('button')!
    const list = row.closest('aside')!
    const editor = screen.getByText('Select a template').closest('section')!
    expect([list.className, editor.className].map(c => c.includes('max-lg:hidden'))).toEqual([false, true])
    seen.length = 0
    fireEvent.click(row)
    sp = new URLSearchParams('slug=order/confirmed')
    rerender(<TemplatesClient />)
    await screen.findByText(/^editor:email:order\/confirmed/)
    expect([list.className, editor.className].map(c => c.includes('max-lg:hidden'))).toEqual([true, false])
    sp = new URLSearchParams()
    fireEvent.click(screen.getByRole('button', { name: 'Templates' }))
    expect(list.className).not.toContain('max-lg:hidden')
    expect(seen).toEqual(['SECTION', 'BUTTON'])
  })

  it('is read-only without write access: no New template, editor read-only', async () => {
    canWrite = false
    sp = new URLSearchParams('slug=order/confirmed')
    render(<TemplatesClient />)
    expect(await screen.findByText(/readonly:true/)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /New template/ })).not.toBeInTheDocument()
    expect(screen.getByText('You have read-only access to templates.')).toBeInTheDocument()
  })
})
