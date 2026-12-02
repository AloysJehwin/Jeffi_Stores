import { describe, it, expect, vi, afterEach } from 'vitest'
import { render, screen, cleanup, fireEvent, waitFor } from '@testing-library/react'
import { renderHook } from '@testing-library/react'
import WaBubble, { isMine, senderLabel, type BubbleProps } from '@/components/admin/whatsapp/app/thread/WaBubble'
import OpsApiScope from '@/components/admin/whatsapp/app/thread/OpsApiScope'
import { WaAppProvider, useWaApp, type WaAppValue } from '@/components/admin/whatsapp/app/context'
import { useOpsApi } from '@/components/admin/support/ops-api'
import type { SupportMessage } from '@/lib/support/types'

const base = { original: null, lang: null, payloads: [], attachments: [], clientId: null, channel: 'whatsapp', sessionId: 's1', at: new Date().toISOString(), status: 'read' } as const
const msg = (over: Partial<SupportMessage>): SupportMessage => ({ ...base, id: 'm1', sender: 'customer', senderName: null, text: 'Hello', ...over }) as SupportMessage

const props = (m: SupportMessage, over: Partial<BubbleProps> = {}): BubbleProps => ({
  m, canWrite: true, selectMode: false, selected: false, highlighted: false,
  onToggleSelect: vi.fn(), onReply: vi.fn(), onReact: vi.fn(), onQuote: vi.fn(), onSelect: vi.fn(), onRetry: vi.fn(), onJump: vi.fn(), onView: vi.fn(),
  ...over,
})

afterEach(cleanup)

describe('WaBubble', () => {
  it('labels who sent it', () => {
    expect(isMine(msg({}))).toBe(false)
    expect(senderLabel(msg({}))).toBeNull()
    expect(senderLabel(msg({ sender: 'admin', origin: 'phone' }))).toBe('WhatsApp app')
    expect(senderLabel(msg({ sender: 'ai', origin: 'auto' }))).toBe('AI · auto')
  })

  it('shows the text, the quote and the reactions; the quote jumps to the original', () => {
    const p = props(msg({ text: 'Sure', sender: 'admin', senderName: 'Ravi', replyTo: { id: 'm0', sender: 'customer', senderName: 'Asha', text: 'Need nails', kind: null }, reactions: { customer: '👍' } }))
    render(<WaBubble {...p} />)
    expect(screen.getByText('Sure')).toBeTruthy()
    expect(screen.getByText('Need nails')).toBeTruthy()
    expect(screen.getByText('👍')).toBeTruthy()
    fireEvent.click(screen.getByText('Need nails'))
    expect(p.onJump).toHaveBeenCalledWith('m0')
  })

  it('toggles selection in select mode', () => {
    const p = props(msg({}), { selectMode: true })
    render(<WaBubble {...p} />)
    fireEvent.click(screen.getByText('Hello'))
    expect(p.onToggleSelect).toHaveBeenCalledWith('m1')
  })
})

describe('WaBubble translate', () => {
  const foreign = msg({ text: 'Vanakkam', lang: 'ta' })

  it('shows the text as written, then the translation, then the original again', async () => {
    const onTranslate = vi.fn().mockResolvedValue('Hello')
    render(<WaBubble {...props(foreign, { targetLang: 'en', onTranslate })} />)
    expect(screen.getByText('Vanakkam')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: /^Translate$/ }))
    await waitFor(() => expect(screen.getByText('Hello')).toBeTruthy())
    expect(onTranslate).toHaveBeenCalledWith(foreign, 'en')
    expect(screen.getByText(/Translated from Tamil/)).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Show original' }))
    expect(screen.getByText('Vanakkam')).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Show translation' })).toBeTruthy()
  })

  it('shows an inline error and keeps the bubble when it fails', async () => {
    render(<WaBubble {...props(foreign, { targetLang: 'en', onTranslate: vi.fn().mockResolvedValue(null) })} />)
    fireEvent.click(screen.getByRole('button', { name: /^Translate$/ }))
    await waitFor(() => expect(screen.getByRole('alert').textContent).toMatch(/translate/))
    expect(screen.getByText('Vanakkam')).toBeTruthy()
    expect(screen.getByRole('button', { name: /^Translate$/ })).toBeTruthy()
  })

  it('resets when the target language changes, and is hidden for the same language or no text', async () => {
    const onTranslate = vi.fn().mockResolvedValue('Hello')
    const { rerender } = render(<WaBubble {...props(foreign, { targetLang: 'en', onTranslate })} />)
    fireEvent.click(screen.getByRole('button', { name: /^Translate$/ }))
    await waitFor(() => screen.getByText('Hello'))
    rerender(<WaBubble {...props(foreign, { targetLang: 'hi', onTranslate })} />)
    expect(screen.getByText('Vanakkam')).toBeTruthy()
    expect(screen.getByRole('button', { name: /^Translate$/ })).toBeTruthy()
    rerender(<WaBubble {...props(foreign, { targetLang: 'ta', onTranslate })} />)
    expect(screen.queryByRole('button', { name: /^Translate$/ })).toBeNull()
    rerender(<WaBubble {...props(msg({ text: '', lang: 'ta' }), { targetLang: 'en', onTranslate })} />)
    expect(screen.queryByRole('button', { name: /^Translate$/ })).toBeNull()
  })
})

describe('OpsApiScope and the app context', () => {
  it('points the ops API at the WhatsApp routes', () => {
    const { result } = renderHook(() => useOpsApi(), { wrapper: ({ children }) => <OpsApiScope>{children}</OpsApiScope> })
    expect(result.current.cfg.base).toBe('/api/admin/whatsapp')
  })

  it('useWaApp needs its provider', () => {
    expect(() => renderHook(() => useWaApp())).toThrow(/WaAppProvider/)
    const value = { me: { adminId: 'a1', canWrite: true, isOwner: false } } as unknown as WaAppValue
    const { result } = renderHook(() => useWaApp(), { wrapper: ({ children }) => <WaAppProvider value={value}>{children}</WaAppProvider> })
    expect(result.current.me.adminId).toBe('a1')
  })
})
