import { describe, it, expect, vi } from 'vitest'
import { screen, fireEvent, waitFor } from '@testing-library/react'
import ChannelFilesPanel from '@/components/admin/marketplace/ChannelFilesPanel'
import ListingStatePanel from '@/components/admin/marketplace/ListingStatePanel'
import ReturnPiecesCheck from '@/components/admin/marketplace/ReturnPiecesCheck'
import { renderAs, res, routeFetch, bodyOf, callsTo, stubWide } from './marketplace-kit'

// The parts a channel of the shared console gets from its kit: its portal's files, its listing state, a return
// checked piece by piece. JioMart is the first such channel.
const showToast = vi.fn<(...a: any[]) => any>()
vi.mock('@/contexts/ToastContext', () => ({ useToastOptional: () => ({ showToast }), useToast: () => ({ showToast }) }))

const BASE = '/api/admin/marketplaces/jiomart'

describe('ChannelFilesPanel', () => {
  it('lists the kit files, previews one with its columns and reads it in', async () => {
    const kinds = [{ kind: 'order_report', direction: 'in', fields: [{ key: 'order_id', label: 'Order ID', required: true }] }, { kind: 'stock_file', direction: 'out', fields: [] }]
    const f = routeFetch([
      [`${BASE}/files/order_report`, (_u: string, init?: RequestInit) =>
        (init?.body as FormData).get('commit')
          ? res({ ok: true, imported: 2, unchanged: 1, failed: 0 })
          : res({ headers: ['Order ID'], mapping: { order_id: 'Order ID' }, problems: [], rows: 3, samples: {}, ready: 3, errors: [] })],
      [`${BASE}/files`, res({ kinds })],
    ])
    renderAs(<ChannelFilesPanel channel="jiomart" />)
    expect(await screen.findByText('Price and stock file')).toBeInTheDocument()
    fireEvent.change(screen.getByLabelText('Order & Return Report'), { target: { files: [new File(['a'], 'report.xlsx')] } })
    fireEvent.click(await screen.findByRole('button', { name: 'Read 3 record(s)' }))
    expect(await screen.findByText('Read in: 2 new or changed, 1 already known, 0 failed.')).toBeInTheDocument()
    expect(callsTo(f, `${BASE}/files/order_report`)).toHaveLength(2)
  })

  it('says a failed import in red, with what failed', async () => {
    routeFetch([
      [`${BASE}/files/order_report`, (_u: string, init?: RequestInit) =>
        (init?.body as FormData).get('commit')
          ? res({ ok: true, imported: 0, unchanged: 0, pending: 1, failed: 2, error: 'Row 3: no such SKU.' })
          : res({ headers: ['Order ID'], mapping: { order_id: 'Order ID' }, problems: [], rows: 3, samples: {}, ready: 3, errors: [] })],
      [`${BASE}/files`, res({ kinds: [{ kind: 'order_report', direction: 'in', fields: [{ key: 'order_id', label: 'Order ID', required: true }] }] })],
    ])
    renderAs(<ChannelFilesPanel channel="jiomart" />)
    fireEvent.change(await screen.findByLabelText('Order & Return Report'), { target: { files: [new File(['a'], 'report.xlsx')] } })
    fireEvent.click(await screen.findByRole('button', { name: 'Read 3 record(s)' }))
    const msg = await screen.findByText('Not all read in: 0 done, 2 failed, 1 still waiting. Row 3: no such SKU.')
    expect(msg.closest('div.rounded-xl')!.className).toContain('border-red-500')
    expect(screen.queryByText(/Read in: 0 new/)).toBeNull()
  })

  it('offers no upload to read-only staff', async () => {
    routeFetch([[`${BASE}/files`, res({ kinds: [{ kind: 'qc_log', direction: 'in', fields: [] }] })]])
    renderAs(<ChannelFilesPanel channel="jiomart" />, 'reader')
    expect(await screen.findByText('QC log')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Choose file' })).toBeNull()
  })
})

describe('ListingStatePanel', () => {
  it('shows each product with its state and what to do', async () => {
    stubWide()
    routeFetch([[`${BASE}/listings/state`, res({ listings: [{ productId: 'p1', name: 'Kettle', sku: 'K-1', state: 'unmatched', sentence: 'List it with the category file.' }] })]])
    renderAs(<ListingStatePanel channel="jiomart" />)
    expect(await screen.findByText('Not matched')).toBeInTheDocument()
    expect(screen.getByText('List it with the category file.')).toBeInTheDocument()
  })

  it('says why when the channel gives no state', async () => {
    routeFetch([[`${BASE}/listings/state`, res({ error: 'With files JioMart tells nothing here.' }, false)]])
    renderAs(<ListingStatePanel channel="jiomart" />)
    expect(await screen.findByText('With files JioMart tells nothing here.')).toBeInTheDocument()
  })
})

describe('ReturnPiecesCheck', () => {
  it('sends each line as good and bad pieces, as QC failed when one is bad', async () => {
    const f = routeFetch([[`${BASE}/returns/action`, res({ ok: true })]])
    const onDone = vi.fn()
    renderAs(<ReturnPiecesCheck channel="jiomart" returnId="r1" lines={[{ lineId: 'L1', label: 'Kettle', quantity: 2 }]} onDone={onDone} />)
    expect(screen.getByRole('button', { name: 'All good: pass QC' })).toBeEnabled()
    fireEvent.change(screen.getAllByLabelText('Good')[0], { target: { value: '1' } })
    fireEvent.change(screen.getAllByLabelText('Bad')[0], { target: { value: '1' } })
    fireEvent.click(screen.getByRole('button', { name: 'Record the check: good pieces back in stock' }))
    await waitFor(() => expect(onDone).toHaveBeenCalled())
    expect(bodyOf(f, `${BASE}/returns/action`)).toEqual({ id: 'r1', action: 'qc_fail', pieces: [{ lineId: 'L1', good: 1, bad: 1 }] })
  })

  it('stops at more pieces than the return holds', () => {
    routeFetch([])
    renderAs(<ReturnPiecesCheck channel="jiomart" returnId="r1" lines={[{ lineId: 'L1', label: 'Kettle', quantity: 1 }]} />)
    fireEvent.change(screen.getAllByLabelText('Bad')[0], { target: { value: '1' } })
    expect(screen.getByText('More pieces than the return holds.')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Record the check: good pieces back in stock' })).toBeDisabled()
  })
})
