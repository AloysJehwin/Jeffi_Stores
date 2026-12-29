import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'

// Real kit Dialog and fields with English texts; toast, router and the header ActionButton are stubbed, fetch answers
// the preview (GET) and the delete (POST).
const toastError = vi.fn<(...a: any[]) => any>()
const toastSuccess = vi.fn<(...a: any[]) => any>()
const push = vi.fn<(...a: any[]) => any>()
const refresh = vi.fn<(...a: any[]) => any>()
vi.mock('next/navigation', () => ({ useRouter: () => ({ push, refresh }) }))
vi.mock('@/components/admin/kit/toast', () => ({ useActionToast: () => ({ error: toastError, success: toastSuccess }) }))
// Shows the scope asked for: the kit greys a scoped action out, with the reason, for staff who may only read.
vi.mock('@/components/admin/kit/actions', () => ({
  ActionButton: ({ action }: { action: { label: string; onClick?: () => void; scope?: string } }) => <button data-scope={action.scope} onClick={() => action.onClick?.()}>{action.label}</button>,
}))

import { ActionCorner } from '@/components/admin/kit/core'
import DeleteCustomerButton, { DeleteCustomerDialog } from '@controller/components/admin/ecom/DeleteCustomer'
import type { DeletePreview } from '@controller/lib/customers/types'

const preview = (over: Partial<DeletePreview> = {}): DeletePreview => ({
  id: 't-1',
  slug: 'acme-site',
  name: 'Acme',
  status: 'active',
  services: ['showcase'],
  blocker: null,
  closed: false,
  goes: { sites: [{ slug: 'acme', host: 'site-acme.shop.test', domains: ['acme.example'], enquiries: 0 }], subscriptions: 1, keys: 2, logins: 0, templates: 0, numbers: ['sms: ACMESH'], messages: 3, documents: 0 },
  stays: { invoices: 1, invoicedInr: 590, payments: 1, paidInr: 590, domains: 0, papers: 0 },
  walletInr: 0,
  recordGoes: false,
  pending: true,
  ...over,
})

function stubFetch(p: DeletePreview | null, post: { status: number; body: unknown } = { status: 200, body: { ok: true, recordRemoved: false } }) {
  const f = vi.fn(async (_url: string, init?: RequestInit) => {
    if (init?.method === 'POST') return { ok: post.status < 300, status: post.status, json: async () => post.body }
    return p ? { ok: true, status: 200, json: async () => p } : { ok: false, status: 500, json: async () => ({}) }
  })
  vi.stubGlobal('fetch', f)
  return f
}
const gets = (f: ReturnType<typeof stubFetch>) => f.mock.calls.filter(c => !c[1]).length
const confirmButton = () => screen.getByRole('button', { name: 'Delete' })
const typeSlug = (value = 'acme-site') => fireEvent.change(screen.getByLabelText('Type acme-site to confirm'), { target: { value } })

beforeEach(() => vi.clearAllMocks())

