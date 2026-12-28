import { getPicture } from '@/lib/shared/pictures'
import { readPicturePath } from '@/lib/shared/image-url'

// A shop picture at one of the layout's widths, as WebP (paths from lib/shared/image-url.ts). Middleware skips /pic.
const SAFE = { 'X-Content-Type-Options': 'nosniff', 'Content-Security-Policy': "default-src 'none'; sandbox" }

export async function GET(_request: Request, { params }: { params: Promise<{ size: string; file: string }> }) {
  const { size, file } = await params
  const want = readPicturePath(size, file)
  if (!want) return new Response(null, { status: 400, headers: SAFE })
  const pic = await getPicture(want.src, want.width, want.quality)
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
