export const maxDuration = 120
export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { requireController } from '@/lib/controller-auth/gate'
import { CONTROLLER_AREAS, hasControllerScope, type ControllerArea } from '@/lib/controller-auth/roles'
import { enrichField, parseEnrichBody } from '@/lib/ai/enrich-field'
import { enrichmentStatus, refuseWhenEnrichmentOff } from '@/lib/ai/enrichment-gate'
import { platformBrandName } from '@/lib/catalog/brand'
import { ecomVoice } from '@controller/lib/marketing/google-ads/ai'

const Area = z.enum(CONTROLLER_AREAS)

// Who is writing, and to whom, for each controller area's fields.
function writer(area: ControllerArea): string {
  const brand = platformBrandName()
  const platform = `${brand}, the platform Indian businesses use to run their online store, GST billing, stock and marketplace selling`
  switch (area) {
    case 'marketing':
    case 'outreach':
      return ecomVoice(brand).advertiser
    case 'templates':
      return `${platform}, writing message and email templates that stores send to their own customers`
    case 'support':
      return `${platform}, its support team writing to store owners`
    case 'billing':
    case 'pricing':
      return `${platform}, writing about its plans, prices and invoices to store owners`
    default:
      return `${platform}, writing to store owners`
  }
}

// POST /api/controller/ai/enrich?area=<area>: "Enrich with AI" on the controller's fields. The caller needs that
// area's :write scope; usage is billed like the controller's other AI.
// GET: whether "Enrich with AI" shows on the controller (the flagship's switch, since its AI bills the flagship).
export async function GET(request: NextRequest) {
  const me = await requireController(request, null)
  if (me instanceof NextResponse) return me
  return enrichmentStatus()
}

export async function POST(request: NextRequest) {
  const me = await requireController(request, null)
  if (me instanceof NextResponse) return me
  const area = Area.safeParse(request.nextUrl.searchParams.get('area'))
  if (!area.success) return NextResponse.json({ error: 'Unknown area' }, { status: 400 })
  if (!hasControllerScope(me, `${area.data}:write`)) return NextResponse.json({ error: 'Your controller role does not include this.' }, { status: 403 })
  const off = await refuseWhenEnrichmentOff()
  if (off) return off
  const body = await request.json().catch(() => null)
  if (!body) return NextResponse.json({ error: 'Invalid request' }, { status: 400 })
  try {
    // No store customer variables here: a field gets only the merge fields its page sends.
    return NextResponse.json({ result: await enrichField({ store: writer(area.data), builtins: [], ...parseEnrichBody(body) }) })
  } catch (err) {
    const e = err as { message?: string; status?: number }
    return NextResponse.json({ error: e.message || 'AI service error' }, { status: e.status ?? 503 })
  }
}
