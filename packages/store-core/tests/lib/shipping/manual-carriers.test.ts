import { describe, it, expect } from 'vitest'
import { MANUAL_CARRIERS, carrierById, carrierByName, carriersFor, isAutoTrackingLink, isTrackingUrl, trackingLink } from '@/lib/shipping/manual-carriers'

// Opened in a browser on 2026-12-26 with made-up numbers, never with a real parcel's.
describe('trackingLink', () => {
  const link = (id: string, n: string, country?: string) => trackingLink(carrierById(id), n, country)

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
    expect(link('india_post', 'EE123456789IN')).toBeNull()
    expect(link('blue_dart', '12345678901')).toBeNull()
    expect(link('hermes', 'H1003400000000001')).toBe('https://www.myhermes.de/empfangen/sendungsverfolgung/sendungsinformation/#H1003400000000001')
    expect(carrierByName(' hermes ')?.id).toBe('hermes')
    expect(link('evri', ' H01 234 ')).toBe('https://www.evri.com/track/parcel/H01234/details')
    expect(link('postnl', '3SABCD1234567')).toBe('https://jouw.postnl.nl/track-and-trace/')
    for (const c of MANUAL_CARRIERS) for (const u of [c.url, ...Object.values(c.byCountry ?? {})]) if (u) expect(isTrackingUrl(u), c.name).toBe(true)
  })

  it("lists the carriers of the store's country first, and leaves India's list and an unknown country as they are", () => {
    expect(carriersFor('DE').slice(0, 5).map(c => c.id)).toEqual(['dhl_paket', 'dpd', 'gls', 'hermes', 'deutsche_post'])
    expect(carriersFor('GB').slice(0, 3).map(c => c.id)).toEqual(['royal_mail', 'dpd', 'evri'])
    expect(carriersFor('DE')).toHaveLength(MANUAL_CARRIERS.length)
    expect(carriersFor('IN')).toEqual(MANUAL_CARRIERS)
    expect(carriersFor(null)).toEqual(MANUAL_CARRIERS)
  })

  it("opens DPD's page of the store's country, and the group's anywhere else", () => {
    expect(link('dpd', '01234567890123', 'DE')).toBe('https://my.dpd.de/redirect.aspx?action=1&pno=01234567890123')
    expect(link('dpd', '15501234567890', 'GB')).toBe('https://track.dpd.co.uk/search?reference=15501234567890')
    const group = 'https://www.dpdgroup.com/be/mydpd/my-parcels/search?lang=en&parcelNumber=05212345678901'
    expect(link('dpd', '05212345678901', 'ES')).toBe(group)
    expect(link('dpd', '05212345678901')).toBe(group)
    // A link saved in one country stays the automatic one.
    expect(isAutoTrackingLink(carrierById('dpd'), '01234567890123', 'https://my.dpd.de/redirect.aspx?action=1&pno=01234567890123')).toBe(true)
    // Other carriers have one page for all.
    expect(link('ups', '1Z999', 'DE')).toBe(link('ups', '1Z999'))
  })

  it("reads a saved link as automatic when it is the carrier's or holds the number, and a typed one as typed", () => {
    const express = carrierById('dhl_express')
    const old = 'https://www.dhl.com/global-en/home/tracking/tracking-express.html?submit=1&tracking-id=1234567890'
    expect(isAutoTrackingLink(express, '1234567890', old)).toBe(true)
    expect(isAutoTrackingLink(express, '1234567890', 'https://www.dhl.com/en/express/tracking.html?AWB=1234567890')).toBe(true)
    expect(isAutoTrackingLink(express, '1234567890', 'https://track.example.com/order/77')).toBe(false)
    // Cleared by hand: stays empty.
    expect(isAutoTrackingLink(express, '1234567890', '')).toBe(false)
    // No link of its own: a typed link with the number in it is still typed.
    expect(isAutoTrackingLink(carrierById('blue_dart'), '12345678901', 'https://tracker.example.com/12345678901')).toBe(false)
    expect(isAutoTrackingLink(carrierById('blue_dart'), '12345678901', null)).toBe(true)
  })

  it('finds a carrier saved under its old name', () => {
    expect(carrierByName('Deutsche Post DHL')?.id).toBe('dhl_paket')
    expect(carrierByName('  dhl   express ')?.id).toBe('dhl_express')
    expect(carrierByName('Some Courier')).toBeNull()
  })
})
