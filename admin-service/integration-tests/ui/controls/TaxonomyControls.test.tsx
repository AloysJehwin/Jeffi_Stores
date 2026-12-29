import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import { AdminScopesProvider } from '@/contexts/AdminScopesContext'

const showToast = vi.fn<(...a: any[]) => any>()
vi.mock('@/contexts/ToastContext', () => ({ useToast: () => ({ showToast }), useToastOptional: () => ({ showToast }) }))
const confirm = vi.fn<(...a: any[]) => any>()
vi.mock('@/contexts/ConfirmContext', () => ({ useConfirm: () => confirm }))
const cfg = vi.hoisted(() => ({ region: undefined as undefined | Record<string, unknown> }))
vi.mock('@/contexts/StoreConfigContext', async importOriginal => {
  const actual = await importOriginal<typeof import('@/contexts/StoreConfigContext')>()
  return { ...actual, useStoreConfig: () => ({ ...actual.useStoreConfig(), region: cfg.region }) }
})
vi.mock('@admin/app/(admin)/admin/controls/_components/ControlsLoadingParts', () => ({ ProductRowsSkeleton: () => <div>rows-skeleton</div> }))
vi.mock('@/components/admin/AdminSelect', () => ({
  default: ({ value, onChange, options, ariaLabel }: any) => (
    <select aria-label={ariaLabel} value={value} onChange={e => onChange(e.target.value)}>
      <option value="">--</option>
      {options.map((o: any) => (
        <option key={o.value} value={o.value}>
          {o.label}
        </option>
      ))}
    </select>
  ),
}))

import TaxonomyControls from '@admin/app/(admin)/admin/controls/_components/TaxonomyControls'

const C1 = '11111111-1111-4111-8111-111111111111'
const C2 = '22222222-2222-4222-8222-222222222222'
const ROWS = [
  { id: C1, name: 'Power Tools', is_active: true, is_featured: false, parent_name: null, product_count: 12 },
  { id: C2, name: 'Drills', is_active: false, is_featured: false, parent_name: 'Power Tools', product_count: 1 },
]
const json = (ok: boolean, body: unknown = {}) => ({ ok, json: async () => body })
const fetchMock = vi.fn()
const onStarted = vi.fn()

function draw({ target = 'categories', busy = false, refreshKey = 0, scopes = ['controls:write'] }: { target?: 'categories' | 'brands'; busy?: boolean; refreshKey?: number; scopes?: string[] } = {}) {
  const ui = (key: number) => (
    <AdminScopesProvider role="super_admin" scopes={scopes}>
      <TaxonomyControls target={target} busy={busy} refreshKey={key} onStarted={onStarted} />
    </AdminScopesProvider>
  )
  const view = render(ui(refreshKey))
  return { ...view, again: (key: number) => view.rerender(ui(key)) }
}
const listCalls = () => fetchMock.mock.calls.filter(c => String(c[0]).startsWith('/api/admin/controls?')).map(c => String(c[0]))
const posted = () => JSON.parse(fetchMock.mock.calls.find(c => c[1]?.method === 'POST')![1].body)
const choose = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } })
const pick = (name: string) => fireEvent.click(screen.getByRole('checkbox', { name: new RegExp(`^${name}`) }))

beforeEach(() => {
  cfg.region = undefined
  for (const m of [showToast, confirm, onStarted]) m.mockReset()
  confirm.mockResolvedValue(true)
  fetchMock.mockReset()
  fetchMock.mockImplementation(async (url: string, init?: any) =>
    init?.method === 'POST' ? json(true, { success: true, log_id: 'l1', status: 'queued', total: 2 }) : json(true, { rows: ROWS })
  )
  vi.stubGlobal('fetch', fetchMock)
})

