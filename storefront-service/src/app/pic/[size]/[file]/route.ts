import { BUSY, getPicture } from '@/lib/shared/pictures'
import { readPicturePath } from '@/lib/shared/image-url'
import { resolveTenantFromHost } from '@/lib/tenant-registry'

// A shop picture at one of the layout's widths, as WebP (paths from lib/shared/image-url.ts). Middleware skips /pic.
const SAFE = { 'X-Content-Type-Options': 'nosniff', 'Content-Security-Policy': "default-src 'none'; sandbox" }

// The bucket of the store the request came for (its host): besides the platform's, the only one sizes are kept in.
const ownBucket = (request: Request) => async () => {
  const host = request.headers.get('host')
  return host ? ((await resolveTenantFromHost(host))?.infra?.s3Bucket ?? null) : null
}

export async function GET(request: Request, { params }: { params: Promise<{ size: string; file: string }> }) {
  const { size, file } = await params
  const want = readPicturePath(size, file)
  if (!want) return new Response(null, { status: 400, headers: SAFE })
  const pic = await getPicture(want.src, want.width, want.quality, ownBucket(request))
  // Not kept anywhere, so the browser shows the original now (fallBackToOriginal) and asks again another time.
  if (pic === BUSY) return new Response(null, { status: 503, headers: { ...SAFE, 'Retry-After': '1', 'Cache-Control': 'no-store' } })
  if (!pic) return new Response(null, { status: 404, headers: { ...SAFE, 'Cache-Control': 'public, max-age=60' } })
  return new Response(new Uint8Array(pic.body), {
    headers: {
      ...SAFE,
      'Content-Type': 'image/webp',
      'Cache-Control': 'public, max-age=31536000, immutable',
      'X-Picture-Cache': pic.from,
    },
  })
}
