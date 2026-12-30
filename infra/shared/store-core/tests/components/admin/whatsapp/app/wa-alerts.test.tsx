import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, cleanup, fireEvent, act, waitFor } from '@testing-library/react'
import { Wa, chat, json } from './fixtures'

vi.mock('@/contexts/AdminScopesContext', () => ({ useCanWrite: () => true }))
const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn(), info: vi.fn(), warning: vi.fn(), result: vi.fn() }))
vi.mock('@/components/admin/kit/toast', () => ({ useActionToast: () => toast }))

import ChatList from '@/components/admin/whatsapp/app/ChatList'
import { WaEventsProvider } from '@/components/admin/whatsapp/app/events'
import MuteToggle from '@/components/admin/whatsapp/app/alerts/MuteToggle'
import { isMuted, setMuted } from '@/components/admin/whatsapp/app/alerts/sound'

class ES {
  static last: ES
  static CLOSED = 2
  readyState = 1
  onmessage: ((e: { data: string }) => void) | null = null
  onopen = null
  onerror = null
  constructor() {
    ES.last = this
  }
  close() {}
}
const emit = (sessionId: string, text = 'Hi') => act(() => ES.last.onmessage?.({ data: JSON.stringify({ kind: 'message', sessionId, message: { sender: 'customer', channel: 'whatsapp', text, at: '2026-01-05T10:00:00Z' } }) }))

const asha = chat({ id: 's-1' })
const ravi = chat({ id: 's-2', customer: { id: null, name: 'Ravi', email: null, phone: '+919800000002' } })
const COUNTS = { all: 2, unread: 3, mine: 0, unassigned: 2, archived: 0 }
const osc = { type: '', frequency: { value: 0 }, connect: vi.fn(), start: vi.fn(), stop: vi.fn() }
const gain = { gain: { setValueAtTime: vi.fn(), exponentialRampToValueAtTime: vi.fn() }, connect: vi.fn() }
const AC = vi.fn(function (this: any) {
  this.currentTime = 0
  this.state = 'running'
  this.destination = {}
  this.createOscillator = () => osc
  this.createGain = () => gain
})
const notes: Array<{ title: string; opts: any; n: any }> = []
let visibility = 'visible'

beforeEach(() => {
  window.localStorage.clear()
  document.title = 'WhatsApp'
  notes.length = 0
  visibility = 'visible'
  Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => visibility })
  vi.stubGlobal('EventSource', ES)
  vi.stubGlobal('AudioContext', AC)
  class N {
    static permission = 'granted'
    onclick: (() => void) | null = null
    close = vi.fn()
    constructor(title: string, opts: any) {
      notes.push({ title, opts, n: this })
    }
  }
  vi.stubGlobal('Notification', N)
  vi.stubGlobal('fetch', vi.fn((url: string) => (url.includes('/chats?') ? json({ chats: [asha, ravi], counts: COUNTS, labels: [], nextCursor: null }) : json({ chat: ravi }))))
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  vi.clearAllMocks()
})

const mount = (selectedId: string | null, onSelect = vi.fn()) =>
  render(
    <Wa>
      <WaEventsProvider>
        <ChatList selectedId={selectedId} onSelect={onSelect} />
      </WaEventsProvider>
    </Wa>
  )

describe('WhatsApp alerts', () => {
  it('stays silent for the open chat while the tab is visible', async () => {
    mount('s-1')
    await screen.findByText('Ravi')
    emit('s-1')
    expect(AC).not.toHaveBeenCalled()
    expect(notes).toHaveLength(0)
  })

  it('plays a blip for another chat, with no notification while visible', async () => {
    mount('s-1')
    await screen.findByText('Ravi')
    emit('s-2')
    expect(AC).toHaveBeenCalledTimes(1)
    expect(osc.start).toHaveBeenCalledTimes(2)
    expect(notes).toHaveLength(0)
  })

  it('does not play when muted', async () => {
    setMuted(true)
    mount('s-1')
    await screen.findByText('Ravi')
    emit('s-2')
    expect(osc.start).not.toHaveBeenCalled()
  })

  it('shows a desktop notification on a hidden tab and opens the chat on click', async () => {
    const onSelect = vi.fn()
    mount('s-1', onSelect)
    await screen.findByText('Ravi')
    visibility = 'hidden'
    const focus = vi.spyOn(window, 'focus').mockImplementation(() => {})
    emit('s-2', 'Is it in stock?')
    expect(notes).toHaveLength(1)
    expect(notes[0].title).toBe('Ravi')
    expect(notes[0].opts).toEqual({ body: 'Is it in stock?', tag: 'wa-s-2' })
    await act(async () => notes[0].n.onclick())
    expect(focus).toHaveBeenCalled()
    expect(onSelect).toHaveBeenCalledWith(expect.objectContaining({ id: 's-2' }))
  })

  it('does not notify without granted permission', async () => {
    ;(Notification as any).permission = 'denied'
    mount('s-1')
    await screen.findByText('Ravi')
    visibility = 'hidden'
    emit('s-2')
    expect(notes).toHaveLength(0)
  })

  it('puts the unread count in the tab title and restores it on unmount', async () => {
    const { unmount } = mount(null)
    await screen.findByText('Ravi')
    await waitFor(() => expect(document.title).toBe('(3) WhatsApp'))
    unmount()
    expect(document.title).toBe('WhatsApp')
  })

  it('toggles mute and persists it', () => {
    render(<MuteToggle />)
    fireEvent.click(screen.getByTitle('Mute alerts'))
    expect(isMuted()).toBe(true)
    expect(window.localStorage.getItem('wa-alerts-muted')).toBe('1')
    fireEvent.click(screen.getByTitle('Unmute alerts'))
    expect(isMuted()).toBe(false)
  })
})
