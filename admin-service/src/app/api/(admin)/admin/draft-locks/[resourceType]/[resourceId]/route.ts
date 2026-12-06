import { NextRequest, NextResponse } from 'next/server'
import { getTranslations } from 'next-intl/server'
import { z } from 'zod'
import { DRAFT_RESOURCES, isDraftResourceType, viewers as listViewers, type DraftResourceType } from '@jeffi/draft-locks'
import { authenticateAdmin } from '@/lib/auth/jwt'
import { hasScope, isPlatformOwner } from '@/lib/auth/scopes'
import { query } from '@/lib/shared/db'
import { zUuid } from '@/lib/shared/validate'
import {
  acquireDraftLock,
  canReceiveHandover,
  draftLockResponse,
  getDraftLockState,
  handoverCandidates,
  handoverDraftLock,
  releaseDraftLock,
  requestDraftAccess,
  takeoverDraftLock,
} from '@/lib/admin/draft-locks'
import { discardDraft } from '@/lib/admin/draft-discard'

export const dynamic = 'force-dynamic'

type Params = { params: Promise<{ resourceType: string; resourceId: string }> }

// Every lock action needs the draft's write scope (mirrors DRAFT_RESOURCES[type].writeScope).
const WRITE_SCOPE: Record<DraftResourceType, string> = {
  product: 'products:write',
  brand: 'brands:write',
  category: 'categories:write',
  coupon: 'coupons:write',
  review_form: 'review_forms:write',
  supplier: 'inventory:write',
  offer: 'coupons:write',
  campaign: 'campaigns:write',
  homepage: 'settings:write',
  mailer: 'mailer:write',
  invoice: 'invoices:write',
  quotation: 'quotations:write',
  purchase_order: 'inventory:write',
  po_new: 'inventory:write',
  po_receive: 'inventory:write',
  cash_sale: 'invoices:write',
  scenario: 'campaigns:write',
  google_ads_campaign: 'google_ads_campaigns:write',
  rfq_reply: 'business_rfqs:write',
}

const db = { query: (t: string, p?: unknown[]) => query(t, p as any[]) }

async function target(params: Params['params']) {
  const { resourceType, resourceId } = await params
  if (!isDraftResourceType(resourceType)) return null
  if (!zUuid.safeParse(resourceId).success) return null
  return { type: resourceType, id: resourceId }
}

export async function GET(req: NextRequest, { params }: Params) {
  const admin = await authenticateAdmin(req, { passive: true })
  if (!admin) {
    const tk = await getTranslations('admin.core')
    return NextResponse.json({ error: tk('api.common.unauthorized') }, { status: 401 })
  }
  const t = await target(params)
  if (!t) {
    const tk = await getTranslations('admin.core')
    return NextResponse.json({ error: tk('api.draftLocks.invalidDraft') }, { status: 400 })
  }
  if (!hasScope(admin.role, admin.scopes, DRAFT_RESOURCES[t.type].readScope)) {
    const tk = await getTranslations('admin.core')
    return NextResponse.json({ error: tk('api.common.forbidden') }, { status: 403 })
  }

  if (req.nextUrl.searchParams.get('candidates') === '1') {
    if (!hasScope(admin.role, admin.scopes, WRITE_SCOPE[t.type])) return NextResponse.json({ candidates: [] })
    return NextResponse.json({ candidates: await handoverCandidates(t.type, admin.adminId) })
  }
  const state = await getDraftLockState(admin, t.type, t.id)
  return NextResponse.json({ ...state, me: admin.adminId, viewers: await listViewers(db, t.type, t.id) })
}

const bodySchema = z.discriminatedUnion('action', [
  z.object({ action: z.literal('claim') }),
  z.object({ action: z.literal('release') }),
  z.object({ action: z.literal('handover'), toAdminId: zUuid }),
  z.object({ action: z.literal('takeover'), reason: z.string().trim().min(3).max(500) }),
  z.object({ action: z.literal('request_access'), message: z.string().max(500).optional() }),
])

