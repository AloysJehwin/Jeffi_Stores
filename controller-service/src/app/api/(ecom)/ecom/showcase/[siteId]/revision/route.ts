import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { ownerApi } from '@controller/lib/ecom/owner-api'
import { getOwnedShowcase } from '@/lib/showcase/store'
import { discardRevision, openRevision, publishRevision } from '@controller/lib/showcase-builder/revisions'
import { recordEvent } from '@controller/lib/outreach/events'
import { controllerApi } from '@/lib/i18n/api-text'

export const dynamic = 'force-dynamic'

// The new version of one Showcase made from a redesign asked for on an outreach call or chat (GET: the open one, if
// any); publish puts it on the site, discard sets it aside (POST { action, id }). Only the site's owner. Every answer
// carries the site's open version after it.

const Schema = z.object({ action: z.enum(['publish', 'discard']), id: z.string().uuid() })

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
type Params = { params: Promise<{ siteId: string }> }
const owned = async (siteId: string, ownerId: string) => (UUID_RE.test(siteId) ? getOwnedShowcase(siteId, ownerId) : null)
const NOT_FOUND = () => NextResponse.json({ error: 'That site could not be found.' }, { status: 404 })

/** The outreach contact's timeline shows what the owner decided (best effort). */
function logDecision(contactId: string | null, kind: string, siteId: string, revisionId: string, ownerId: string) {
  if (!contactId) return
  void recordEvent(contactId, kind, { actor: `owner:${ownerId}`, data: { site_id: siteId, revision_id: revisionId } }).catch(() => {})
}

export async function GET(request: NextRequest, { params }: Params) {
  const ctx = await ownerApi(request)
  if (ctx instanceof NextResponse) return ctx
  const site = await owned((await params).siteId, ctx.owner.id)
  if (!site) return NOT_FOUND()
  return NextResponse.json({ revision: await openRevision(site.id) })
}

export async function POST(request: NextRequest, { params }: Params) {
  const ctx = await ownerApi(request)
  if (ctx instanceof NextResponse) return ctx
  const parsed = Schema.safeParse(await request.json().catch(() => null))
  if (!parsed.success) return NextResponse.json({ error: await controllerApi('unknownAction') }, { status: 400 })
  const site = await owned((await params).siteId, ctx.owner.id)
  if (!site) return NOT_FOUND()

  const { action, id } = parsed.data
  if (action === 'publish') {
    const r = await publishRevision(ctx.owner.id, site, id)
    if (!r.ok) return NextResponse.json({ error: r.error, ...(r.code ? { code: r.code } : {}), revision: await openRevision(site.id) }, { status: r.status })
    logDecision(r.contactId, 'revision_published', site.id, id, ctx.owner.id)
  } else {
    const r = await discardRevision(ctx.owner.id, site.id, id)
    if (!r) return NextResponse.json({ error: 'That version was already published or discarded.', code: 'decided', revision: await openRevision(site.id) }, { status: 409 })
    logDecision(r.contactId, 'revision_discarded', site.id, id, ctx.owner.id)
  }
  return NextResponse.json({ ok: true, revision: await openRevision(site.id) })
}
