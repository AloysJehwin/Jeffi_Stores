import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { requireAdminScope } from '@/lib/auth/jwt'
import { aiDenial } from '@/lib/auth/ai-scope'
import { AiClientError } from '@/lib/shared/ai-client'
import { readJson, withPlan } from '@/lib/channels/route'
import { MadsCopyContextSchema } from '@/lib/meta-ads/campaign-spec'
import { writeMetaAdCopy } from '@/lib/meta-ads/ad-copy'

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'
export const maxDuration = 120

const Body = z.object({ context: MadsCopyContextSchema.prefault({}) })

// "Write with AI" for a Meta ad, gated like every admin AI tool (AI on the plan + campaign management).
export async function POST(request: NextRequest) {
  const admin = await withPlan(await requireAdminScope(request, 'meta_ads_campaigns:write'), 'meta_ads_campaigns:write', 'Managing Meta Ads')
  if (admin instanceof NextResponse) return admin
  const denied = aiDenial(admin.role, admin.scopes, 'meta_ads_campaigns:write')
  if (denied) return NextResponse.json({ error: denied }, { status: 403 })
  const parsed = Body.safeParse(await readJson(request))
  if (!parsed.success) return NextResponse.json({ error: parsed.error.issues[0]?.message || 'Invalid request' }, { status: 400 })
  try {
    return NextResponse.json(await writeMetaAdCopy(parsed.data.context))
  } catch (e) {
    const msg = e instanceof AiClientError ? 'The AI service is not reachable right now. Try again shortly.' : String((e as any)?.message ?? e)
    return NextResponse.json({ error: msg.slice(0, 300) }, { status: 502 })
  }
}
