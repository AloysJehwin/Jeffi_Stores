import { describe, it, expect, vi, afterEach } from 'vitest'
import { render, screen, cleanup, fireEvent } from '@testing-library/react'

const { replace } = vi.hoisted(() => ({ replace: vi.fn() }))
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), replace }),
  useSearchParams: () => new URLSearchParams(window.location.search),
  usePathname: () => '/admin/delhivery',
}))
vi.mock('@admin/app/(admin)/admin/delhivery/_components/DelhiveryOverview', () => ({ default: () => <div>overview-body</div> }))
vi.mock('@admin/app/(admin)/admin/delhivery/DelhiveryPageClient', () => ({
  default: (p: any) => <div>pickups:{p.carrier}:{p.carrierLabel}</div>,
}))

import DelhiveryTabs from '@admin/app/(admin)/admin/delhivery/_components/DelhiveryTabs'

afterEach(() => {
  cleanup()
  replace.mockReset()
  window.history.replaceState(null, '', '/')
})

const carriers = [
  { id: 'delhivery', label: 'Delhivery', mode: 'platform' },
  { id: 'shiprocket', label: 'Shiprocket', mode: 'own' },
] as any

describe('DelhiveryTabs', () => {
  it('shows Overview plus one tab per carrier, labelled by carrier name', () => {
    render(<DelhiveryTabs carriers={carriers} defaultWarehouse={null as any} />)
    expect(screen.getByRole('tab', { name: 'Delhivery' })).toBeTruthy()
    expect(screen.getByRole('tab', { name: 'Shiprocket' })).toBeTruthy()
    expect(screen.queryByRole('tab', { name: 'Providers' })).toBeNull()
    expect(screen.getByText('overview-body')).toBeTruthy()
  })

  it('switches tabs through the URL', () => {
    render(<DelhiveryTabs carriers={carriers} defaultWarehouse={null as any} />)
    fireEvent.click(screen.getByRole('tab', { name: 'Shiprocket' }))
    expect(replace).toHaveBeenCalledWith('/admin/delhivery?tab=shiprocket', { scroll: false })
  })

  it('shows the pickups view scoped to the carrier named in ?tab=', () => {
    window.history.replaceState(null, '', '/admin/delhivery?tab=shiprocket')
    render(<DelhiveryTabs carriers={carriers} defaultWarehouse={null as any} />)
    expect(screen.getByText('pickups:shiprocket:Shiprocket')).toBeTruthy()
  })

  it('maps the old ?tab=pickups link to the first carrier', () => {
    window.history.replaceState(null, '', '/admin/delhivery?tab=pickups')
    render(<DelhiveryTabs carriers={carriers} defaultWarehouse={null as any} />)
    expect(screen.getByText('pickups:delhivery:Delhivery')).toBeTruthy()
  })
})
