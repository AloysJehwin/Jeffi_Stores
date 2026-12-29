import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { ownerApi } from '@controller/lib/ecom/owner-api'
import { getOwnedShowcase, type ShowcaseSiteRow } from '@/lib/showcase/store'
import { controllerApi } from '@/lib/i18n/api-text'
import { askChanges, chooseOpening, confirmCustom, customState, dropCustom, goBackToOld, priceFor, saveCustomWishes, startCustom, useNewDesign, type FlowResult } from '@controller/lib/showcase-custom/flow'
import { latestCustom } from '@controller/lib/showcase-custom/store'
import { customDesignOn } from '@controller/lib/showcase-custom/switch'
import { customView } from '@controller/lib/showcase-custom/view'

export const dynamic = 'force-dynamic'

// A Showcase's custom design (lib/showcase-custom): GET where it stands (a stage whose worker died goes on); POST one
// step of the owner's: start, wishes, confirm (pays the price shown), choose, changes, use, back, drop. Only the
// site's owner; with the switch off nothing answers.

const Schema = z.discriminatedUnion('action', [
  z.object({ action: z.literal('start') }),
  z.object({ action: z.literal('wishes'), wishes: z.record(z.string(), z.unknown()) }),
  z.object({ action: z.literal('confirm'), price: z.object({ amount: z.number(), currency: z.string().max(3) }) }),
  z.object({ action: z.literal('choose'), index: z.number().int() }),
  z.object({ action: z.literal('changes'), wishes: z.array(z.string().max(2000)).max(10) }),
  z.object({ action: z.literal('use') }),
  z.object({ action: z.literal('back') }),
  z.object({ action: z.literal('drop') }),
])

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
type Params = { params: Promise<{ siteId: string }> }
const NOT_FOUND = () => NextResponse.json({ error: 'That site could not be found.', code: 'not_found' }, { status: 404 })
const OFF = () => NextResponse.json({ error: 'Not available.', code: 'off' }, { status: 404 })

async function answer(site: ShowcaseSiteRow, r: FlowResult) {
  if (!r.ok && r.code === 'off') return OFF()
  const d = r.ok ? r.design : await latestCustom(site.id).catch(() => null)
  const price = await priceFor(site, d).catch(() => null)
  const design = customView(d, price)
  if (r.ok) return NextResponse.json({ design, price })
  return NextResponse.json({ error: r.code, code: r.code, ...r.extra, design, price }, { status: r.status })
}

async function owned(request: NextRequest, params: Params['params']) {
  const ctx = await ownerApi(request)
  if (ctx instanceof NextResponse) return ctx
  const { siteId } = await params
  const site = UUID_RE.test(siteId) ? await getOwnedShowcase(siteId, ctx.owner.id) : null
  return site ? { owner: ctx.owner, site } : NOT_FOUND()
}

export async function GET(request: NextRequest, { params }: Params) {
  if (!customDesignOn()) return OFF()
  const c = await owned(request, params)
  if (c instanceof NextResponse) return c
  return answer(c.site, await customState(c.site))
}

export async function POST(request: NextRequest, { params }: Params) {
  if (!customDesignOn()) return OFF()
  const c = await owned(request, params)
  if (c instanceof NextResponse) return c
  const parsed = Schema.safeParse(await request.json().catch(() => null))
  if (!parsed.success) return NextResponse.json({ error: await controllerApi('unknownAction'), code: 'bad_request' }, { status: 400 })
  const { owner, site } = c
  const body = parsed.data
  const r =
    body.action === 'start' ? await startCustom(owner, site)
    : body.action === 'wishes' ? await saveCustomWishes(site, body.wishes)
    : body.action === 'confirm' ? await confirmCustom(site, body.price)
    : body.action === 'choose' ? await chooseOpening(site, body.index)
    : body.action === 'changes' ? await askChanges(site, body.wishes)
    : body.action === 'use' ? await useNewDesign(owner, site)
    : body.action === 'back' ? await goBackToOld(owner, site)
    : await dropCustom(site)
  return answer(site, r)
}
