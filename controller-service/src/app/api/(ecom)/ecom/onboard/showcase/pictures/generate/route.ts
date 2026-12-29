import { NextRequest, NextResponse } from 'next/server'
import { fail, readJson, studioOwner } from '@controller/lib/site-studio/http'
import { ownedShowcase } from '@controller/lib/showcase-builder/site'
import { makePicture, picturePrice } from '@controller/lib/showcase-builder/pictures'
import { shapeFrom } from '@/lib/showcase/spots'

export const dynamic = 'force-dynamic'
export const maxDuration = 300

const GONE = 'That site could not be found.'

// A picture made by AI for a Showcase. GET ?siteId=: its price and whether the wallet covers it.
// POST { siteId, words, shape, price }: makes one → { url, alt, charged }. `price` is the price shown, { amount,
// currency }, or `priceInr` in rupees; the wallet is charged only when the picture is ready. An answer in rupees carries
// them as …Inr too (lib/showcase/price-view.ts).

export async function GET(request: NextRequest) {
  const owner = await studioOwner(request)
  if (owner instanceof NextResponse) return owner
  const site = await ownedShowcase(owner.id, request.nextUrl.searchParams.get('siteId'))
  return site ? NextResponse.json(await picturePrice(site)) : fail(GONE, 404)
}

export async function POST(request: NextRequest) {
  const owner = await studioOwner(request)
  if (owner instanceof NextResponse) return owner
  const body = await readJson(request)
  const site = await ownedShowcase(owner.id, body?.siteId)
  if (!site) return fail(GONE, 404)
  const words = typeof body?.words === 'string' ? body.words.replace(/\s+/g, ' ').trim().slice(0, 400) : ''
  if (words.length < 3) return fail('Say what the picture should show.')
  const r = await makePicture(site, words, shapeFrom(body?.shape), body?.price ?? body?.priceInr)
  return r.ok ? NextResponse.json({ url: r.url, alt: r.alt, chargedInr: r.chargedInr, charged: r.charged }) : fail('The picture could not be made.', r.status, { code: r.code, ...r.extra })
}