export async function POST(req: NextRequest, { params }: Params) {
  const admin = await authenticateAdmin(req)
  if (!admin) {
    const tk = await getTranslations('admin.core')
    return NextResponse.json({ error: tk('api.common.unauthorized') }, { status: 401 })
  }
  const t = await target(params)
  if (!t) {
    const tk = await getTranslations('admin.core')
    return NextResponse.json({ error: tk('api.draftLocks.invalidDraft') }, { status: 400 })
  }
  if (!hasScope(admin.role, admin.scopes, WRITE_SCOPE[t.type])) {
    const tk = await getTranslations('admin.core')
    return NextResponse.json({ error: tk('api.common.forbidden') }, { status: 403 })
  }

  const parsed = bodySchema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) {
    const tk = await getTranslations('admin.core')
    return NextResponse.json({ error: tk('api.draftLocks.invalidAction') }, { status: 400 })
  }
  const body = parsed.data
  const actor = { adminId: admin.adminId, role: admin.role, scopes: admin.scopes }

  try {
    switch (body.action) {
      case 'claim': {
        const state = await getDraftLockState(admin, t.type, t.id)
        if (!state.draftExists) {
          const tk = await getTranslations('admin.core')
          return NextResponse.json({ error: tk('api.draftLocks.noDraftToClaim') }, { status: 404 })
        }
        await acquireDraftLock(actor, t.type, t.id)
        break
      }
      case 'release':
        await releaseDraftLock(actor, t.type, t.id, req)
        break
      case 'handover':
        if (body.toAdminId === admin.adminId) {
          const tk = await getTranslations('admin.core')
          return NextResponse.json({ error: tk('api.draftLocks.alreadyHold') }, { status: 400 })
        }
        if (!(await canReceiveHandover(t.type, body.toAdminId))) {
          const tk = await getTranslations('admin.core')
          return NextResponse.json({ error: tk('api.draftLocks.adminCannotEdit') }, { status: 400 })
        }
        await handoverDraftLock(actor, t.type, t.id, body.toAdminId, req)
        break
      case 'takeover':
        if (!isPlatformOwner(admin.role)) {
          const tk = await getTranslations('admin.core')
          return NextResponse.json({ error: tk('api.draftLocks.ownersOnlyTakeover') }, { status: 403 })
        }
        await takeoverDraftLock(actor, t.type, t.id, body.reason, req)
        break
      case 'request_access': {
        const name = [admin.first_name, admin.last_name].filter(Boolean).join(' ') || admin.email
        const r = await requestDraftAccess({ ...actor, displayName: name }, t.type, t.id, body.message, req)
        const state = await getDraftLockState(admin, t.type, t.id)
        if (!r.sent) {
          const tk = await getTranslations('admin.core')
          const error = r.reason === 'rate_limited' ? tk('api.draftLocks.askedRecently') : tk('api.draftLocks.nobodyHolds')
          return NextResponse.json({ ...state, me: admin.adminId, request: r, error }, { status: r.reason === 'rate_limited' ? 429 : 409 })
        }
        return NextResponse.json({ ...state, me: admin.adminId, request: r })
      }
    }
  } catch (err) {
    const locked = draftLockResponse(err)
    if (locked) return locked
    console.error('[draft-locks]', body.action, t.type, t.id, err)
    const tk = await getTranslations('admin.core')
    return NextResponse.json({ error: tk('api.common.failed') }, { status: 500 })
  }
  const state = await getDraftLockState(admin, t.type, t.id)
  return NextResponse.json({ ...state, me: admin.adminId, viewers: await listViewers(db, t.type, t.id) })
}

/** Delete the draft through its type's own discard (holder, an unclaimed draft, or an owner role). */
export async function DELETE(req: NextRequest, { params }: Params) {
  const admin = await authenticateAdmin(req)
  if (!admin) {
    const tk = await getTranslations('admin.core')
    return NextResponse.json({ error: tk('api.common.unauthorized') }, { status: 401 })
  }
  const t = await target(params)
  if (!t) {
    const tk = await getTranslations('admin.core')
    return NextResponse.json({ error: tk('api.common.draftNotFound') }, { status: 404 })
  }
  if (!hasScope(admin.role, admin.scopes, WRITE_SCOPE[t.type])) {
    const tk = await getTranslations('admin.core')
    return NextResponse.json({ error: tk('api.common.forbidden') }, { status: 403 })
  }

  try {
    const r = await discardDraft({ adminId: admin.adminId, role: admin.role, scopes: admin.scopes }, t.type, t.id)
    if (!r.ok) return NextResponse.json(r.body, { status: r.status })
  } catch (err) {
    const locked = draftLockResponse(err)
    if (locked) return locked
    console.error('[draft-locks] delete', t.type, t.id, err)
    const tk = await getTranslations('admin.core')
    return NextResponse.json({ error: tk('api.draftLocks.deleteFailed') }, { status: 500 })
  }
  const state = await getDraftLockState(admin, t.type, t.id)
  return NextResponse.json({ success: true, ...state, me: admin.adminId })
}
