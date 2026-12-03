import { describe, it, expect, afterEach } from 'vitest'
import { render, screen, cleanup } from '@testing-library/react'
import { WaActiveDot, WaActivity, WaWindowChip } from '@/components/admin/support/WaStatus'
import { waStatus } from '@/components/admin/support/window'
import { withLiveWindow, WA_WINDOW_MS } from '@/lib/support/types'

const NOW = Date.parse('2026-12-01T06:00:00Z') // 11:30 am IST
const expiryFor = (wroteAgoMs: number, now = Date.now()) => new Date(now - wroteAgoMs + WA_WINDOW_MS).toISOString()
const MIN = 60_000
const H = 60 * MIN

afterEach(cleanup)

describe('waStatus', () => {
  it('is "Active now" right after they write, and never says online', () => {
    const w = waStatus(expiryFor(2 * MIN, NOW), NOW)
    expect(w).toMatchObject({ active: true, activity: 'Active now', open: true, window: 'Reply window open until 11:28 am tomorrow' })
    expect(JSON.stringify(w)).not.toMatch(/online/i)
  })
  it('dates the last message, and drops "tomorrow" when the window ends today', () => {
    expect(waStatus(expiryFor(12 * MIN, NOW), NOW).activity).toBe('Last message 12m ago')
    expect(waStatus(expiryFor(22 * H, NOW), NOW)).toMatchObject({ short: 'Reply until 1:30 pm' })
  })
  it('is template only once expired or when they never wrote', () => {
    expect(waStatus(expiryFor(30 * H, NOW), NOW)).toMatchObject({ open: false, window: 'Template only', activity: 'Last message 1d ago' })
    expect(waStatus(null, NOW)).toMatchObject({ open: false, active: false, activity: null, window: 'Template only' })
  })
})

describe('withLiveWindow', () => {
  const at = new Date(NOW).toISOString()
  const chat = { waWindowExpiresAt: null as string | null }
  it('opens 24h from a customer WhatsApp message and ignores other messages', () => {
    expect(withLiveWindow(chat, { sender: 'customer', channel: 'whatsapp', at }).waWindowExpiresAt).toBe(new Date(NOW + WA_WINDOW_MS).toISOString())
    expect(withLiveWindow(chat, { sender: 'admin', channel: 'whatsapp', at })).toBe(chat)
    expect(withLiveWindow(chat, { sender: 'customer', channel: 'web', at })).toBe(chat)
  })
  it('never shortens the window', () => {
    const later = { waWindowExpiresAt: new Date(NOW + 2 * WA_WINDOW_MS).toISOString() }
    expect(withLiveWindow(later, { sender: 'customer', channel: 'whatsapp', at })).toBe(later)
  })
})

describe('WaStatus', () => {
  it('shows the dot and "Active now" only while they have just written', () => {
    render(<><WaActiveDot expiresAt={expiryFor(MIN)} /><WaActivity expiresAt={expiryFor(MIN)} /></>)
    expect(screen.getByLabelText('Active now')).toBeInTheDocument()
    expect(screen.getByText('Active now')).toBeInTheDocument()
    cleanup()
    render(<><WaActiveDot expiresAt={expiryFor(H)} /><WaActivity expiresAt={expiryFor(H)} /></>)
    expect(screen.queryByLabelText('Active now')).toBeNull()
    expect(screen.getByText('Last message 1h ago')).toBeInTheDocument()
  })
  it('shows whether a free-form reply is allowed', () => {
    render(<WaWindowChip expiresAt={expiryFor(H)} />)
    expect(screen.getByText(/Reply window open until/)).toBeInTheDocument()
    cleanup()
    render(<WaWindowChip short expiresAt={null} />)
    expect(screen.getByText('Template only')).toBeInTheDocument()
  })
})
