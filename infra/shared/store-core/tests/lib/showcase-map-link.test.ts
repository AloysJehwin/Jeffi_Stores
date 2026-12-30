import { describe, it, expect, vi } from 'vitest'
import { mapLink, readMapPin, resolveMapPin, withMapPin } from '@/lib/showcase/map-link'
import { cleanBusiness } from '@/lib/showcase/clean'
import { businessView, mapView } from '@/lib/showcase/views'

// A map link read as its place: only Google's map hosts, a short link followed a few hops on Google's hosts only,
// nothing guessed; the page's map frames that place, and on a site in Europe waits for a tap.

const PLACE = 'https://www.google.com/maps/place/Latte+Cafe/@13.0827,80.2707,17z/data=!3m1!4b1!4m6!3m5!8m2!3d13.0831!4d80.2712'
const SHORT = 'https://maps.app.goo.gl/AbCd1234'
const redirect = (to: string, status = 302) => new Response(null, { status, headers: { location: to } })
const page = (html: string) => new Response(html, { status: 200, headers: { 'content-type': 'text/html; charset=UTF-8' } })
const OG = '<meta content="https://maps.google.com/maps/api/staticmap?center=13.0831%2C80.2712&amp;zoom=15&amp;size=900x900" property="og:image">'

describe('mapLink', () => {
  it("takes Google's map links over https only", () => {
    for (const ok of [PLACE, SHORT, 'https://maps.google.com/?cid=123', 'https://www.google.co.in/maps/search/latte', 'https://goo.gl/maps/xyz', 'https://maps.google.de/maps?q=Berlin'])
      expect(mapLink(ok), ok).not.toBeNull()
    for (const bad of ['http://www.google.com/maps/place/x', 'https://www.google.com/search?q=latte', 'https://google.com.evil.example/maps', 'https://evil.example/maps', 'https://goo.gl/other', 'https://www.google.com:8443/maps', 'https://me@www.google.com/maps', 'javascript:alert(1)', 42])
      expect(mapLink(bad), String(bad)).toBeNull()
  })
})

describe('readMapPin', () => {
  it("reads the place's own pin, coordinates and a named place, and nothing from a bare map view", () => {
    expect(readMapPin(PLACE)).toEqual({ from: PLACE, lat: 13.0831, lng: 80.2712 })
    expect(readMapPin('https://www.google.com/maps?q=13.05,80.25')).toMatchObject({ lat: 13.05, lng: 80.25 })
    expect(readMapPin('https://www.google.com/maps/search/?api=1&query=Latte+Cafe+Chennai')).toMatchObject({ q: 'Latte Cafe Chennai' })
    expect(readMapPin('https://www.google.com/maps/@13.05,80.25,15z')).toBeNull()
    // A listing's or short link holds no place by itself: it is followed instead.
    expect(readMapPin('https://maps.google.com/?cid=123')).toBeNull()
    expect(readMapPin(SHORT)).toBeNull()
  })
})

describe('resolveMapPin', () => {
  it('follows a short link to the place it names, without a second request', async () => {
    const get = vi.fn(async () => redirect(PLACE))
    expect(await resolveMapPin(SHORT, { fetch: get as unknown as typeof fetch })).toEqual({ from: SHORT, lat: 13.0831, lng: 80.2712 })
    expect(get).toHaveBeenCalledTimes(1)
    expect((get.mock.calls[0] as unknown[])[1]).toMatchObject({ redirect: 'manual' })
  })

  it("never follows a link off Google's map hosts, nor further than a few hops", async () => {
    const off = vi.fn(async () => redirect('https://evil.example/maps/place/x/@1,2'))
    expect(await resolveMapPin(SHORT, { fetch: off as unknown as typeof fetch })).toBeNull()
    expect(off).toHaveBeenCalledTimes(1)
    const loop = vi.fn(async () => redirect(SHORT))
    expect(await resolveMapPin(SHORT, { fetch: loop as unknown as typeof fetch })).toBeNull()
    expect(loop.mock.calls.length).toBeLessThanOrEqual(4)
  })

  it("takes the place on from Google's cookie notice without asking it", async () => {
    const get = vi.fn(async () => redirect(`https://consent.google.com/ml?continue=${encodeURIComponent(PLACE)}&gl=DE`))
    expect(await resolveMapPin(SHORT, { fetch: get as unknown as typeof fetch })).toMatchObject({ lat: 13.0831, lng: 80.2712 })
    expect(get).toHaveBeenCalledTimes(1)
  })

  it("reads a listing's place from its page, and keeps the named place when the page shows none", async () => {
    const listing = 'https://maps.google.com/?cid=123'
    const get = vi.fn().mockResolvedValueOnce(redirect('https://www.google.com/maps?cid=123')).mockResolvedValueOnce(page(`<html><head>${OG}</head>`))
    expect(await resolveMapPin(listing, { fetch: get as unknown as typeof fetch })).toEqual({ from: listing, lat: 13.0831, lng: 80.2712 })
    const shared = 'https://maps.google.com/?q=Latte+Cafe,+Chennai&ftid=0x1:0x2'
    const bare = vi.fn(async () => page('<html></html>'))
    expect(await resolveMapPin(shared, { fetch: bare as unknown as typeof fetch })).toEqual({ from: shared, q: 'Latte Cafe, Chennai' })
  })

  it('gives up quietly when Google does not answer in time', async () => {
    const slow = vi.fn(async () => Promise.reject(new DOMException('timed out', 'TimeoutError')))
    expect(await resolveMapPin(SHORT, { fetch: slow as unknown as typeof fetch })).toBeNull()
  })
})

describe('the pin beside its link', () => {
  it('stays only with the link it was read from', async () => {
    const pin = { from: SHORT, lat: 13.0831, lng: 80.2712 }
    expect(cleanBusiness({ name: 'Latte', mapUrl: SHORT, mapPin: pin }).mapPin).toEqual(pin)
    expect(cleanBusiness({ name: 'Latte', mapUrl: PLACE, mapPin: pin }).mapPin).toBeUndefined()
    expect(cleanBusiness({ name: 'Latte', mapUrl: SHORT, mapPin: { from: SHORT, lat: 95, lng: 80 } }).mapPin).toBeUndefined()
    const get = vi.fn()
    expect((await withMapPin(cleanBusiness({ name: 'Latte', mapUrl: SHORT }), { name: 'Latte', mapUrl: SHORT, mapPin: pin }, { fetch: get })).mapPin).toEqual(pin)
    expect(get).not.toHaveBeenCalled()
  })

  it("frames the place in Google's map with directions, and in Europe only after a tap", () => {
    const b = cleanBusiness({ name: 'Latte', mapUrl: PLACE, mapPin: { from: PLACE, lat: 13.0831, lng: 80.2712 }, language: 'ta' })
    expect(mapView(b, 'IN')).toEqual({
      embedUrl: 'https://www.google.com/maps?q=13.0831%2C80.2712&z=16&hl=ta&output=embed',
      directionsUrl: 'https://www.google.com/maps/dir/?api=1&destination=13.0831%2C80.2712',
      consent: false,
    })
    expect(mapView(b, 'DE')?.consent).toBe(true)
    expect(mapView(b, null)?.consent).toBe(false)
    expect(businessView(b).hasMap).toBe(true)
    const none = cleanBusiness({ name: 'Latte', address: '12 Main Rd', mapUrl: PLACE })
    expect(mapView(none, 'IN')).toBeNull()
    expect(businessView(none).hasMap).toBe(false)
  })
})
