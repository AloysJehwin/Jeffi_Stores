export const maxDuration = 180
export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { requireController } from '@/lib/controller-auth/gate'
import { generateImage } from '@/lib/ai/media'
import { aiMediaErrorResponse } from '@/lib/ai/media-route'

const Body = z.object({
  feature: z.enum(['ads_image', 'meta_ads_image']),
  prompt: z.string().trim().min(3).max(2000),
  width: z.number().int().min(256).max(1536).optional(),
  height: z.number().int().min(256).max(1536).optional(),
  n: z.number().int().min(1).max(4).optional(),
  quality: z.enum(['draft', 'standard', 'premium']).optional(),
})

// POST /api/controller/marketing/ai/image: images for ecom's Google and Meta ads, billed like the ecom ad-copy AI.
// They are uploaded for the ad but kept out of the Jeffi Stores gallery.
export async function POST(request: NextRequest) {
  const me = await requireController(request, 'marketing:write')
  if (me instanceof NextResponse) return me
  const body = Body.safeParse(await request.json().catch(() => null))
  if (!body.success) return NextResponse.json({ error: body.error.issues[0]?.message || 'Invalid request' }, { status: 400 })
  try {
    const r = await generateImage({ ...body.data, actor: me.email, ref: `ecom:${body.data.feature}`, skipGallery: true })
    return NextResponse.json({ images: r.images, priceInr: r.priceInr })
  } catch (err) {
    return aiMediaErrorResponse(err, 'Image generation failed')
  }
}
