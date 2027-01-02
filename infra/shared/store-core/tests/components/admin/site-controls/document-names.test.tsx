import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, fireEvent, waitFor, cleanup } from '@testing-library/react'
import { DEFAULT_DOCUMENT_NAMES } from '@jeffi/api-contracts'

const showToast = vi.fn()
vi.mock('@/contexts/ToastContext', () => ({ useToast: () => ({ showToast }) }))
vi.mock('@/components/admin/site-controls/controls', () => ({
  SectionCard: ({ title, children }: { title: string; children: React.ReactNode }) => <section aria-label={title}>{children}</section>,
}))

import { AdminScopesProvider } from '@/contexts/AdminScopesContext'
import DocumentNames from '@/components/admin/site-controls/numbering/DocumentNames'

const fetchMock = vi.fn()
const loaded = (names = DEFAULT_DOCUMENT_NAMES) => ({ ok: true, json: async () => ({ names, timeZone: 'Asia/Kolkata', store: 'Test Store' }) })
const show = (scopes: string[]) => render(<AdminScopesProvider role="admin" scopes={scopes}><DocumentNames /></AdminScopesProvider>)
const sent = () => JSON.parse(fetchMock.mock.calls.at(-1)![1].body)

beforeEach(() => {
  vi.clearAllMocks()
  vi.stubGlobal('fetch', fetchMock)
  vi.stubGlobal('requestAnimationFrame', (f: () => void) => (f(), 0))
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

describe('names of downloaded files', () => {
  it('shows every kind with an example of today', async () => {
    fetchMock.mockResolvedValue(loaded({ ...DEFAULT_DOCUMENT_NAMES, kinds: { shipping_label: 'Parcel {number}' } }))
    show(['settings:read', 'settings:write'])
    expect(await screen.findByText(/^Packing-slip_ORD-0042_\d{4}-\d\d-\d\d\.pdf$/)).toBeTruthy()
    expect(screen.getByText('Parcel ORD-0042.pdf')).toBeTruthy()
    // It wraps after an underscore, never inside the ending.
    expect(screen.getByText(/^Packing-slip_/).innerHTML).toMatch(/^Packing-slip_<wbr>ORD-0042_<wbr>[\d-]{10}\.pdf$/)
    expect(screen.getAllByText('Own name')).toHaveLength(1)
    expect(screen.getAllByText('As all documents')).toHaveLength(10)
  })

  it('adds a part with its separator, shows the result, and saves it for that kind alone', async () => {
    fetchMock.mockResolvedValueOnce(loaded())
    show(['settings:read', 'settings:write'])
    fireEvent.click(await screen.findByRole('button', { name: 'File name: Shipping labels' }))
    const field = screen.getByLabelText('File name') as HTMLInputElement
    fireEvent.change(field, { target: { value: 'Parcel' } })
    expect(screen.getByText(/This name can't be used/)).toBeTruthy()
    expect((screen.getByRole('button', { name: 'Save' }) as HTMLButtonElement).disabled).toBe(true)
    field.setSelectionRange(6, 6)
    fireEvent.click(screen.getByRole('button', { name: 'Customer or supplier' }))
    expect(field.value).toBe('Parcel_{party}')
    expect(screen.getByText('Parcel_Sample-Customer.pdf')).toBeTruthy()
    fetchMock.mockResolvedValueOnce({ ok: true, json: async () => ({ ok: true }) })
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(showToast).toHaveBeenCalledWith('Saved. New downloads take this name.', 'success'))
    expect(sent()).toEqual({ ...DEFAULT_DOCUMENT_NAMES, kinds: { shipping_label: 'Parcel_{party}' } })
  })

  it('goes back to the name for all', async () => {
    fetchMock.mockResolvedValueOnce(loaded({ ...DEFAULT_DOCUMENT_NAMES, kinds: { invoice: 'Bill {number}', list: '{document}' } }))
    show(['settings:read', 'settings:write'])
    fireEvent.click(await screen.findByRole('button', { name: 'File name: Invoices' }))
    fetchMock.mockResolvedValueOnce({ ok: true, json: async () => ({ ok: true }) })
    fireEvent.click(screen.getByRole('button', { name: 'Use the name for all documents' }))
    await waitFor(() => expect(sent().kinds).toEqual({ list: '{document}' }))
  })

  it('only shows the rule to people who may not change it', async () => {
    fetchMock.mockResolvedValueOnce(loaded())
    show(['settings:read'])
    fireEvent.click(await screen.findByRole('button', { name: 'File name: All documents' }))
    expect((screen.getByLabelText('File name') as HTMLInputElement).disabled).toBe(true)
    expect(screen.queryByRole('button', { name: 'Save' })).toBeNull()
  })
})
