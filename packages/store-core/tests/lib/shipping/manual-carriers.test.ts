import { describe, it, expect } from 'vitest'
import { carrierById, carrierByName, trackingLink } from '@/lib/shipping/manual-carriers'

// None of these links has been opened with a real number: they follow delivery research (WooCommerce's provider data).
describe('trackingLink', () => {
  const link = (id: string, n: string) => trackingLink(carrierById(id), n)

  it('sends each DHL number to its own service by prefix', () => {
    expect(link('dhl_express', '1234567890')).toBe('https://www.dhl.com/en/express/tracking.html?AWB=1234567890')
    expect(link('dhl_express', '4201234567')).toBe('https://www.dhl.com/en/express/tracking.html?AWB=4201234567')
    expect(link('dhl_express', '3SABCD12345678')).toBe('https://www.dhl.de/en/privatkunden/dhl-sendungsverfolgung.html?piececode=3SABCD12345678')
    expect(link('dhl_paket', 'GM2951234567890123')).toBe('https://webtrack.dhlglobalmail.com/?trackingnumber=GM2951234567890123')
    expect(link('dhl_ecommerce', '420100019261290123456789012345')).toBe('https://webtrack.dhlglobalmail.com/?trackingnumber=420100019261290123456789012345')
    expect(link('dhl_paket', '00340434161094042557')).toBe('https://www.dhl.de/en/privatkunden/dhl-sendungsverfolgung.html?piececode=00340434161094042557')
  })

  it("leaves other carriers to their own link, and a page link as it is", () => {
    expect(link('deutsche_post', 'RX123456789DE')).toBe('https://www.deutschepost.de/sendung/simpleQuery.html?piececode=RX123456789DE')
    expect(link('india_post', 'EE123456789IN')).toBe('https://www.indiapost.gov.in/')
    expect(link('blue_dart', '12345678901')).toBeNull()
    expect(link('evri', ' H01 234 ')).toBe('https://www.evri.com/track/H01234')
  })

  it('finds a carrier saved under its old name', () => {
    expect(carrierByName('Deutsche Post DHL')?.id).toBe('dhl_paket')
    expect(carrierByName('  dhl   express ')?.id).toBe('dhl_express')
    expect(carrierByName('Some Courier')).toBeNull()
  })
})
