import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { ownerApi } from '@controller/lib/ecom/owner-api'
import { getOwnedShowcase } from '@/lib/showcase/store'
import { addLine, removeLine } from '@controller/lib/billing/subscription'
import { showcaseWalletTenant } from '@controller/lib/showcase/billing'
import { multilingualState } from '@controller/lib/ecom/multilingual-state'
import { controllerApi } from '@/lib/i18n/api-text'

export const dynamic = 'force-dynamic'

// The Multilingual add-on of one Showcase site: a showcase_multilingual line (ref = the site) on the workspace's
// subscription, so only while autopay runs. add: an increase answers with a checkoutUrl the owner approves; remove:
// ends with the paid cycle. Only the site's owner.
const Schema = z.object({ action: z.enum(['add', 'remove']) })

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
type Params = { params: Promise<{ siteId: string }> }
const owned = async (siteId: string, ownerId: string) => (UUID_RE.test(siteId) ? getOwnedShowcase(siteId, ownerId) : null)
const NOT_FOUND = () => NextResponse.json({ error: 'That site could not be found.' }, { status: 404 })

export async function GET(request: NextRequest, { params }: Params) {
  const ctx = await ownerApi(request)
  if (ctx instanceof NextResponse) return ctx
  const site = await owned((await params).siteId, ctx.owner.id)
  if (!site) return NOT_FOUND()
  return NextResponse.json(await multilingualState(site))
}

export async function POST(request: NextRequest, { params }: Params) {
  const ctx = await ownerApi(request)
  if (ctx instanceof NextResponse) return ctx
  const parsed = Schema.safeParse(await request.json().catch(() => null))
  if (!parsed.success) return NextResponse.json({ error: await controllerApi('unknownAction') }, { status: 400 })
  const site = await owned((await params).siteId, ctx.owner.id)
  if (!site) return NOT_FOUND()
  const tenantId = await showcaseWalletTenant(site)
  if (!tenantId) return NextResponse.json({ error: 'This site has no workspace to bill.' }, { status: 402 })

  const payer = { email: ctx.owner.email, name: ctx.owner.name }
  let checkoutUrl: string | null = null
  try {
    if (parsed.data.action === 'add') {
      if (site.status === 'draft') return NextResponse.json({ error: 'Publish the site first.' }, { status: 409 })
      if (!(await multilingualState(site)).canAdd) return NextResponse.json({ error: 'Set up autopay first: Multilingual is billed on your subscription.' }, { status: 409 })
      const r = await addLine(tenantId, { kind: 'showcase_multilingual', ref: site.id }, payer)
      checkoutUrl = r.status === 'checkout' ? r.checkoutUrl : null
    } else {
      await removeLine(tenantId, { kind: 'showcase_multilingual', ref: site.id }, payer)
    }
  } catch (e: any) {
    console.error('[billing:showcase-multilingual]', e?.message || e)
    return NextResponse.json({ error: await controllerApi('couldNotUpdateYourSubscriptionPleaseTry') }, { status: 502 })
  }
  return NextResponse.json({ ...(await multilingualState(site)), ...(checkoutUrl ? { checkoutUrl } : {}) })
}