describe('TaxonomyControls', () => {
  it('lists the categories with their parent, products and state, none chosen', async () => {
    draw()
    expect(await screen.findByText('Drills')).toBeInTheDocument()
    expect(listCalls()).toEqual(['/api/admin/controls?target=categories'])
    expect(screen.getByText('In Power Tools')).toBeInTheDocument()
    expect(screen.getByText('12 products')).toBeInTheDocument()
    expect(screen.getAllByText('Inactive').filter(e => e.tagName !== 'OPTION')).toHaveLength(1)
    expect(screen.getByText('0 of 2 selected')).toBeInTheDocument()
    expect(screen.getByText('Select categories first')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Apply to 0 categories' })).toBeDisabled()
  })

  it('filters by name and state', async () => {
    draw()
    await screen.findByText('Drills')
    fireEvent.change(screen.getByLabelText('Search'), { target: { value: ' drill ' } })
    await waitFor(() => expect(listCalls()).toContain('/api/admin/controls?target=categories&search=drill'))
    choose('Status', 'false')
    await waitFor(() => expect(listCalls()).toContain('/api/admin/controls?target=categories&search=drill&is_active=false'))
  })

  it('starts one change for the chosen categories and hands it to History', async () => {
    draw()
    await screen.findByText('Drills')
    fireEvent.click(screen.getByRole('button', { name: 'Select All' }))
    choose('Operation', 'set_featured')
    choose('Value', 'true')
    fireEvent.click(screen.getByRole('button', { name: 'Apply to 2 categories' }))
    await waitFor(() => expect(showToast).toHaveBeenCalledWith('Featured started. History below shows its progress.', 'success'))
    expect(confirm).toHaveBeenCalledWith(expect.objectContaining({ title: 'Apply: Featured?', variant: 'default', message: expect.stringContaining('This changes 2 categories in the background') }))
    expect(posted()).toEqual({ target: 'categories', operation: 'set_featured', value: 'true', ids: [C1, C2] })
    expect(onStarted).toHaveBeenCalledTimes(1)
  })

  it('warns before taking categories off sale, and sends nothing when declined', async () => {
    confirm.mockResolvedValue(false)
    draw()
    await screen.findByText('Drills')
    pick('Power Tools')
    choose('Operation', 'set_active')
    expect(screen.getByText(/also takes its sub-categories and their products off sale/)).toBeInTheDocument()
    choose('Value', 'false')
    fireEvent.click(screen.getByRole('button', { name: 'Apply to 1 category' }))
    await waitFor(() => expect(confirm).toHaveBeenCalledWith(expect.objectContaining({ variant: 'danger' })))
    expect(fetchMock.mock.calls.some(c => c[1]?.method === 'POST')).toBe(false)
  })

  it('sends a return policy with its window, and only a window it can take', async () => {
    draw()
    await screen.findByText('Drills')
    pick('Drills')
    choose('Operation', 'set_returns')
    choose('Value', 'true')
    expect(screen.getByLabelText('Window (days)')).toHaveAttribute('inputmode', 'numeric')
    fireEvent.change(screen.getByLabelText('Window (days)'), { target: { value: '400' } })
    expect(screen.getByRole('button', { name: 'Apply to 1 category' })).toBeDisabled()
    fireEvent.change(screen.getByLabelText('Window (days)'), { target: { value: '10' } })
    fireEvent.click(screen.getByRole('button', { name: 'Apply to 1 category' }))
    await waitFor(() => expect(posted()).toEqual({ target: 'categories', operation: 'set_returns', value: { allowed: 'true', days: '10' }, ids: [C2] }))
  })

  it('clears a default so the store default applies again', async () => {
    draw()
    await screen.findByText('Drills')
    pick('Power Tools')
    choose('Operation', 'set_default_gst_rate')
    choose('Value', 'none')
    fireEvent.click(screen.getByRole('button', { name: 'Apply to 1 category' }))
    await waitFor(() => expect(posted().value).toBe(''))
    expect(confirm).toHaveBeenCalledWith(expect.objectContaining({ message: expect.stringContaining('This clears the value on 1 category') }))
  })

  it('offers brands only what brands have, and no Indian tax fields abroad', async () => {
    const ops = () => Array.from((screen.getByLabelText('Operation') as HTMLSelectElement).options).map(o => o.value)
    cfg.region = { country: 'DE', isIndia: false }
    const abroad = draw()
    await screen.findByText('Drills')
    expect(ops()).toContain('set_show_in_nav')
    for (const key of ['set_default_gst_rate', 'set_default_hsn_code', 'set_cod_allowed', 'set_country_of_origin']) expect(ops()).not.toContain(key)
    abroad.unmount()
    cfg.region = undefined
    fetchMock.mockImplementation(async () => json(true, { rows: [{ ...ROWS[0], name: 'Bosch' }] }))
    draw({ target: 'brands' })
    await screen.findByText('Bosch')
    expect(listCalls()).toContain('/api/admin/controls?target=brands')
    expect(ops()).toEqual(expect.arrayContaining(['set_active', 'set_returns', 'set_country_of_origin', 'set_default_lead_time_days']))
    for (const key of ['set_show_in_nav', 'set_listing_layout', 'set_default_gst_rate']) expect(ops()).not.toContain(key)
    expect(screen.getByRole('button', { name: 'Apply to 0 brands' })).toBeDisabled()
  })

  it('holds the change back while another runs, and offers none without write access', async () => {
    const { unmount } = draw({ busy: true })
    await screen.findByText('Drills')
    pick('Drills')
    choose('Operation', 'set_featured')
    choose('Value', 'true')
    expect(screen.getByRole('button', { name: 'Apply to 1 category' })).toBeDisabled()
    expect(screen.getByText('A change is still running. The next one can start when it has finished.')).toBeInTheDocument()
    unmount()
    draw({ scopes: ['controls:read'] })
    await screen.findByText('Drills')
    expect(screen.queryByRole('button', { name: /Apply to/ })).toBeNull()
  })

  it('says why a change was refused', async () => {
    fetchMock.mockImplementation(async (url: string, init?: any) =>
      init?.method === 'POST' ? json(false, { error: 'Another change is still running.' }) : json(true, { rows: ROWS })
    )
    draw()
    await screen.findByText('Drills')
    pick('Drills')
    choose('Operation', 'set_featured')
    choose('Value', 'false')
    fireEvent.click(screen.getByRole('button', { name: 'Apply to 1 category' }))
    await waitFor(() => expect(showToast).toHaveBeenCalledWith('Another change is still running.', 'error'))
    expect(onStarted).not.toHaveBeenCalled()
  })

  it('shows a load error and an empty list', async () => {
    fetchMock.mockImplementation(async () => json(false, { error: 'List down' }))
    const { unmount } = draw()
    expect(await screen.findByText('List down')).toBeInTheDocument()
    unmount()
    fetchMock.mockImplementation(async () => json(true, { rows: [] }))
    draw({ target: 'brands' })
    expect(await screen.findByText('No brands match.')).toBeInTheDocument()
    // No frame of its own inside the step's card.
    expect(screen.getByText('No brands match.').parentElement).not.toHaveClass('border')
  })

  it('reloads quietly after a change ended, keeping what is still listed chosen', async () => {
    const { again } = draw()
    await screen.findByText('Drills')
    pick('Drills')
    fetchMock.mockImplementation(async () => json(true, { rows: [ROWS[1]] }))
    again(1)
    await waitFor(() => expect(screen.queryByText('Power Tools', { selector: 'span' })).toBeNull())
    expect(screen.getByText('1 of 1 selected')).toBeInTheDocument()
    expect(screen.queryByText('rows-skeleton')).toBeNull()
  })
})
