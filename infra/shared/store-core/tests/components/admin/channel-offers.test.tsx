import '../../helpers/demo-channel'
import { describe, it, expect, vi } from 'vitest'
import { render, screen, within } from '@testing-library/react'

const nav = vi.hoisted(() => ({ channel: 'demo' }))
vi.mock('next/navigation', async importOriginal => ({ ...(await importOriginal<object>()), useParams: () => ({ channel: nav.channel }) }))

import ChannelOffers, { ChannelMark, type ChannelOfferRow } from '@/components/admin/marketplace/ChannelOffers'
import ChannelLoadingPage from '@/components/admin/marketplace/ChannelLoadingPage'
import { navIconFor } from '@/components/admin/AdminSidebarNav'

const row = (over: Partial<ChannelOfferRow>): ChannelOfferRow => ({
  id: 'demo',
  name: 'Demo Market',
  mark: { letters: 'D', color: '#4B5563' },
  line: 'Orders and stock',
  needs: 'A seller account',
  connected: false,
  href: '/admin/channels/demo',
  ...over,
})
const card = (id: string) => document.querySelector(`[data-channel="${id}"]`) as HTMLElement

describe('Add a sales channel', () => {
  it('shows each channel under the title of its list, with its mark, what it does and what the seller needs', () => {
    render(<ChannelOffers title="Marketplaces" rows={[row({})]} />)
    expect(screen.getByRole('heading', { level: 2, name: 'Marketplaces' })).toBeTruthy()
    const demo = within(card('demo'))
    expect(demo.getByRole('heading', { level: 3, name: 'Demo Market' })).toBeTruthy()
    expect(demo.getByText('D').getAttribute('style')).toContain('background-color')
    expect(demo.getByText('Orders and stock')).toBeTruthy()
    expect(demo.getByText('What you need')).toBeTruthy()
    expect(demo.getByText('A seller account')).toBeTruthy()
  })

  it('offers to connect a channel not connected, and opens a connected one', () => {
    render(<ChannelOffers title="Marketplaces" rows={[row({}), row({ id: 'flipkart', name: 'Flipkart', connected: true, href: '/admin/flipkart' })]} />)
    expect(within(card('demo')).getByText('Not connected')).toBeTruthy()
    expect(within(card('demo')).getByRole('link', { name: 'Connect' }).getAttribute('href')).toBe('/admin/channels/demo')
    expect(within(card('flipkart')).getByText('Connected')).toBeTruthy()
    expect(within(card('flipkart')).getByRole('link', { name: 'Open' }).getAttribute('href')).toBe('/admin/flipkart')
  })

  it('gives no link to a reader without the channel scope, and no state to a source without a connection', () => {
    render(<ChannelOffers title="Sites enquiries come from" rows={[row({ href: null, connected: null, needs: '' })]} />)
    expect(within(card('demo')).queryByRole('link')).toBeNull()
    expect(within(card('demo')).queryByText(/connected/i)).toBeNull()
    expect(within(card('demo')).queryByText('What you need')).toBeNull()
  })

  it('has an icon of its own in the menu', () => {
    expect(navIconFor('Add a sales channel')).toBeTruthy()
  })

  it('draws a neutral tile for a source without a colour', () => {
    render(<ChannelMark letters="IM" color={null} />)
    const tile = screen.getByText('IM')
    expect(tile.getAttribute('style')).toBeNull()
    expect(tile.className).toContain('bg-surface-secondary')
  })
})

describe('the loading page of a channel', () => {
  it('shows the console of the channel in the address', () => {
    nav.channel = 'demo'
    render(<ChannelLoadingPage />)
    expect(screen.getByText('Demo Market')).toBeTruthy()
  })

  it('falls back to a plain list for a name it does not know', () => {
    nav.channel = 'nope'
    const { container } = render(<ChannelLoadingPage />)
    expect(screen.queryByText('Demo Market')).toBeNull()
    expect(container.firstChild).toBeTruthy()
  })
})
