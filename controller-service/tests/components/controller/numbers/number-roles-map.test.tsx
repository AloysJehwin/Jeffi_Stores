import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, render, screen } from '@testing-library/react'

vi.mock('next/navigation', () => ({
  useSearchParams: () => new URLSearchParams(),
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }),
  usePathname: () => '/providers/numbers',
}))

import NumberRolesMap from '@controller/components/controller/numbers/NumberRolesMap'
import ProviderTabs from '@controller/components/controller/numbers/ProviderTabs'
import { numberRolesMap } from '@/lib/messaging/number-roles'

afterEach(cleanup)

const map = (rows: Parameters<typeof numberRolesMap>[0]['rows']) =>
  numberRolesMap({
    rows,
    platform: { whatsapp: { from: '+15550000001', provider: 'twilio' }, sms: { from: '+15550000001', provider: 'twilio' } },
    caller: { number: '+911400000000', provider: 'exotel' },
    shown: [{ place: 'site_phone', number: '+15550000001' }],
  })

describe('NumberRolesMap', () => {
  it('shows each number with its uses, flags the API service on the ecom number and lists Team WhatsApp as unbound', () => {
    render(<NumberRolesMap map={map([{ audience: 'ecom', channel: 'whatsapp', sender: '+15550000003', status: 'active', provider: 'twilio' }])} />)
    expect(screen.getByText('+1 (555) 000-0003')).toBeTruthy()
    expect(screen.getAllByText('WhatsApp API service').length).toBeGreaterThan(0)
    expect(screen.getAllByText(/WhatsApp API service shares this number with/).length).toBeGreaterThan(0)
    expect(screen.getByText('Team WhatsApp')).toBeTruthy()
    expect(screen.getAllByText('Bind a number').length).toBeGreaterThan(0)
    expect(screen.getAllByText(/Shown to people as/).length).toBeGreaterThan(0)
  })

  it('says nothing crosses once the API service has its own number', () => {
    render(<NumberRolesMap map={map([
      { audience: 'ecom', channel: 'whatsapp', sender: '+15550000003', status: 'active', provider: 'twilio' },
      { audience: 'api', channel: 'whatsapp', sender: '+15550000004', status: 'active', provider: 'twilio' },
      { audience: 'api', channel: 'sms', sender: '+15550000004', status: 'active', provider: 'twilio' },
      { audience: 'team', channel: 'whatsapp', sender: '+15550000005', status: 'pending', provider: 'twilio' },
    ])} />)
    expect(screen.getByText('No number crosses into another role.')).toBeTruthy()
    expect(screen.getByText('Waiting for WhatsApp')).toBeTruthy()
  })
})

describe('ProviderTabs', () => {
  it('links Providers to its Numbers tab', () => {
    render(<ProviderTabs value="numbers" />)
    expect(screen.getByRole('tab', { name: 'Numbers' }).getAttribute('href')).toBe('/providers/numbers')
  })
})
