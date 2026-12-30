import { describe, it, expect, vi, afterEach } from 'vitest'
import { render, screen, fireEvent, cleanup, renderHook, act } from '@testing-library/react'

vi.mock('@/components/admin/support/SupportOpsPanel', () => ({ default: ({ sessionId }: any) => <i>ops-panel {sessionId}</i> }))

import SupportInfoPane from '@/components/admin/support/SupportInfoPane'
import { useSupportBus } from '@/components/admin/support/support-bus'

const session: any = { id: 's1', customer: { id: 'c1', name: 'Priya', phone: '+9198', email: null }, channel: 'web', status: 'open', handler: 'ai', unread: 0 }

afterEach(cleanup)

describe('SupportInfoPane', () => {
  it('shows the customer, links to the account, hosts the operations panel and closes', () => {
    const bus = renderHook(() => useSupportBus()).result.current
    const onClose = vi.fn()
    render(<SupportInfoPane session={session} bus={bus} onClose={onClose} />)
    expect(screen.getByText('Priya')).toBeTruthy()
    expect(screen.getByText('+9198')).toBeTruthy()
    expect(screen.getByRole('link', { name: /Customer account/ }).getAttribute('href')).toContain('/admin/customers/c1/view')
    expect(screen.getByText('ops-panel s1')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Close customer panel' }))
    expect(onClose).toHaveBeenCalled()
  })

  it("holds the chat's facts the phone's top leaves out: channel, ticket, reply window, own number, language", () => {
    const bus = renderHook(() => useSupportBus()).result.current
    const waWindowExpiresAt = new Date(Date.now() + 5 * 3_600_000).toISOString()
    render(<SupportInfoPane session={{ ...session, channel: 'whatsapp', ticket: 'T-7', waProvider: 'meta', customerLang: 'hi', waWindowExpiresAt }} bus={bus} onClose={vi.fn()} />)
    const facts = document.querySelector('[data-chat-facts]') as HTMLElement
    expect(facts.textContent).toContain('WhatsApp')
    expect(facts.textContent).toContain('T-7')
    expect(facts.textContent).toMatch(/Reply window open until/)
    expect(facts.textContent).toContain('Your number')
    expect(facts.textContent).toContain('Customer writes in Hindi')
  })

  it('has no account link for an unmatched customer', () => {
    const bus = renderHook(() => useSupportBus()).result.current
    render(<SupportInfoPane session={{ ...session, customer: { ...session.customer, id: null } }} bus={bus} onClose={vi.fn()} />)
    expect(screen.queryByRole('link', { name: /Customer account/ })).toBeNull()
  })
})

describe('useSupportBus', () => {
  it('delivers emitted events to subscribers until they unsubscribe', () => {
    const { result } = renderHook(() => useSupportBus())
    const fn = vi.fn()
    let off = () => {}
    act(() => { off = result.current.subscribe(fn) })
    result.current.emit({ kind: 'hello' } as any)
    expect(fn).toHaveBeenCalledTimes(1)
    off()
    result.current.emit({ kind: 'hello' } as any)
    expect(fn).toHaveBeenCalledTimes(1)
  })
})
