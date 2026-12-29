import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, cleanup, fireEvent } from '@testing-library/react'

vi.mock('@/components/admin/kit/toast', () => ({ useActionToast: () => ({ success: vi.fn(), error: vi.fn(), info: vi.fn(), warning: vi.fn(), result: vi.fn() }) }))

import MessageMedia, { ContactCards, LocationCard, VoiceNote, peaksOf } from '@/components/admin/whatsapp/app/thread/MessageMedia'
import { resetTemplateCache } from '@/components/admin/support/templates'
import { countdown } from '@/components/admin/whatsapp/app/thread/TimerMenu'
import type { SupportAttachment } from '@/lib/support/types'

const att = (over: Partial<SupportAttachment>): SupportAttachment => ({ id: 'a1', kind: 'other', mime: 'application/octet-stream', name: 'f', size: 2048, width: null, height: null, duration: null, url: '/api/files/a1', thumbUrl: null, ...over })

beforeEach(() => {
  resetTemplateCache()
  vi.stubGlobal('fetch', vi.fn(() => Promise.resolve(new Response(JSON.stringify({ provider: 'meta', templates: [] }), { status: 200 }))))
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

describe('media renderers', () => {
  it('voice note: duration, speed cycle, plain bar fallback and the transcript toggle', () => {
    render(<VoiceNote a={att({ id: 'v1', kind: 'audio', mime: 'audio/ogg', name: 'voice.ogg', duration: 7, transcript: 'Two kilo nails please' })} />)
    expect(screen.getByText('0:07')).toBeTruthy()
    expect(screen.getByTestId('plain-bar')).toBeTruthy()
    expect(screen.queryByText('Two kilo nails please')).toBeNull()
    fireEvent.click(screen.getByText('Transcript'))
    expect(screen.getByText('Two kilo nails please')).toBeTruthy()
    const speed = screen.getByLabelText('Playback speed 1x')
    fireEvent.click(speed)
    expect(screen.getByLabelText('Playback speed 1.5x')).toBeTruthy()
    fireEvent.click(screen.getByLabelText('Playback speed 1.5x'))
    fireEvent.click(screen.getByLabelText('Playback speed 2x'))
    expect(screen.getByLabelText('Playback speed 1x')).toBeTruthy()
  })

  it('peaksOf normalises to 0.12..1', () => {
    const p = peaksOf(Float32Array.from({ length: 360 }, (_, i) => (i < 180 ? 0.1 : 0.8)), 36)
    expect(p).toHaveLength(36)
    expect(Math.max(...p)).toBe(1)
    expect(Math.min(...p)).toBeCloseTo(0.125, 2)
    expect(peaksOf([])).toEqual([])
  })

  it('location card shows the place and an Open in Maps link without map tiles', () => {
    render(<LocationCard p={{ type: 'location', lat: 13.0827, lng: 80.2707, name: 'Chennai Store', address: 'Anna Salai' }} />)
    expect(screen.getByText('Chennai Store')).toBeTruthy()
    expect(screen.getByText('13.08270, 80.27070')).toBeTruthy()
    expect(screen.getByText('Open in Maps').closest('a')?.getAttribute('href')).toBe('https://www.google.com/maps/search/?api=1&query=13.0827,80.2707')
    expect(document.querySelector('iframe')).toBeNull()
  })

  it('contact card opens the template chooser inline for a new chat', async () => {
    render(<ContactCards p={{ type: 'contacts', contacts: [{ name: 'Ravi Kumar', phones: ['+919811111111'] }] }} />)
    expect(screen.getByText('Ravi Kumar')).toBeTruthy()
    fireEvent.click(screen.getByText('Message on WhatsApp'))
    expect(await screen.findByLabelText('Search templates')).toBeTruthy()
    expect(screen.getByText(/Start a chat with Ravi Kumar/)).toBeTruthy()
  })

  it('PDF preview toggles an inline iframe of the attachment URL', () => {
    render(<MessageMedia mine={false} items={[att({ id: 'd1', kind: 'pdf', mime: 'application/pdf', name: 'quote.pdf', size: 20480, url: '/api/files/d1' })]} />)
    expect(screen.getByText('quote.pdf')).toBeTruthy()
    expect(document.querySelector('iframe')).toBeNull()
    fireEvent.click(screen.getByText('Preview'))
    expect(document.querySelector('iframe')?.getAttribute('src')).toBe('/api/files/d1')
    fireEvent.click(screen.getByText('Hide'))
    expect(document.querySelector('iframe')).toBeNull()
  })

  it('images: grid with +N for more than four, enlarged view inside the pane with next', () => {
    const imgs = Array.from({ length: 5 }, (_, i) => att({ id: `i${i}`, kind: 'image', mime: 'image/jpeg', name: `p${i}.jpg`, url: `/api/files/i${i}` }))
    render(<MessageMedia mine items={imgs} />)
    expect(screen.getByText('+1')).toBeTruthy()
    fireEvent.click(screen.getByLabelText('Open p0.jpg'))
    expect(screen.getByRole('dialog', { name: 'p0.jpg' })).toBeTruthy()
    fireEvent.click(screen.getByLabelText('Next image'))
    expect(screen.getByRole('dialog', { name: 'p1.jpg' })).toBeTruthy()
    fireEvent.click(screen.getByLabelText('Close preview'))
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('stickers render without a tile and videos get a player', () => {
    const { container } = render(<MessageMedia mine={false} items={[att({ id: 's', kind: 'image', mime: 'image/webp', name: 'sticker.webp' }), att({ id: 'v', kind: 'video', mime: 'video/mp4', name: 'clip.mp4' })]} />)
    expect(container.querySelector('video')).toBeTruthy()
    expect(screen.getByAltText('sticker.webp')).toBeTruthy()
  })

  it('countdown formats the time left', () => {
    const now = Date.now()
    expect(countdown(new Date(now + 125_000).toISOString(), now)).toBe('2:05')
    expect(countdown(new Date(now + 3_725_000).toISOString(), now)).toBe('1:02:05')
    expect(countdown(new Date(now - 1000).toISOString(), now)).toBeNull()
  })
})
