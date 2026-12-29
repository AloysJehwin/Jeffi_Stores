import { NextRequest, NextResponse } from 'next/server'
import { body, failure, marketingGuard, notFound } from '@controller/lib/ecom-campaigns/api'
import { isScenario } from '@controller/lib/ecom-campaigns/scenarios/catalog'
import { scenarioPeople, setUpScenario } from '@controller/lib/ecom-campaigns/scenarios/setup'

export const dynamic = 'force-dynamic'

type Ctx = { params: Promise<{ key: string }> }

// GET ?after= → { after, people }: who matches now, with that wait instead of the saved one.
// POST { after? } → { campaign }: sets the scenario up as a draft, or changes its wait. Nothing is sent.
export async function GET(req: NextRequest, { params }: Ctx) {
  const me = await marketingGuard(req, 'read')
  if (me instanceof NextResponse) return me
  const { key } = await params
  if (!isScenario(key)) return notFound()
  try {
    return NextResponse.json(await scenarioPeople(key, req.nextUrl.searchParams.get('after')))
  } catch (e) {
    return failure(e, 'scenario people')
  }
}

export async function POST(req: NextRequest, { params }: Ctx) {
  const me = await marketingGuard(req, 'write')
  if (me instanceof NextResponse) return me
  const { key } = await params
  if (!isScenario(key)) return notFound()
  try {
    const { after } = await body(req)
    return NextResponse.json({ campaign: await setUpScenario(key, after, me.userId) })
  } catch (e) {
    return failure(e, 'scenario setup')
  }
}
