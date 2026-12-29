import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen } from '@testing-library/react'

vi.mock('@/contexts/ToastContext', () => ({ useToast: () => ({ showToast: vi.fn() }), useToastOptional: () => ({ showToast: vi.fn() }) }))
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: vi.fn() }), usePathname: () => '/admin/customers/u1/view', useSearchParams: () => new URLSearchParams() }))

import CustomerConversations from '@admin/app/(admin)/admin/customers/[id]/_components/CustomerConversations'
import CustomerEngagementChips from '@admin/app/(admin)/admin/customers/[id]/_components/CustomerEngagementChips'
import { asAdmin } from '../_support'

const item = (id: string, channel: string, actor: string | null, subject: string) => ({
  id, channel, direction: channel === 'note' ? 'internal' : 'outbound', at: '2026-12-20T10:00:00.000Z', threadId: null, threadLabel: null,
  actor, subject, body: '', status: 'sent', entityType: null, entityId: null, attachments: [], href: null,
})

describe('the customer page', () => {
  beforeEach(() => {
    const items = [
      item('m1', 'email', 'payment_status', 'Payment received'),
      item('m2', 'email', 'edd_update', 'Your delivery date'),
      item('m3', 'email', 'admin_notification', 'New order'),
      item('m4', 'email', 'campaign', 'Winter sale'),
      item('n1', 'note', 'asha_k', 'Called back'),
    ]
    vi.stubGlobal('fetch', vi.fn(async (url: string) => ({
      ok: true,
      json: async () => (String(url).includes('/summary') ? null : String(url).includes('/conversations') ? { items, nextBefore: null } : { sessions: [] }),
    })))
  })

  it('names the mails of the conversation history in words, and leaves the names of people alone', async () => {
    render(asAdmin(<CustomerConversations customerId="u1" email="a@b.test" phone={null} canWrite />))
    expect(await screen.findByText('Payment status')).toBeInTheDocument()
    for (const name of ['Delivery date update', 'Team notification', 'Campaign', 'asha_k']) expect(screen.getByText(name)).toBeInTheDocument()
    for (const stored of ['payment_status', 'edd_update', 'admin_notification']) expect(screen.queryByText(stored)).toBeNull()
  })

  it('says how many days ago the last message came, not only the time of day', async () => {
    const summary = {
      counts30d: {}, counts90d: {}, openChats: 0, awaitingReply: false, awaitingReplySince: null, medianFirstResponseMinutes: null,
      lastInboundAt: new Date(Date.now() - 3 * 86400_000).toISOString(), lastOutboundAt: '2020-01-05T10:00:00.000Z',
    }
    vi.stubGlobal('fetch', vi.fn(async (url: string) => ({
      ok: true,
      json: async () => (String(url).includes('/summary') ? summary : String(url).includes('/conversations') ? { items: [], nextBefore: null } : { sessions: [] }),
    })))
    render(asAdmin(<CustomerConversations customerId="u1" email="a@b.test" phone={null} canWrite />))
    expect((await screen.findByText('Last inbound')).nextElementSibling).toHaveTextContent('3d ago')
    expect(screen.getByText('Last outbound').nextElementSibling).toHaveTextContent(/2020/)
  })

  it('stacks the chat tiles where two do not have room for their words', () => {
    render(asAdmin(<CustomerEngagementChips customerId="u1" phone="+49 151 000000" />))
    const tiles = screen.getByRole('button', { name: /Support Chat/ }).parentElement!
    expect(tiles.className).toContain('auto-fill')
    expect(tiles.className).not.toContain('grid-cols-2')
  })
})
