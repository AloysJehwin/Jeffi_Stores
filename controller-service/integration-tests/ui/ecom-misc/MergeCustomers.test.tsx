import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react'

// Real kit Dialog and fields with English texts; toast is stubbed, fetch answers the preview (GET)
// and the merge (POST).
const toastError = vi.fn<(...a: any[]) => any>()
const toastSuccess = vi.fn<(...a: any[]) => any>()
vi.mock('@/components/admin/kit/toast', () => ({ useActionToast: () => ({ error: toastError, success: toastSuccess }) }))

import { MergeCustomersDialog } from '@controller/components/admin/ecom/MergeCustomers'
import type { CustomerCard, MergePreview } from '@controller/lib/customers/types'

const card = (id: string, email: string, name: string | null, over: Partial<CustomerCard> = {}): CustomerCard => ({ id, email, name, phone: null, createdAt: '2026-10-01T00:00:00Z', businesses: [], ...over })
const asha = card('o-1', 'asha@acme.test', 'Asha Rao')
const ashaToo = card('o-2', 'Asha.R@acme.test', 'Asha R', { phone: '+919800000002' })
const third = card('o-3', 'rao@acme.test', null)
const prints = { id: 't-2', slug: 'asha-prints', name: 'Asha Prints', services: ['showcase'], status: 'active' }

function preview(main: CustomerCard, other: CustomerCard, over: Partial<MergePreview> = {}): MergePreview {
  return {
    main,
    other,
    blocker: null,
    blockedBy: null,
    matched: true,
    moves: { businesses: [prints], shared: [], sites: [{ slug: 'asha-prints', name: 'Asha Prints' }], walletInr: 300, invoices: 2, invoicedInr: 1180, conversations: 1, leads: 3 },
    stays: 0,
    phoneMoves: false,
    ...over,
  }
}

type Post = { status: number; body: unknown } | 'down'
function stubFetch(answer: (main: string, other: string) => MergePreview | null, post: Post = { status: 200, body: { ok: true, mergeId: 'm-1' } }) {
  const f = vi.fn(async (url: string, init?: RequestInit) => {
    if (init?.method === 'POST') {
      if (post === 'down') throw new Error('network down')
      return { ok: post.status < 300, status: post.status, json: async () => post.body }
    }
    const q = new URL(url, 'http://x').searchParams
    const p = answer(q.get('main')!, q.get('other')!)
    return p ? { ok: true, status: 200, json: async () => p } : { ok: false, status: 500, json: async () => ({}) }
  })
  vi.stubGlobal('fetch', f)
  return f
}
const byId: Record<string, CustomerCard> = { 'o-1': asha, 'o-2': ashaToo, 'o-3': third }
const pair = (over: Partial<MergePreview> = {}) => (main: string, other: string) => preview(byId[main], byId[other], over)
const gets = (f: ReturnType<typeof stubFetch>) => f.mock.calls.filter(c => !c[1]).map(c => String(c[0]))
const confirmButton = () => screen.getByRole('button', { name: 'Merge' })
const typeMail = (value: string) => fireEvent.change(screen.getByLabelText(/^Type .* to confirm$/), { target: { value } })
const postBody = (f: ReturnType<typeof stubFetch>) => JSON.parse(String(f.mock.calls.find(c => c[1]?.method === 'POST')![1]!.body))

beforeEach(() => vi.clearAllMocks())

