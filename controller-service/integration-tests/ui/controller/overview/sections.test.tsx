import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen } from '@testing-library/react'
import { activity, attention, infra, period, revenue, stores, top, usage } from './fixtures'

const d = vi.hoisted(() => ({
  getStores: vi.fn(),
  getRevenue: vi.fn(),
  getUsage: vi.fn(),
  getTopStores: vi.fn(),
  getAttention: vi.fn(),
  getInfra: vi.fn(),
  getActivity: vi.fn(),
}))
vi.mock('@controller/app/(controller)/controller/_components/overview/data', () => d)

import {
  ActivitySection,
  AiSection,
  AttentionSection,
  InfraSection,
  KpisSection,
  MessagingSection,
  RevenueStreamsSection,
  RevenueTrendSection,
  SectionError,
  StoresSection,
  TopStoresSection,
  WalletSection,
  settle,
} from '@controller/app/(controller)/controller/_components/overview/sections'

let err: ReturnType<typeof vi.spyOn>
beforeEach(() => {
  err = vi.spyOn(console, 'error').mockImplementation(() => {})
  d.getStores.mockResolvedValue(stores)
  d.getRevenue.mockResolvedValue(revenue)
  d.getUsage.mockResolvedValue(usage)
  d.getTopStores.mockResolvedValue(top)
  d.getAttention.mockResolvedValue(attention)
  d.getInfra.mockResolvedValue(infra)
  d.getActivity.mockResolvedValue(activity)
})

const boom = () => Promise.reject(new Error('db down'))
const COULD_NOT = 'Could not load this'

describe('settle', () => {
  it('returns the resolved value', async () => {
    expect(await settle(Promise.resolve(5), 'x')).toBe(5)
    expect(err).not.toHaveBeenCalled()
  })

  it('returns null and logs on rejection', async () => {
    expect(await settle(Promise.reject(new Error('nope')), 'revenue')).toBeNull()
    expect(err).toHaveBeenCalledWith('[controller overview] revenue failed:', expect.any(Error))
  })
})

describe('SectionError', () => {
  it('shows the card title with the error body', () => {
    render(<SectionError title="Stores" />)
    expect(screen.getByText('Stores')).toBeInTheDocument()
    expect(screen.getByText(COULD_NOT)).toBeInTheDocument()
    expect(screen.getByText('Refresh the page to try again.')).toBeInTheDocument()
  })
})

describe('KpisSection', () => {
  it('loads the period and renders the KPI row', async () => {
    render(await KpisSection({ period }))
    expect(d.getStores).toHaveBeenCalledWith('2026-11-01', '2026-11-07')
    expect(d.getRevenue).toHaveBeenCalledWith('2026-11-01', '2026-11-07')
    expect(d.getUsage).toHaveBeenCalledWith('2026-11-01', '2026-11-07')
    expect(screen.getByText('Rs 1,25,000')).toBeInTheDocument()
  })

  it('shows Unavailable for the failed loaders only', async () => {
    d.getRevenue.mockImplementation(boom)
    render(await KpisSection({ period }))
    expect(screen.getAllByText('Unavailable right now')).toHaveLength(4)
    expect(err).toHaveBeenCalledTimes(1)
  })

  it('survives every loader failing', async () => {
    d.getStores.mockImplementation(boom)
    d.getRevenue.mockImplementation(boom)
    d.getUsage.mockImplementation(boom)
    render(await KpisSection({ period }))
    expect(screen.getAllByText('Unavailable right now')).toHaveLength(8)
    expect(err).toHaveBeenCalledTimes(3)
  })
})

describe('period sections', () => {
  const cases: [string, () => Promise<any>, ReturnType<typeof vi.fn>, string, string][] = [
    ['RevenueTrendSection', () => RevenueTrendSection({ period, className: 'x' }), d.getRevenue, 'Rs 1,25,000', 'Platform revenue'],
    ['RevenueStreamsSection', () => RevenueStreamsSection({ period }), d.getRevenue, 'Revenue by stream', 'Revenue by stream'],
    ['WalletSection', () => WalletSection({ period }), d.getRevenue, '7 top-ups · Rs 1,50,000 held now', 'Wallet top-ups vs spend'],
    ['StoresSection', () => StoresSection({ period }), d.getStores, '120 in all', 'Stores'],
    ['MessagingSection', () => MessagingSection({ period }), d.getUsage, 'Stores 1,000 · API workspaces 200 · Flagship 50', 'Messages sent'],
    ['AiSection', () => AiSection({ period }), d.getUsage, 'Store AI calls', 'AI usage'],
    ['TopStoresSection', () => TopStoresSection({ period }), d.getTopStores, 'By revenue', 'Top stores'],
  ]
  for (const [name, run, loader, ok, title] of cases) {
    it(`${name} renders its card`, async () => {
      render(await run())
      expect(screen.getByText(ok)).toBeInTheDocument()
      expect(screen.queryByText(COULD_NOT)).toBeNull()
    })
    it(`${name} falls back to an error card with its title`, async () => {
      ;(loader as any).mockImplementation(boom)
      render(await run())
      expect(screen.getByText(title)).toBeInTheDocument()
      expect(screen.getByText(COULD_NOT)).toBeInTheDocument()
      expect(err).toHaveBeenCalled()
    })
  }
})

describe('period-free sections', () => {
  it('AttentionSection renders the card, or the error card', async () => {
    const { unmount } = render(await AttentionSection({ className: 'x' }))
    expect(screen.getByText('Needs attention (3)')).toBeInTheDocument()
    unmount()
    d.getAttention.mockImplementation(boom)
    render(await AttentionSection({}))
    expect(screen.getByText('Needs attention')).toBeInTheDocument()
    expect(screen.getByText(COULD_NOT)).toBeInTheDocument()
  })

  it('InfraSection renders the card, or the error card', async () => {
    const { unmount } = render(await InfraSection())
    expect(screen.getByText('ap-south-1')).toBeInTheDocument()
    unmount()
    d.getInfra.mockImplementation(boom)
    render(await InfraSection())
    expect(screen.getByText('Infrastructure')).toBeInTheDocument()
    expect(screen.getByText(COULD_NOT)).toBeInTheDocument()
  })

  it('ActivitySection renders the card, or the error card', async () => {
    const { unmount } = render(await ActivitySection({ period }))
    expect(screen.getByRole('link', { name: /Acme signed up/ })).toBeInTheDocument()
    unmount()
    d.getActivity.mockImplementation(boom)
    render(await ActivitySection({ period }))
    expect(screen.getByText('Recent activity')).toBeInTheDocument()
    expect(screen.getByText(COULD_NOT)).toBeInTheDocument()
  })

  it('treats an empty attention list as a loaded card, not an error', async () => {
    d.getAttention.mockResolvedValue([])
    render(await AttentionSection({}))
    expect(screen.getByText('All clear. Nothing on the platform needs you right now.')).toBeInTheDocument()
  })
})
