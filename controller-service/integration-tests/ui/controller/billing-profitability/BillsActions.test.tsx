import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'

const nav = vi.hoisted(() => ({ refresh: vi.fn() }))
const scopes = vi.hoisted(() => ({ canWrite: true }))
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: nav.refresh }) }))
vi.mock('@/contexts/AdminScopesContext', () => ({ useCanWrite: () => scopes.canWrite }))
const confirm = vi.hoisted(() => vi.fn())
vi.mock('@/contexts/ConfirmContext', () => ({ useConfirm: () => confirm }))
// Stand-ins for the custom select and date picker: a plain <select> / <input> with the same accessible names.
vi.mock('@/components/admin/AdminSelect', () => ({
  default: ({ ariaLabel, value, options, onChange }: any) => (
    <select aria-label={ariaLabel} value={value} onChange={e => onChange(e.target.value)}>
      {options.map((o: any) => (
        <option key={o.value} value={o.value}>
          {o.label}
        </option>
      ))}
    </select>
  ),
}))
vi.mock('@/components/ui/DatePicker', () => ({
  default: (p: any) => <input aria-label={p['aria-label']} value={p.value} onChange={e => p.onChange(e.target.value)} />,
}))

import BillsActions, { DeleteBillButton } from '@controller/app/(controller)/controller/billing/_components/profitability/BillsActions'
import { STORE_A, STORE_B, period, storeOptions } from './fixtures'

const API = '/api/admin/ecom/billing/costs'
const fetchMock = vi.fn<(...a: any[]) => any>()
const reply = (ok: boolean, body: unknown, status = ok ? 200 : 500) => ({ ok, status, json: async () => body })
const badJson = (status: number) => ({ ok: false, status, json: () => Promise.reject(new Error('not json')) })

beforeEach(() => {
  scopes.canWrite = true
  fetchMock.mockReset()
  nav.refresh.mockReset()
  confirm.mockReset().mockResolvedValue(true)
  vi.stubGlobal('fetch', fetchMock)
})
afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

const actions = (tenant = '') => render(<BillsActions period={period} stores={storeOptions} tenant={tenant} />)
const sync = () => fireEvent.click(screen.getByRole('button', { name: /Sync now|Syncing/ }))
const openForm = () => fireEvent.click(screen.getByRole('button', { name: /Record a bill/ }))
const pick = (name: string, value: string) => fireEvent.change(screen.getByRole('combobox', { name }), { target: { value } })
const type = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } })
const save = () => fireEvent.click(screen.getByRole('button', { name: 'Save bill' }))
const posted = () => JSON.parse(fetchMock.mock.calls[0][1].body)

describe('BillsActions: Sync now', () => {
  it('posts to the sync endpoint, reports each source that ran and refreshes the page', async () => {
    fetchMock.mockResolvedValue(
      reply(true, {
        results: [
          { source: 'aws', ok: true, rows: 42 },
          { source: 'azure', ok: false, error: 'Cost Management returned 429', rows: 0 },
          { source: 'twilio', ok: false, skipped: 'not set up', rows: 0 },
        ],
      })
    )
    actions()
    sync()
    expect(await screen.findByRole('status')).toHaveTextContent('aws: 42 rows · azure: Cost Management returned 429')
    expect(screen.getByRole('status')).not.toHaveTextContent('twilio')
    const [url, init] = fetchMock.mock.calls[0]
    expect(url).toBe(`${API}/sync`)
    expect(init.method).toBe('POST')
    expect(init.body).toBe('{}')
    await waitFor(() => expect(nav.refresh).toHaveBeenCalledTimes(1))
  })

  it('says no source is set up when every result was skipped', async () => {
    fetchMock.mockResolvedValue(reply(true, { results: [{ source: 'aws', ok: false, skipped: 'not set up', rows: 0 }] }))
    actions()
    sync()
    expect(await screen.findByText('No bill source is set up yet')).toBeInTheDocument()
    await waitFor(() => expect(nav.refresh).toHaveBeenCalled())
  })

  it('says no source is set up when the response has no results', async () => {
    fetchMock.mockResolvedValue(reply(true, {}))
    actions()
    sync()
    expect(await screen.findByText('No bill source is set up yet')).toBeInTheDocument()
  })

  it('shows the API error and does not refresh when the sync fails', async () => {
    fetchMock.mockResolvedValue(reply(false, { error: 'Forbidden' }, 403))
    actions()
    sync()
    expect(await screen.findByText('Forbidden')).toBeInTheDocument()
    expect(nav.refresh).not.toHaveBeenCalled()
  })

  it.each([
    ['an error response without a message', () => fetchMock.mockResolvedValue(badJson(500))],
    ['a network failure', () => fetchMock.mockRejectedValue(new Error('offline'))],
  ])('says Sync failed on %s', async (_n, fail) => {
    fail()
    actions()
    sync()
    expect(await screen.findByText('Sync failed')).toBeInTheDocument()
    expect(nav.refresh).not.toHaveBeenCalled()
  })

  it('disables the button and says Syncing while the request runs', async () => {
    let done: (v: unknown) => void = () => {}
    fetchMock.mockReturnValue(new Promise(r => (done = r)))
    actions()
    sync()
    const busy = await screen.findByRole('button', { name: /Syncing/ })
    expect(busy).toBeDisabled()
    done(reply(true, { results: [] }))
    expect(await screen.findByRole('button', { name: /Sync now/ })).toBeEnabled()
  })
})