describe('MergeCustomersDialog', () => {
  it('shows everything that moves to the kept customer and waits for the other mail', async () => {
    stubFetch(pair({ moves: { ...preview(asha, ashaToo).moves, shared: [{ ...prints, id: 't-9', name: 'Acme Tools' }] }, stays: 2, phoneMoves: true }))
    render(<MergeCustomersDialog open customers={[asha, ashaToo]} onClose={() => {}} onDone={() => {}} />)
    expect(await screen.findByText('Moves to asha@acme.test')).toBeInTheDocument()
    expect(screen.getByText(/^1 business, with its tax data, wallet and invoices:/)).toBeInTheDocument()
    expect(screen.getByRole('link', { name: /Asha Prints/ })).toHaveAttribute('href', '/tenants/t-2')
    expect(screen.getByText('The site Asha Prints')).toBeInTheDocument()
    expect(screen.getByText(/^Wallet money: .*300/)).toBeInTheDocument()
    expect(screen.getByText(/^2 invoices, .*1,180 in all$/)).toBeInTheDocument()
    expect(screen.getByText('1 support conversation')).toBeInTheDocument()
    expect(screen.getByText('3 leads from calls and messages')).toBeInTheDocument()
    expect(screen.getByText('Both already run Acme Tools: only the second link goes.')).toBeInTheDocument()
    expect(screen.getByText('The phone +919800000002 moves to the kept customer.')).toBeInTheDocument()
    expect(screen.getByText('2 small records stay with Asha.R@acme.test: the kept customer has its own.')).toBeInTheDocument()
    expect(screen.getByText('From then on Asha.R@acme.test and its phone sign in as asha@acme.test.')).toBeInTheDocument()
    expect(screen.getByText('Both are signed out and sign in again.')).toBeInTheDocument()
    expect(screen.queryByText(/^Nothing links these two customers/)).toBeNull()
    expect(confirmButton()).toBeDisabled()
    typeMail('asha@acme.test')
    expect(confirmButton()).toBeDisabled()
    typeMail(' asha.r@ACME.test ')
    expect(confirmButton()).not.toBeDisabled()
  })

  it('merges with the chosen name and reports it', async () => {
    const f = stubFetch(pair())
    const onDone = vi.fn()
    render(<MergeCustomersDialog open customers={[asha, ashaToo]} onClose={() => {}} onDone={onDone} />)
    await screen.findByText('Moves to asha@acme.test')
    fireEvent.click(screen.getByRole('radio', { name: 'Asha R' }))
    typeMail('Asha.R@acme.test')
    fireEvent.click(confirmButton())
    await waitFor(() => expect(onDone).toHaveBeenCalled())
    expect(postBody(f)).toEqual({ main: 'o-1', other: 'o-2', name: 'Asha R', confirm: 'Asha.R@acme.test' })
    expect(toastSuccess).toHaveBeenCalledWith('Asha.R@acme.test merged into asha@acme.test')
  })

  it('keeps the main name when the names agree or one is missing, and asks nothing', async () => {
    const f = stubFetch(pair())
    render(<MergeCustomersDialog open customers={[asha, third]} onClose={() => {}} onDone={() => {}} />)
    await screen.findByText('Moves to asha@acme.test')
    expect(screen.queryByText('Name to keep')).toBeNull()
    typeMail('rao@acme.test')
    fireEvent.click(confirmButton())
    await waitFor(() => expect(toastSuccess).toHaveBeenCalled())
    expect(postBody(f).name).toBe('Asha Rao')
  })

  it('swaps who stays, asking for the preview again and clearing the typed mail', async () => {
    const f = stubFetch(pair())
    render(<MergeCustomersDialog open customers={[asha, ashaToo]} onClose={() => {}} onDone={() => {}} />)
    await screen.findByText('Moves to asha@acme.test')
    typeMail('Asha.R@acme.test')
    fireEvent.click(screen.getByRole('radio', { name: 'Asha.R@acme.test' }))
    expect(await screen.findByText('Moves to Asha.R@acme.test')).toBeInTheDocument()
    expect(gets(f)).toEqual(['/api/admin/ecom/customers/merge?main=o-1&other=o-2', '/api/admin/ecom/customers/merge?main=o-2&other=o-1'])
    expect(screen.getByLabelText('Type asha@acme.test to confirm')).toHaveValue('')
  })

  it('offers who stays and which name one below the other, long mail addresses wrapping', async () => {
    stubFetch(pair())
    render(<MergeCustomersDialog open customers={[asha, ashaToo]} onClose={() => {}} onDone={() => {}} />)
    await screen.findByText('Moves to asha@acme.test')
    for (const [group, options] of [['Keep', ['asha@acme.test', 'Asha.R@acme.test']], ['Name to keep', ['Asha Rao', 'Asha R']]] as const) {
      const rows = Array.from(screen.getByRole('radiogroup', { name: group }).children) as HTMLElement[]
      expect(rows.map(r => r.textContent)).toEqual(options)
      for (const r of rows) expect(r.className).toContain('[overflow-wrap:anywhere]')
    }
    expect(screen.getByRole('radio', { name: 'asha@acme.test' })).toBeChecked()
  })

  it('with three customers, asks which one merges in', async () => {
    const f = stubFetch(pair())
    render(<MergeCustomersDialog open customers={[asha, ashaToo, third]} onClose={() => {}} onDone={() => {}} />)
    await screen.findByText('Moves to asha@acme.test')
    expect(screen.getByText('Customer to merge in')).toBeInTheDocument()
    fireEvent.click(within(screen.getByRole('radiogroup', { name: 'Customer to merge in' })).getByRole('radio', { name: 'rao@acme.test' }))
    await screen.findByLabelText('Type rao@acme.test to confirm')
    expect(gets(f).at(-1)).toBe('/api/admin/ecom/customers/merge?main=o-1&other=o-3')
  })

  it('names what blocks a merge and offers no confirmation', async () => {
    stubFetch(pair({ blocker: 'bank' }))
    render(<MergeCustomersDialog open customers={[asha, ashaToo]} onClose={() => {}} onDone={() => {}} />)
    expect(await screen.findByText(/^Asha\.R@acme\.test has bank details of its own and more than one business/)).toBeInTheDocument()
    expect(screen.queryByLabelText(/to confirm$/)).toBeNull()
    expect(confirmButton()).toBeDisabled()
  })

  it('names the platform\u2019s own workspace and a store application to finish first', async () => {
    stubFetch(pair({ blocker: 'pending', blockedBy: 'Asha Prints' }))
    const { unmount } = render(<MergeCustomersDialog open customers={[asha, ashaToo]} onClose={() => {}} onDone={() => {}} />)
    expect(await screen.findByText('The store application for Asha Prints is not finished. Approve it and let the store go live, or reject it, then merge.')).toBeInTheDocument()
    expect(confirmButton()).toBeDisabled()
    unmount()
    stubFetch(pair({ blocker: 'flagship' }))
    render(<MergeCustomersDialog open customers={[asha, ashaToo]} onClose={() => {}} onDone={() => {}} />)
    expect(await screen.findByText("Jeffi Stores' own workspace is never merged.")).toBeInTheDocument()
    expect(screen.queryByLabelText(/to confirm$/)).toBeNull()
  })

  it('warns plainly when nothing links the two, and still lets them merge', async () => {
    stubFetch(pair({ matched: false }))
    render(<MergeCustomersDialog open customers={[asha, ashaToo]} onClose={() => {}} onDone={() => {}} />)
    expect(await screen.findByText('Nothing links these two customers: no shared mail, phone or tax number. Merge only if you know they are one person.')).toBeInTheDocument()
    typeMail('Asha.R@acme.test')
    expect(confirmButton()).not.toBeDisabled()
  })

  it('says when nothing moves', async () => {
    stubFetch(pair({ moves: { businesses: [], shared: [], sites: [], walletInr: 0, invoices: 0, invoicedInr: 0, conversations: 0, leads: 0 } }))
    render(<MergeCustomersDialog open customers={[asha, ashaToo]} onClose={() => {}} onDone={() => {}} />)
    expect(await screen.findByText('No business, site, money, conversation or lead to move.')).toBeInTheDocument()
  })

  it('offers a retry when the preview does not load', async () => {
    let n = 0
    const f = stubFetch((main, other) => (n++ === 0 ? null : preview(byId[main], byId[other])))
    render(<MergeCustomersDialog open customers={[asha, ashaToo]} onClose={() => {}} onDone={() => {}} />)
    expect(await screen.findByText("Couldn't check what moves.")).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }))
    expect(await screen.findByText('Moves to asha@acme.test')).toBeInTheDocument()
    expect(gets(f)).toHaveLength(2)
  })

  it('reports a refused merge: a wrong mail keeps the preview, a blocker reloads it', async () => {
    const f = stubFetch(pair(), { status: 400, body: { ok: false, error: 'confirmMismatch' } })
    const { unmount } = render(<MergeCustomersDialog open customers={[asha, ashaToo]} onClose={() => {}} onDone={() => {}} />)
    await screen.findByText('Moves to asha@acme.test')
    typeMail('Asha.R@acme.test')
    fireEvent.click(confirmButton())
    await waitFor(() => expect(toastError).toHaveBeenCalledWith('Type Asha.R@acme.test exactly.'))
    expect(gets(f)).toHaveLength(1)
    unmount()

    const g = stubFetch(pair(), { status: 409, body: { ok: false, error: 'merged' } })
    render(<MergeCustomersDialog open customers={[asha, ashaToo]} onClose={() => {}} onDone={() => {}} />)
    await screen.findByText('Moves to asha@acme.test')
    typeMail('Asha.R@acme.test')
    fireEvent.click(confirmButton())
    await waitFor(() => expect(toastError).toHaveBeenCalledWith('One of them was merged already.'))
    await waitFor(() => expect(gets(g)).toHaveLength(2))
  })

  it('names the business whose payouts would move, or the application started meanwhile, and reloads', async () => {
    const f = stubFetch(pair(), { status: 409, body: { ok: false, error: 'payout', store: 'Asha Prints' } })
    const { unmount } = render(<MergeCustomersDialog open customers={[asha, ashaToo]} onClose={() => {}} onDone={() => {}} />)
    await screen.findByText('Moves to asha@acme.test')
    typeMail('Asha.R@acme.test')
    fireEvent.click(confirmButton())
    await waitFor(() => expect(toastError).toHaveBeenCalledWith('Merging would send the takings of Asha Prints to another bank account. Nothing was merged.'))
    await waitFor(() => expect(gets(f)).toHaveLength(2))
    unmount()

    stubFetch(pair(), { status: 409, body: { ok: false, error: 'pending', store: 'Asha Prints' } })
    render(<MergeCustomersDialog open customers={[asha, ashaToo]} onClose={() => {}} onDone={() => {}} />)
    await screen.findByText('Moves to asha@acme.test')
    typeMail('Asha.R@acme.test')
    fireEvent.click(confirmButton())
    await waitFor(() => expect(toastError).toHaveBeenCalledWith('The store application for Asha Prints is not finished. Approve it and let the store go live, or reject it, then merge.'))
  })

  it('says so when the network fails', async () => {
    const onDone = vi.fn()
    stubFetch(pair(), 'down')
    render(<MergeCustomersDialog open customers={[asha, ashaToo]} onClose={() => {}} onDone={onDone} />)
    await screen.findByText('Moves to asha@acme.test')
    typeMail('Asha.R@acme.test')
    fireEvent.click(confirmButton())
    await waitFor(() => expect(toastError).toHaveBeenCalledWith('Network error. Try again.'))
    expect(onDone).not.toHaveBeenCalled()
  })
})
