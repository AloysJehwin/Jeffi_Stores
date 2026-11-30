import { describe, it, expect, vi, beforeEach } from 'vitest'
import { screen, fireEvent, waitFor } from '@testing-library/react'
import ChannelOrders from '@/components/admin/marketplace/ChannelOrders'
import { renderAs, res, routeFetch, callsTo, bodyOf, stubWide } from './marketplace-kit'

// ChannelOrders: the queue plus "Create test order", shown to writers on non-live channels only.
const showToast = vi.fn<(...a: any[]) => any>()
vi.mock('@/contexts/ToastContext', () => ({ useToastOptional: () => ({ showToast }), useToast: () => ({ showToast }) }))
vi.mock('@/contexts/ConfirmContext', () => ({ useConfirm: () => async () => true, usePrompt: () => async () => null }))
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }),
  usePathname: () => '/admin/myntra',
  useSearchParams: () => new URLSearchParams(),
}))

const CONSOLE = /\/api\/admin\/[a-z]+\/console/
const TEST_ORDER = '/api/admin/orders/marketplace/test-order'
const counts = { new: 0, to_pack: 0, rtd: 0, shipped: 0, closed: 0 }

function stub(mode: 'live' | 'sandbox') {
  return routeFetch([
    [CONSOLE, res({ orders: [], counts, modes: { myntra: mode } })],
    [TEST_ORDER, res({ ok: true, externalOrderId: 'MYN-T1' })],
  ])
}

describe('ChannelOrders', () => {
  beforeEach(() => {
    showToast.mockClear()
    stubWide()
  })

  it('offers a test order on a sandbox channel and posts it, then reloads the queue', async () => {
    const f = stub('sandbox')
    renderAs(<ChannelOrders channel="myntra" />)
    const btn = await screen.findByRole('button', { name: /Create test order/ })
    const before = callsTo(f, CONSOLE).length
    fireEvent.click(btn)
    await waitFor(() => expect(callsTo(f, TEST_ORDER)).toHaveLength(1))
    expect(bodyOf(f, TEST_ORDER)).toEqual({ channel: 'myntra' })
    await waitFor(() => expect(callsTo(f, CONSOLE).length).toBeGreaterThan(before))
  })

  it('hides the test-order button on a live channel', async () => {
    const f = stub('live')
    renderAs(<ChannelOrders channel="myntra" />)
    await waitFor(() => expect(callsTo(f, CONSOLE).length).toBeGreaterThan(0))
    await waitFor(() => expect(screen.queryByRole('button', { name: /Create test order/ })).toBeNull())
  })

  it('hides the test-order button from read-only staff', async () => {
    const f = stub('sandbox')
    renderAs(<ChannelOrders channel="myntra" />, 'reader')
    await waitFor(() => expect(callsTo(f, CONSOLE).length).toBeGreaterThan(0))
    expect(screen.queryByRole('button', { name: /Create test order/ })).toBeNull()
  })
})
