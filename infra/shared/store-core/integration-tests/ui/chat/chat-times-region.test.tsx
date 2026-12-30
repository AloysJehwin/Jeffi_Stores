import { describe, it, expect, vi, beforeAll, beforeEach } from 'vitest'
import { render, screen } from '@testing-library/react'
import { INDIA_REGION, defaultsForCountry } from '@/lib/region/store-region'
import type { SupportMessage } from '@/lib/support/types'

// Support chat times on the store's clock; an Indian store's read as before.
const store = vi.hoisted(() => ({ region: undefined as any }))
vi.mock('@/contexts/StoreConfigContext', () => ({ useStoreConfig: () => ({ flags: {}, region: store.region }) }))

import MessageBubble from '@/components/chat/MessageBubble'
import MessageList from '@/components/chat/MessageList'

beforeAll(() => {
  if (!(Element.prototype as any).scrollTo) (Element.prototype as any).scrollTo = vi.fn()
})

// 20:00 UTC is 01:30 the next morning in India and 21:00 the same evening in Berlin.
const msg: SupportMessage = {
  id: 'm1',
  sessionId: 's1',
  sender: 'customer',
  senderName: 'Riya',
  text: 'hi',
  original: null,
  lang: 'en',
  at: '2026-01-05T20:00:00.000Z',
  status: 'sent',
  channel: 'web',
  payloads: [],
  attachments: [],
  clientId: null,
}
const GERMANY = { country: 'DE', isIndia: false, ...defaultsForCountry('DE') }

describe('support chat times by store region', () => {
  beforeEach(() => {
    store.region = INDIA_REGION
  })

  it("shows India's clock for an Indian store", () => {
    const { container } = render(<MessageBubble m={msg} mine={false} />)
    expect(container.querySelector('time')?.textContent).toMatch(/^1:30\s?am$/i)
  })

  it("shows Berlin's clock for a German store", () => {
    store.region = GERMANY
    const { container } = render(<MessageBubble m={msg} mine={false} />)
    const time = container.querySelector('time')
    expect(time).toHaveTextContent(/^21:00$/)
    expect(time).toHaveAttribute('title', '5 Jan 2026, 21:00')
  })

  it("puts the day separator on the store's day", () => {
    const { unmount } = render(<MessageList messages={[msg]} isMine={() => false} />)
    expect(screen.getByText(/^6 January/)).toBeInTheDocument()
    unmount()
    store.region = GERMANY
    render(<MessageList messages={[msg]} isMine={() => false} />)
    expect(screen.getByText(/^5 January/)).toBeInTheDocument()
  })
})
