import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, fireEvent, waitFor, cleanup, within } from '@testing-library/react'
import { presetsFor, type NumberFormat } from '@jeffi/api-contracts'

const showToast = vi.fn()
vi.mock('@/contexts/ToastContext', () => ({ useToast: () => ({ showToast }) }))
vi.mock('@/components/admin/site-controls/controls', () => ({
  SectionCard: ({ title, children }: { title: string; children: React.ReactNode }) => <section aria-label={title}>{children}</section>,
}))
// Has its own test (document-names.test.tsx).
vi.mock('@/components/admin/site-controls/numbering/DocumentNames', () => ({ default: () => null }))

import { AdminScopesProvider } from '@/contexts/AdminScopesContext'
import NumbersPanel from '@/components/admin/site-controls/numbering/NumbersPanel'
import NumberEditor from '@/components/admin/site-controls/numbering/NumberEditor'
import BlockRow from '@/components/admin/site-controls/numbering/BlockRow'
import { NumberExplainButton, NumberExplainer } from '@/components/admin/site-controls/numbering/NumberExplain'

const zone = { timeZone: 'Asia/Kolkata', fyStartMonth: 4 }
const fetchMock = vi.fn()
const ok = (body: unknown) => ({ ok: true, json: async () => body })

beforeEach(() => {
  vi.clearAllMocks()
  vi.stubGlobal('fetch', fetchMock)
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

function editor(start: NumberFormat, kind: Parameters<typeof NumberEditor>[0]['kind'] = 'order', extra: Partial<Parameters<typeof NumberEditor>[0]> = {}) {
  const onSave = vi.fn()
  const onBackToBefore = vi.fn()
  render(<NumberEditor kind={kind} start={start} zone={zone} isIndia custom={false} canWrite saving={false} onClose={vi.fn()} onSave={onSave} onBackToBefore={onBackToBefore} {...extra} />)
  return { onSave, onBackToBefore }
}

describe('Numbers tab', () => {
  it('lists every kind with the example of today, the old numbers where no format is set', async () => {
    fetchMock.mockResolvedValue(ok({ settings: null, invoicePrefix: 'ACME', isIndia: true, zone, widened: {} }))
    render(<AdminScopesProvider role="admin" scopes={['settings:read', 'settings:write']}><NumbersPanel /></AdminScopesProvider>)
    expect(await screen.findByText('Orders')).toBeTruthy()
    for (const kind of ['Invoices', 'Cash sales', 'Quotations', 'Purchase orders', 'Goods receipts', 'Bills', 'Enquiries', 'Support tickets']) expect(screen.getByText(kind)).toBeTruthy()
    expect(screen.getAllByText('As before')).toHaveLength(9)
    expect(screen.getByText(/^ACME\/\d\d-\d\d\/001$/)).toBeTruthy()
  })

  it('saves the edited format and shows the reason when the server refuses', async () => {
    fetchMock.mockResolvedValueOnce(ok({ settings: null, invoicePrefix: 'JS', isIndia: true, zone, widened: { order: '2026-12-30T10:00:00.000Z' } }))
    render(<AdminScopesProvider role="admin" scopes={['settings:read', 'settings:write']}><NumbersPanel /></AdminScopesProvider>)
    fireEvent.click(await screen.findByRole('button', { name: 'Change how Orders are numbered' }))
    expect(screen.getByText(/Endings were drawn one character longer/)).toBeTruthy()
    fetchMock.mockResolvedValueOnce({ ok: false, json: async () => ({ error: 'format', problems: [{ code: 'randomNeedsDate' }] }) })
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(showToast).toHaveBeenCalledWith(expect.stringMatching(/needs the full date/), 'error'))
    const [, init] = fetchMock.mock.calls[1]
    expect(init.method).toBe('PUT')
    expect(JSON.parse(init.body).kind).toBe('order')
  })
})

describe('the editor', () => {
  it('is a window named after its kind, with Save in its footer', () => {
    editor(presetsFor('order')[0].format)
    const dialog = screen.getByRole('dialog', { name: 'Orders: how new numbers are made' })
    expect(within(dialog).getByRole('button', { name: 'Save' }).closest('.dialog-footer')).toBeTruthy()
    // Labels name their fields, in the kit's one label style.
    for (const name of ['Start from', 'Add a part', 'Starts again']) expect(screen.getByText(name, { selector: 'label' }).className).toContain('text-xs')
  })

  it('prints a live example and samples, and refuses a short ending without the full date with a one-tap fix', () => {
    const { onSave } = editor({ blocks: [{ type: 'text', value: 'ORD' }], separator: '-', random: { length: 4, chars: 'mixed' } })
    expect(screen.getByText(/needs the full date/)).toBeTruthy()
    expect((screen.getByRole('button', { name: 'Save' }) as HTMLButtonElement).disabled).toBe(true)
    fireEvent.click(screen.getByRole('button', { name: 'Add the date' }))
    expect(screen.queryByText(/needs the full date/)).toBeNull()
    // The example and the three samples.
    expect(screen.getAllByText(/^ORD-\d{6}-[0-9A-HJKMNP-TV-Z]{4}$/)).toHaveLength(4)
    expect(screen.getByText('Cash on delivery')).toBeTruthy()
    expect(screen.getByText(/1,?0,?48,?576 possible endings\./)).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    expect(onSave).toHaveBeenCalledWith({ blocks: [{ type: 'text', value: 'ORD' }, { type: 'date', style: 'yymmdd' }], separator: '-', random: { length: 4, chars: 'mixed' } })
  })

  it('moves and removes parts with buttons a keyboard reaches', () => {
    const { onSave } = editor(presetsFor('order')[0].format)
    const parts = screen.getAllByRole('listitem').filter(li => li.closest('ol'))
    expect(parts.map(li => li.getAttribute('aria-label'))).toEqual(['Fixed text', 'Date', 'Running number'])
    fireEvent.click(within(parts[0]).getByRole('button', { name: 'Move down' }))
    expect(screen.getAllByRole('listitem').filter(li => li.closest('ol')).map(li => li.getAttribute('aria-label'))).toEqual(['Date', 'Fixed text', 'Running number'])
    fireEvent.click(within(screen.getAllByRole('listitem').filter(li => li.closest('ol'))[1]).getByRole('button', { name: 'Remove' }))
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    expect(onSave.mock.calls[0][0].blocks.map((b: { type: string }) => b.type)).toEqual(['date', 'counter'])
  })

  it('offers no random ending for Indian invoices and warns past 16 characters', () => {
    editor({ blocks: [{ type: 'text', value: 'INVOICEABC' }, { type: 'fy', style: 'dash' }, { type: 'counter', length: 4, start: 1, restart: 'fy' }], separator: '/', random: { length: 0, chars: 'mixed' } }, 'invoice')
    expect(screen.queryByText('Random ending')).toBeNull()
    expect(screen.getByText(/^(1[7-9]|2\d) of 16 characters$/)).toBeTruthy()
    expect(screen.getByText(/at most 16 are allowed/)).toBeTruthy()
  })

  it('shows no save buttons to a reader and goes back to how it was for an own format', () => {
    const { onBackToBefore } = editor(presetsFor('order')[0].format, 'order', { custom: true })
    fireEvent.click(screen.getByRole('button', { name: 'Back to how it was' }))
    expect(onBackToBefore).toHaveBeenCalled()
    cleanup()
    editor(presetsFor('order')[0].format, 'order', { canWrite: false, custom: true })
    expect(screen.queryByRole('button', { name: 'Save' })).toBeNull()
  })
})

describe('a part', () => {
  it('sets the letters of a fact in capitals and turns off its first move up', () => {
    const onChange = vi.fn()
    render(
      <ol>
        <BlockRow block={{ type: 'fact', fact: 'payment' }} index={0} count={2} kind="order" zone={zone} onChange={onChange} onMove={vi.fn()} onRemove={vi.fn()} />
      </ol>
    )
    expect((screen.getByRole('button', { name: 'Move up' }) as HTMLButtonElement).disabled).toBe(true)
    fireEvent.change(screen.getByLabelText('Cash on delivery'), { target: { value: 'cd' } })
    expect(onChange).toHaveBeenCalledWith({ type: 'fact', fact: 'payment', letters: expect.objectContaining({ cod: 'CD' }) })
  })
})

describe('what a number says', () => {
  const answer = {
    explanations: [{ kind: 'order', source: 'current', parts: [{ type: 'text', text: 'ORD' }, { type: 'fact', text: 'C', fact: 'payment', value: 'cod' }, { type: 'random', text: 'K7Q2M' }] }],
    found: [{ kind: 'order', href: '/admin/orders/o1/view' }],
    names: {},
  }

  it('reads a typed number part by part and links the entry', async () => {
    fetchMock.mockResolvedValue(ok(answer))
    render(<NumberExplainer />)
    fireEvent.change(screen.getByLabelText('Type or paste a number'), { target: { value: 'ORD-C-K7Q2M' } })
    expect(await screen.findByText('Payment: Cash on delivery')).toBeTruthy()
    expect(screen.getByText('Random part')).toBeTruthy()
    expect(screen.getByRole('link', { name: 'Open' }).getAttribute('href')).toBe('/admin/orders/o1/view')
    expect(fetchMock.mock.calls[0][0]).toBe('/api/admin/numbering/explain?n=ORD-C-K7Q2M')
  })

  it('puts each part at the start and what it says at the end, with the time in the store’s zone and words', async () => {
    const parts = [{ type: 'text', text: 'ORD' }, { type: 'madeAt', text: '1798653075866', value: '2026-12-30T17:51:15.866Z' }, { type: 'random', text: 'X232LK' }]
    fetchMock.mockResolvedValue(ok({ explanations: [{ kind: 'order', source: 'legacy', parts }], found: [{ kind: 'order', href: '/admin/orders/o1/view' }], names: {} }))
    render(<NumberExplainButton number="ORD-1798653075866-X232LK" />)
    fireEvent.click(screen.getByRole('button', { name: 'What this number says' }))
    const made = await screen.findByText(/^Made at 30 Dec 2026, 11:21\s?pm$/i)
    expect(screen.queryByText(/2026-12-30T/)).toBeNull()
    const says = made.closest('dd')!
    expect(says.className).toContain('text-end')
    expect(says.previousElementSibling!.textContent).toBe('1798653075866')
    expect(screen.getAllByRole('term').map(e => e.textContent)).toEqual(['ORD', '1798653075866', 'X232LK'])
    expect(screen.getByText('Earlier numbering')).toBeTruthy()
    // "Open" is a button-like link of its own, and leaves the window.
    fireEvent.click(screen.getByRole('link', { name: 'Open' }))
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('writes dates, times and months of a number as the store does', async () => {
    const parts = [
      { type: 'date', text: '261230', value: '2026-12-30' },
      { type: 'date', text: '2612', value: '2026-12' },
      { type: 'time', text: '1751', value: '17:51' },
      { type: 'month', text: 'DEC', value: 12 },
      { type: 'replacementOf', text: 'ORD-1767000000000-7KQ2MA', value: 'ORD-1767000000000-7KQ2MA' },
    ]
    fetchMock.mockResolvedValue(ok({ explanations: [{ kind: 'order', source: 'current', parts }], found: [], names: {} }))
    render(<NumberExplainer />)
    fireEvent.change(screen.getByLabelText('Type or paste a number'), { target: { value: 'X' } })
    await screen.findByText('Date 30 Dec 2026')
    const says = screen.getAllByRole('definition').map(e => e.textContent!.replace(/\s/g, ' '))
    expect(says).toEqual(['Date 30 Dec 2026', 'Date Dec 2026', expect.stringMatching(/^Time 5:51 pm$/i), 'Month: December', 'The order it replaces'])
  })

  it('opens the same explanation from a detail page', async () => {
    fetchMock.mockResolvedValue(ok({ explanations: [], found: [], names: {} }))
    render(<NumberExplainButton number="ZZ-1" />)
    fireEvent.click(screen.getByRole('button', { name: 'What this number says' }))
    expect(await screen.findByText("This number doesn't match any format of this store.")).toBeTruthy()
  })
})
