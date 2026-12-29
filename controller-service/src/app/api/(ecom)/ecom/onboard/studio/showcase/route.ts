import { NextRequest, NextResponse } from 'next/server'
import { designAction } from '@/lib/site/themes/showcase'
import { fail, readJson, studioOwner, studioSiteOf } from '@controller/lib/site-studio/http'
import { designStateOf, runDesignAction } from '@controller/lib/showcase-builder/design-actions'
import { ownedShowcase } from '@controller/lib/showcase-builder/site'

export const dynamic = 'force-dynamic'
export const maxDuration = 120

// A Showcase's ready-made design in the portal (?product=showcase&site=<id>), the same engine the call uses
// (lib/showcase-builder/design.ts). GET: the design state. POST { action, … } (lib/site/themes/showcase/state.ts
// designAction): the new state; `write` answers 402 (code budget) once the site's AI budget is used up.
async function siteOf(request: NextRequest) {
  const owner = await studioOwner(request)
  if (owner instanceof NextResponse) return owner
  const site = await ownedShowcase(owner.id, studioSiteOf(request))
  return site ?? fail('Save your business details first.', 409)
}

export async function GET(request: NextRequest) {
  const site = await siteOf(request)
  if (site instanceof NextResponse) return site
  return NextResponse.json(await designStateOf(site))
}

export async function POST(request: NextRequest) {
  const site = await siteOf(request)
  if (site instanceof NextResponse) return site
  const action = designAction(await readJson(request))
  if (!action) return fail('Unknown action.')
  const r = await runDesignAction(site, action)
  return r.ok ? NextResponse.json(r.state) : fail(r.error, r.status, r.code ? { code: r.code } : undefined)
}