describe('DeleteCustomerDialog', () => {
  it('lists what goes and what stays, and waits for the name', async () => {
    stubFetch(preview())
    render(<DeleteCustomerDialog open tenantId="t-1" onClose={() => {}} onDone={() => {}} />)
    expect(await screen.findByText(/The site site-acme\.shop\.test/)).toBeInTheDocument()
    expect(screen.getByText(/and its own address acme\.example/)).toBeInTheDocument()
    expect(screen.getByText('2 API keys')).toBeInTheDocument()
    expect(screen.getByText('Its sending numbers: sms: ACMESH')).toBeInTheDocument()
    expect(screen.getByText('What stays')).toBeInTheDocument()
    expect(screen.getByText(/^1 invoice, .*590 in all$/)).toBeInTheDocument()
    expect(screen.getByText('The account closes: its services stop at once')).toBeInTheDocument()
    expect(confirmButton()).toBeDisabled()
    typeSlug('acme')
    expect(confirmButton()).toBeDisabled()
    typeSlug()
    expect(confirmButton()).not.toBeDisabled()
  })

  it("names a site's enquiries and the stored logins under what goes, the tax and identity papers under what stays", async () => {
    const p = preview()
    stubFetch(preview({ goes: { ...p.goes, sites: [{ ...p.goes.sites[0], enquiries: 4 }], logins: 1 }, stays: { ...p.stays, papers: 2 } }))
    render(<DeleteCustomerDialog open tenantId="t-1" onClose={() => {}} onDone={() => {}} />)
    expect(await screen.findByText('4 enquiries sent through site-acme.shop.test')).toBeInTheDocument()
    expect(screen.getByText('1 stored login of a connected service')).toBeInTheDocument()
    expect(screen.getByText('2 tax and identity papers')).toBeInTheDocument()
  })

  it('names none of them when there are none', async () => {
    stubFetch(preview())
    render(<DeleteCustomerDialog open tenantId="t-1" onClose={() => {}} onDone={() => {}} />)
    await screen.findByText(/The site site-acme\.shop\.test/)
    expect(screen.queryByText(/enquir/)).not.toBeInTheDocument()
    expect(screen.queryByText(/stored login/)).not.toBeInTheDocument()
    expect(screen.queryByText(/tax and identity|tax or identity/)).not.toBeInTheDocument()
  })

  it('needs its own tick for money in the wallet and sends the amount', async () => {
    const f = stubFetch(preview({ walletInr: 250 }))
    const onDone = vi.fn()
    render(<DeleteCustomerDialog open tenantId="t-1" onClose={() => {}} onDone={onDone} />)
    await screen.findByText(/is left in the wallet/)
    typeSlug()
    expect(confirmButton()).toBeDisabled()
    fireEvent.click(screen.getByRole('checkbox'))
    fireEvent.click(confirmButton())
    await waitFor(() => expect(onDone).toHaveBeenCalledWith(false))
    const [, init] = f.mock.calls.find(c => c[1]?.method === 'POST')!
    expect(JSON.parse(String(init!.body))).toEqual({ confirm: 'acme-site', walletAckInr: 250 })
    expect(toastSuccess).toHaveBeenCalledWith('acme-site is deleted. Its invoices and payments stay.')
  })

  it('says the record goes too when nothing has to be kept', async () => {
    stubFetch(preview({ recordGoes: true, stays: { invoices: 0, invoicedInr: 0, payments: 0, paidInr: 0, domains: 0, papers: 0 } }), { status: 200, body: { ok: true, recordRemoved: true } })
    const onDone = vi.fn()
    render(<DeleteCustomerDialog open tenantId="t-1" onClose={() => {}} onDone={onDone} />)
    expect(await screen.findByText('The customer record too: nothing has to be kept')).toBeInTheDocument()
    expect(screen.queryByText('What stays')).not.toBeInTheDocument()
    typeSlug()
    fireEvent.click(confirmButton())
    await waitFor(() => expect(onDone).toHaveBeenCalledWith(true))
    expect(toastSuccess).toHaveBeenCalledWith('acme-site is deleted.')
  })

  it('shows why a customer is not deleted here, without a delete button', async () => {
    stubFetch(preview({ blocker: 'storeBuilding' }))
    render(<DeleteCustomerDialog open tenantId="t-1" onClose={() => {}} onDone={() => {}} />)
    expect(await screen.findByText('A store is being built for this customer. Stop that first.')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Delete' })).not.toBeInTheDocument()
  })

  it('offers to finish a run that stopped, and says when nothing is left', async () => {
    stubFetch(preview({ closed: true }))
    const { unmount } = render(<DeleteCustomerDialog open tenantId="t-1" onClose={() => {}} onDone={() => {}} />)
    expect(await screen.findByText('Finish deleting "acme-site"')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Finish deleting' })).toBeInTheDocument()
    unmount()
    stubFetch(preview({ closed: true, pending: false }))
    render(<DeleteCustomerDialog open tenantId="t-1" onClose={() => {}} onDone={() => {}} />)
    expect(await screen.findByText('Nothing is left to delete: only what we must keep remains.')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Delete|Finish deleting/ })).not.toBeInTheDocument()
  })

  it('reports a stopped run and reloads what is left', async () => {
    const f = stubFetch(preview(), { status: 500, body: { ok: false, error: 'stepFailed', step: 'sites' } })
    render(<DeleteCustomerDialog open tenantId="t-1" onClose={() => {}} onDone={() => {}} />)
    await screen.findByText(/The site site-acme\.shop\.test/)
    typeSlug()
    fireEvent.click(confirmButton())
    await waitFor(() => expect(toastError).toHaveBeenCalledWith('Deleting stopped halfway. What is done stays done; open Delete again to finish.'))
    await waitFor(() => expect(gets(f)).toBe(2))
  })

  it('offers a retry when the preview does not load', async () => {
    const f = stubFetch(null)
    render(<DeleteCustomerDialog open tenantId="t-1" onClose={() => {}} onDone={() => {}} />)
    expect(await screen.findByText("Couldn't load what this customer has.")).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }))
    await waitFor(() => expect(gets(f)).toBe(2))
  })
})