describe('BillsActions: Record a bill', () => {
  it('opens and closes the form from the toggle button', () => {
    actions()
    expect(screen.queryByRole('form', { name: 'Record a bill' })).toBeNull()
    const toggle = screen.getByRole('button', { name: /Record a bill/ })
    expect(toggle).toHaveAttribute('aria-expanded', 'false')
    fireEvent.click(toggle)
    expect(screen.getByRole('form', { name: 'Record a bill' })).toBeInTheDocument()
    expect(toggle).toHaveAttribute('aria-expanded', 'true')
    fireEvent.click(toggle)
    expect(screen.queryByRole('form', { name: 'Record a bill' })).toBeNull()
  })

  it('closes the form on Cancel without posting', () => {
    actions()
    openForm()
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))
    expect(screen.queryByRole('form', { name: 'Record a bill' })).toBeNull()
    expect(fetchMock).not.toHaveBeenCalled()
    expect(nav.refresh).not.toHaveBeenCalled()
  })

  it('starts from the period, Google, AI providers, INR and the whole platform', () => {
    actions()
    openForm()
    expect(screen.getByRole('combobox', { name: 'Provider' })).toHaveValue('google')
    expect(screen.getByRole('combobox', { name: 'Category' })).toHaveValue('ai')
    expect(screen.getByRole('combobox', { name: 'Currency' })).toHaveValue('INR')
    expect(screen.getByRole('combobox', { name: 'Store' })).toHaveValue('')
    expect(screen.getByLabelText('Bill from')).toHaveValue(period.from)
    expect(screen.getByLabelText('Bill to')).toHaveValue(period.to)
  })

  it('preselects the selected store', () => {
    actions(STORE_A)
    openForm()
    expect(screen.getByRole('combobox', { name: 'Store' })).toHaveValue(STORE_A)
  })

  it.each([
    ['azure', 'cloud'],
    ['aws', 'cloud'],
    ['twilio', 'messaging'],
    ['razorpay', 'fees'],
    ['replicate', 'ai'],
  ])('sets the category from the provider: %s gives %s', (provider, category) => {
    actions()
    openForm()
    pick('Category', 'domains')
    pick('Provider', provider)
    expect(screen.getByRole('combobox', { name: 'Category' })).toHaveValue(category)
  })

  it('shows a name field for Other and keeps the chosen category', () => {
    actions()
    openForm()
    expect(screen.queryByLabelText('Provider name')).toBeNull()
    pick('Category', 'domains')
    pick('Provider', 'other')
    expect(screen.getByLabelText('Provider name')).toBeInTheDocument()
    expect(screen.getByRole('combobox', { name: 'Category' })).toHaveValue('domains')
    pick('Provider', 'azure')
    expect(screen.queryByLabelText('Provider name')).toBeNull()
  })

  it('asks for a provider name when Other is left blank', () => {
    actions()
    openForm()
    pick('Provider', 'other')
    type('Amount', '10')
    type('Provider name', '   ')
    save()
    expect(screen.getByRole('alert')).toHaveTextContent('Name the provider')
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it.each([
    ['empty', ''],
    ['blank', '   '],
    ['not a number', 'abc'],
    ['infinite', 'Infinity'],
  ])('asks for the amount when it is %s', (_n, amount) => {
    actions()
    openForm()
    type('Amount', amount)
    save()
    expect(screen.getByRole('alert')).toHaveTextContent('Enter the amount')
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('posts the bill for the whole platform, then closes the form and refreshes', async () => {
    fetchMock.mockResolvedValue(reply(true, { ok: true }))
    actions()
    openForm()
    type('Service or line', ' Gemini API ')
    type('Amount', '1234.5')
    pick('Currency', 'USD')
    type('Invoice no. (optional)', ' INV-1 ')
    type('Note (optional)', ' a note ')
    save()
    await waitFor(() => expect(screen.queryByRole('form', { name: 'Record a bill' })).toBeNull())
    const [url, init] = fetchMock.mock.calls[0]
    expect(url).toBe(API)
    expect(init.method).toBe('POST')
    expect(init.headers).toEqual({ 'Content-Type': 'application/json' })
    expect(posted()).toEqual({
      provider: 'google',
      service: 'Gemini API',
      category: 'ai',
      from: period.from,
      to: period.to,
      amount: 1234.5,
      currency: 'USD',
      tenantId: null,
      ref: 'INV-1',
      note: 'a note',
    })
    await waitFor(() => expect(nav.refresh).toHaveBeenCalledTimes(1))
  })

  it('sends an empty note as null and a typed provider name lower-cased and trimmed', async () => {
    fetchMock.mockResolvedValue(reply(true, {}))
    actions()
    openForm()
    pick('Provider', 'other')
    type('Provider name', ' Hetzner ')
    type('Amount', '-50')
    save()
    await waitFor(() => expect(fetchMock).toHaveBeenCalled())
    expect(posted()).toMatchObject({ provider: 'hetzner', amount: -50, note: null, ref: '', service: '', currency: 'INR' })
  })

  it('offers Credit as a category and posts it', async () => {
    fetchMock.mockResolvedValue(reply(true, {}))
    actions()
    openForm()
    const category = screen.getByRole('combobox', { name: 'Category' }) as HTMLSelectElement
    expect([...category.options].map(o => o.value)).toContain('credits')
    expect(screen.getByRole('option', { name: 'Credit (lowers what is paid)' })).toBeInTheDocument()
    pick('Category', 'credits')
    type('Amount', '500')
    save()
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1))
    expect(posted()).toMatchObject({ category: 'credits', amount: 500 })
  })

  it('sends a store picked in the form as tenantId', async () => {
    fetchMock.mockResolvedValue(reply(true, {}))
    actions()
    openForm()
    pick('Store', STORE_B)
    type('Amount', '5')
    save()
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1))
    expect(posted().tenantId).toBe(STORE_B)
  })

  it('sends the preselected store as tenantId, and null once switched back to the whole platform', async () => {
    fetchMock.mockResolvedValue(reply(true, {}))
    const { unmount } = actions(STORE_A)
    openForm()
    type('Amount', '5')
    save()
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1))
    expect(posted().tenantId).toBe(STORE_A)
    unmount()
    fetchMock.mockClear()
    actions(STORE_A)
    openForm()
    pick('Store', '')
    type('Amount', '5')
    save()
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1))
    expect(posted().tenantId).toBeNull()
  })

  it('posts the dates as edited, ignoring a cleared date', async () => {
    fetchMock.mockResolvedValue(reply(true, {}))
    actions()
    openForm()
    type('Bill from', '2026-10-28')
    type('Bill to', '')
    type('Amount', '5')
    save()
    await waitFor(() => expect(fetchMock).toHaveBeenCalled())
    expect(posted()).toMatchObject({ from: '2026-10-28', to: period.to })
  })

  it('shows the API error in an alert and keeps the form open', async () => {
    fetchMock.mockResolvedValue(reply(false, { error: 'The period ends before it starts' }, 400))
    actions()
    openForm()
    type('Amount', '5')
    save()
    expect(await screen.findByRole('alert')).toHaveTextContent('The period ends before it starts')
    expect(screen.getByRole('form', { name: 'Record a bill' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Save bill' })).toBeEnabled()
    expect(nav.refresh).not.toHaveBeenCalled()
  })

  it('falls back to the status code when the error body is not JSON', async () => {
    fetchMock.mockResolvedValue(badJson(502))
    actions()
    openForm()
    type('Amount', '5')
    save()
    expect(await screen.findByRole('alert')).toHaveTextContent('Failed (502)')
  })

  it('says Network error when the request cannot be made', async () => {
    fetchMock.mockRejectedValue(new Error('offline'))
    actions()
    openForm()
    type('Amount', '5')
    save()
    expect(await screen.findByRole('alert')).toHaveTextContent('Network error')
  })

  it('clears an earlier error when saving again', async () => {
    fetchMock.mockResolvedValueOnce(reply(false, { error: 'Nope' }, 400)).mockResolvedValueOnce(reply(true, {}))
    actions()
    openForm()
    type('Amount', '5')
    save()
    expect(await screen.findByRole('alert')).toHaveTextContent('Nope')
    save()
    await waitFor(() => expect(screen.queryByRole('alert')).toBeNull())
  })

  it('disables Save and says Saving while the request runs', async () => {
    let done: (v: unknown) => void = () => {}
    fetchMock.mockReturnValue(new Promise(r => (done = r)))
    actions()
    openForm()
    type('Amount', '5')
    save()
    expect(await screen.findByRole('button', { name: 'Saving…' })).toBeDisabled()
    done(reply(true, {}))
    await waitFor(() => expect(screen.queryByRole('form', { name: 'Record a bill' })).toBeNull())
  })
})

describe('DeleteBillButton', () => {
  const label = 'Sarvam 2026-11-01'
  const del = () => fireEvent.click(screen.getByRole('button', { name: `Delete ${label}` }))

  it('does nothing when the confirmation is declined', async () => {
    confirm.mockResolvedValue(false)
    render(<DeleteBillButton id="bill-1" label={label} />)
    del()
    await waitFor(() => expect(confirm).toHaveBeenCalledWith({ title: `Delete ${label}`, message: `Delete the bill "${label}"?`, variant: 'danger' }))
    expect(fetchMock).not.toHaveBeenCalled()
    expect(nav.refresh).not.toHaveBeenCalled()
  })

  it('sends DELETE with the encoded id once confirmed, then refreshes', async () => {
    fetchMock.mockResolvedValue(reply(true, {}))
    render(<DeleteBillButton id="a b/1" label={label} />)
    del()
    await waitFor(() => expect(nav.refresh).toHaveBeenCalledTimes(1))
    const [url, init] = fetchMock.mock.calls[0]
    expect(url).toBe(`${API}?id=a%20b%2F1`)
    expect(init.method).toBe('DELETE')
    expect(init.body).toBeUndefined()
  })

  it('shows the API error beside the button and does not refresh', async () => {
    fetchMock.mockResolvedValue(reply(false, { error: 'Bill not found' }, 404))
    render(<DeleteBillButton id="bill-1" label={label} />)
    del()
    expect(await screen.findByText('Bill not found')).toBeInTheDocument()
    expect(nav.refresh).not.toHaveBeenCalled()
    expect(screen.getByRole('button', { name: `Delete ${label}` })).toBeEnabled()
  })

  it.each([
    ['the status code', () => fetchMock.mockResolvedValue(badJson(500)), 'Failed (500)'],
    ['a network error', () => fetchMock.mockRejectedValue(new Error('offline')), 'Network error'],
  ])('falls back to %s', async (_n, fail, text) => {
    fail()
    render(<DeleteBillButton id="bill-1" label={label} />)
    del()
    expect(await screen.findByText(text)).toBeInTheDocument()
  })
})

describe('BillsActions: read-only access', () => {
  it('offers no Sync now, Record a bill or delete without ecom_billing:write', () => {
    scopes.canWrite = false
    const { container } = render(<BillsActions period={period} stores={storeOptions} tenant="" />)
    expect(container).toBeEmptyDOMElement()
    render(<DeleteBillButton id="b1" label="Gemini" />)
    expect(screen.queryByRole('button', { name: 'Delete Gemini' })).toBeNull()
  })
})
