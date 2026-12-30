import { describe, it, expect, vi, beforeEach } from 'vitest'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import SalesChannelsDialog from '@/components/admin/channels/SalesChannelsDialog'
import { AdminScopesProvider } from '@/contexts/AdminScopesContext'
import { bodyOf, callsTo, res, routeFetch } from '../admin-marketplace/marketplace-kit'

const showToast = vi.fn()
vi.mock('@/contexts/ToastContext', () => ({ useToastOptional: () => ({ showToast }), useToast: () => ({ showToast }) }))

const REACH = '/api/admin/channels/products'
const AMAZON = '/api/admin/channels/amazon/products'
const onClose = vi.fn()
const show = () =>
  render(
    <AdminScopesProvider role="staff" scopes={['products:read', 'amazon:write', 'flipkart:write', 'myntra:read']}>
      <SalesChannelsDialog what={{ filter: 'brand_id=b1' }} picked="All 40 that match the filters are selected" onClose={onClose} />
    </AdminScopesProvider>
  )

beforeEach(() => {
  showToast.mockReset()
  onClose.mockReset()
})

describe('many products on the sales channels', () => {
  it('asks once more before what is on sale there is taken off, and offers to send it at once', async () => {
    const f = routeFetch([
      [AMAZON, (_url: string, init?: RequestInit) => (JSON.parse(String(init?.body)).preview ? res({ ok: true, products: 40, there: 12, theirs: 0 }) : res({ ok: true, chosen: 0, changed: 40, batch: 'B' }))],
      [REACH, res({ channels: [{ channel: 'amazon', connected: true, sends: true, takesOff: true }, { channel: 'myntra', connected: true, sends: true, takesOff: true }] })],
    ])
    show()
    const dialog = screen.getByRole('dialog', { name: 'Sales channels' })
    expect(dialog).toHaveTextContent('All 40 that match the filters are selected')
    // Only what this person may change.
    expect(within(dialog).getAllByRole('listitem').map(l => l.querySelector('p')!.textContent)).toEqual(['Amazon', 'Flipkart'])
    await waitFor(() => expect(callsTo(f, REACH)).toHaveLength(1))

    fireEvent.click(within(dialog).getByRole('button', { name: 'Take off Amazon' }))
    const question = await screen.findByRole('dialog', { name: 'Take 40 products off Amazon?' })
    expect(question).toHaveTextContent('12 of them are on Amazon now.')
    // Escape answers the question and leaves the channels open.
    fireEvent.keyDown(question, { key: 'Escape' })
    await waitFor(() => expect(screen.queryByRole('dialog', { name: /^Take 40/ })).toBeNull())
    expect(onClose).not.toHaveBeenCalled()
    fireEvent.click(within(dialog).getByRole('button', { name: 'Close' }))
    expect(onClose).toHaveBeenLastCalledWith(false)

    const off = within(dialog).getByRole('button', { name: 'Take off Amazon' })
    await waitFor(() => expect(off).toBeEnabled())
    fireEvent.click(off)
    fireEvent.click(within(await screen.findByRole('dialog', { name: /^Take 40/ })).getByRole('button', { name: 'Take off Amazon' }))
    await waitFor(() => expect(showToast).toHaveBeenCalledWith(expect.stringMatching(/^40 products/), 'success', expect.objectContaining({ action: expect.objectContaining({ label: 'Send now' }) })))
    expect(callsTo(f, AMAZON).map((_, i) => bodyOf(f, AMAZON, i))).toEqual([
      { action: 'choose', listed: false, preview: true, filter: 'brand_id=b1' },
      { action: 'choose', listed: false, preview: true, filter: 'brand_id=b1' },
      { action: 'choose', listed: false, filter: 'brand_id=b1' },
    ])
    fireEvent.click(within(dialog).getByRole('button', { name: 'Close' }))
    expect(onClose).toHaveBeenLastCalledWith(true)
  })

  it('goes on with the picked products after a choice that took them out of the filter', async () => {
    const chosen = (batch: string, changed = 40) => res({ ok: true, chosen: 40, changed, batch })
    const f = routeFetch([[AMAZON, chosen('A1')], ['/api/admin/channels/flipkart/products', chosen('F1', 0)], [REACH, res({ channels: [] })]])
    show()
    fireEvent.click(screen.getByRole('button', { name: 'List on Amazon' }))
    await waitFor(() => expect(showToast).toHaveBeenCalledTimes(1))
    fireEvent.click(screen.getByRole('button', { name: 'List on Flipkart' }))
    await waitFor(() => expect(showToast).toHaveBeenLastCalledWith('Nothing changed.', 'info'))
    fireEvent.click(screen.getByRole('button', { name: 'List on Amazon' }))
    await waitFor(() => expect(callsTo(f, AMAZON)).toHaveLength(2))
    const moved = [{ channel: 'amazon', batch: 'A1' }]
    expect(bodyOf(f, AMAZON, 0)).toEqual({ action: 'choose', listed: true, filter: 'brand_id=b1' })
    expect(bodyOf(f, '/api/admin/channels/flipkart/products', 0)).toEqual({ action: 'choose', listed: true, filter: 'brand_id=b1', moved })
    expect(bodyOf(f, AMAZON, 1)).toEqual({ action: 'choose', listed: true, filter: 'brand_id=b1', moved })
  })

  it('works without knowing what the channel can take, and says when a change was refused', async () => {
    routeFetch([[REACH, res({ error: 'no' }, false)], ['/api/admin/channels/flipkart/products', res({ error: 'Not now' }, false)]])
    show()
    fireEvent.click(screen.getByRole('button', { name: 'List on Flipkart' }))
    await waitFor(() => expect(showToast).toHaveBeenCalledWith('Not now', 'error'))
    fireEvent.click(screen.getByRole('button', { name: 'Close' }))
    expect(onClose).toHaveBeenLastCalledWith(false)
  })
})