describe('DeleteCustomerButton', () => {
  it('asks for write access to customers, so staff who may only read get it greyed out', () => {
    stubFetch(preview())
    render(<DeleteCustomerButton tenantId="t-1" />)
    expect(screen.getByRole('button', { name: 'Delete customer' })).toHaveAttribute('data-scope', 'ecom_customers:write')
  })

  it('opens the dialog and refreshes the page once the record is kept', async () => {
    stubFetch(preview())
    render(<DeleteCustomerButton tenantId="t-1" />)
    fireEvent.click(screen.getByRole('button', { name: 'Delete customer' }))
    await screen.findByText(/The site site-acme\.shop\.test/)
    typeSlug()
    fireEvent.click(screen.getAllByRole('button', { name: 'Delete' }).at(-1)!)
    await waitFor(() => expect(refresh).toHaveBeenCalled())
    expect(push).not.toHaveBeenCalled()
  })

  it('goes back to the list once the record is gone', async () => {
    stubFetch(preview({ recordGoes: true }), { status: 200, body: { ok: true, recordRemoved: true } })
    render(<DeleteCustomerButton tenantId="t-1" afterHref="/tenants?tab=list" />)
    fireEvent.click(screen.getByRole('button', { name: 'Delete customer' }))
    await screen.findByText('The customer record too: nothing has to be kept')
    typeSlug()
    fireEvent.click(screen.getAllByRole('button', { name: 'Delete' }).at(-1)!)
    await waitFor(() => expect(push).toHaveBeenCalledWith('/tenants?tab=list'))
  })

  it('is a row of "…" on a phone, even alone, and a button of its own from 768 px up', () => {
    const real = window.matchMedia
    let phone = true
    window.matchMedia = ((q: string) => ({ matches: q.includes('max-width') ? phone : !phone, media: q, addEventListener() {}, removeEventListener() {} })) as any
    const rects = vi.spyOn(Element.prototype, 'getClientRects').mockReturnValue([{ width: 1, height: 1 }] as unknown as DOMRectList)
    try {
      const header = () => (
        <ActionCorner className="flex">
          <DeleteCustomerButton tenantId="t-1" />
        </ActionCorner>
      )
      const { container, rerender } = render(header())
      expect(container.querySelector('.action-corner')).toHaveAttribute('data-fold', 'menu')
      expect(screen.getByRole('menuitem')).toHaveTextContent('Delete customer')
      phone = false
      rerender(header())
      expect(container.querySelector('.action-corner')).toHaveAttribute('data-fold', 'inline')
      expect(screen.queryByRole('menuitem')).toBeNull()
    } finally {
      window.matchMedia = real
      rects.mockRestore()
    }
  })
})
