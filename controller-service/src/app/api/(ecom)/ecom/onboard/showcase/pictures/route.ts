import { NextRequest, NextResponse } from 'next/server'
import { fail, readJson, studioOwner } from '@controller/lib/site-studio/http'
import { photoQuery, pickPhoto, searchPhotos } from '@controller/lib/showcase-builder/pictures'
import { shapeFrom } from '@/lib/showcase/spots'

export const dynamic = 'force-dynamic'

// Free photos for a Showcase (Pexels and Pixabay), for its signed-in owner.
// GET ?q=&shape=: the photos found → { photos }. POST { q, shape, id }: that one copied to our bucket → { url, alt, credit }.

export async function GET(request: NextRequest) {
  const owner = await studioOwner(request)
  if (owner instanceof NextResponse) return owner
  const q = photoQuery(request.nextUrl.searchParams.get('q'))
  if (!q) return fail('Say what the photo should show.')
  const photos = await searchPhotos(q, shapeFrom(request.nextUrl.searchParams.get('shape')))
  return photos ? NextResponse.json({ photos }) : fail('Photo search is not answering right now.', 503)
}

export async function POST(request: NextRequest) {
  const owner = await studioOwner(request)
  if (owner instanceof NextResponse) return owner
  const body = await readJson(request)
  const q = photoQuery(body?.q)
  const id = typeof body?.id === 'string' ? body.id : ''
  if (!q || !/^(pexels|pixabay):\w{1,20}$/.test(id)) return fail('Choose a photo.')
  try {
    const pic = await pickPhoto(q, shapeFrom(body?.shape), id)
    return pic ? NextResponse.json(pic) : fail('That photo is not available any more.', 404)
  } catch (err) {
    console.error('[showcase] photo not copied:', (err as Error).message?.slice(0, 300))
    return fail('That photo could not be added.', 502)
  }
}
