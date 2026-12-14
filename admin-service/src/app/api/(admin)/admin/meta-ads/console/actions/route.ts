import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { requireAdminScope } from '@/lib/auth/jwt'
import { actorOf, channelError, readJson, withPlan } from '@/lib/channels/route'
import { MadsActionSchema, runMadsAction } from '@/lib/meta-ads/console'
import { MadsControlSchema } from '@/lib/meta-ads/campaign-spec'
import { runMadsControl } from '@/lib/meta-ads/manage'

export const dynamic = 'force-dynamic'

const Action = z.discriminatedUnion('action', [...MadsActionSchema.options, ...MadsControlSchema.options])

export async function POST(request: NextRequest) {
  const admin = await withPlan(await requireAdminScope(request, 'meta_ads_campaigns:write'), 'meta_ads_campaigns:write', 'Managing Meta Ads')
  if (admin instanceof NextResponse) return admin
  const body = await readJson(request)
  const parsed = Action.safeParse(body)
  if (!parsed.success) return NextResponse.json({ error: parsed.error.issues[0]?.message ?? 'Invalid request' }, { status: 400 })
  const a = parsed.data
  const preview = body?.preview === true
  try {
    const out =
      a.action === 'status' || a.action === 'budget'
        ? await runMadsAction(a, actorOf(admin), preview)
        : await runMadsControl(a, actorOf(admin), preview)
    return NextResponse.json(out, { status: out.ok || out.preview ? 200 : 400 })
  } catch (e) {
    return channelError(e, 'Connect Meta Ads first.')
  }
}
