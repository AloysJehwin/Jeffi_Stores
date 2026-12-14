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
  takeoverDraftLock,
} from '@/lib/admin/draft-locks'
import {
  cancelDraftRequest,
  closeDraftRequests,
  decideDraftRequest,
  draftRequestsFor,
  getDraftRequest,
  isDraftRequestError,
  requestDraft,
} from '@/lib/admin/draft-requests'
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
  meta_ads_campaign: 'meta_ads_campaigns:write',
  rfq_reply: 'business_rfqs:write',
}

const db = { query: (t: string, p?: unknown[]) => query(t, p as any[]) }

type Admin = NonNullable<Awaited<ReturnType<typeof authenticateAdmin>>>
type Target = { type: DraftResourceType; id: string }

/** Lock state, viewers and the viewer's pending requests: every answer carries them. */
async function stateFor(admin: Admin, t: Target) {
  const [state, viewers, requests] = await Promise.all([
    getDraftLockState(admin, t.type, t.id),
    listViewers(db, t.type, t.id),
    draftRequestsFor(admin.adminId, t.type, t.id),
  ])
  return { ...state, me: admin.adminId, viewers, requests }
}

const REQUEST_ERROR = {
  NO_HOLDER: 'nobodyHolds',
  SELF: 'alreadyHold',
  ALREADY_PENDING: 'alreadyAsked',
  NOT_FOUND: 'requestNotFound',
  FORBIDDEN: 'notYourRequest',
  NOT_PENDING: 'requestNotPending',
  CANNOT_EDIT: 'adminCannotEdit',
} as const

async function requestNotFound() {
  const tk = await getTranslations('admin.core')
  return NextResponse.json({ error: tk('api.draftLocks.requestNotFound') }, { status: 404 })
}

async function target(params: Params['params']) {
  const { resourceType, resourceId } = await params
  if (!isDraftResourceType(resourceType)) return null
  if (!zUuid.safeParse(resourceId).success) return null
  return { type: resourceType, id: resourceId }
}

// Session sign-ins carry no name: read it, so notifications never show the email.
async function nameOf(admin: Admin): Promise<string | undefined> {
  const own = [admin.first_name, admin.last_name].filter(Boolean).join(' ')
  if (own || !admin.adminId) return own || admin.email
  const res = await query<{ name: string }>(
    `SELECT TRIM(CONCAT_WS(' ', u.first_name, u.last_name)) AS name FROM admins a JOIN users u ON u.id = a.user_id WHERE a.id = $1`,
    [admin.adminId]
  )
  return res.rows[0]?.name || admin.email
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
  return NextResponse.json(await stateFor(admin, t))
}

const note = z.string().trim().max(500).optional()
const bodySchema = z.discriminatedUnion('action', [
  z.object({ action: z.literal('claim') }),
  z.object({ action: z.literal('release') }),
  z.object({ action: z.literal('handover'), toAdminId: zUuid }),
  z.object({ action: z.literal('takeover'), reason: z.string().trim().min(3).max(500) }),
  z.object({ action: z.literal('request_access'), message: note }),
  z.object({ action: z.literal('approve'), requestId: zUuid, response: note }),
  z.object({ action: z.literal('decline'), requestId: zUuid, response: note }),
  z.object({ action: z.literal('cancel_request'), requestId: zUuid.optional() }),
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
  const displayName = await nameOf(admin)
  const actor = { adminId: admin.adminId, role: admin.role, scopes: admin.scopes, displayName }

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
        await closeDraftRequests(actor, t.type, t.id, 'released')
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
        {
          const res = await handoverDraftLock(actor, t.type, t.id, body.toAdminId, req)
          await closeDraftRequests(actor, t.type, t.id, 'handover', { id: body.toAdminId, name: res.lock?.ownerName ?? null })
        }
        break
      case 'takeover':
        if (!isPlatformOwner(admin.role)) {
          const tk = await getTranslations('admin.core')
          return NextResponse.json({ error: tk('api.draftLocks.ownersOnlyTakeover') }, { status: 403 })
        }
        if ((await takeoverDraftLock(actor, t.type, t.id, body.reason, req)).change) await closeDraftRequests(actor, t.type, t.id, 'takeover')
        break
      case 'request_access': {
        const request = await requestDraft(actor, t.type, t.id, body.message, req)
        return NextResponse.json({ ...(await stateFor(admin, t)), request })
      }
      case 'approve':
      case 'decline': {
        const r = await getDraftRequest(body.requestId)
        if (!r || r.resourceType !== t.type || r.resourceId !== t.id) return requestNotFound()
        const { request } = await decideDraftRequest(actor, body.requestId, body.action, body.response, req)
        return NextResponse.json({ ...(await stateFor(admin, t)), request })
      }
      case 'cancel_request': {
        const id = body.requestId ?? (await draftRequestsFor(admin.adminId, t.type, t.id)).mine?.id
        const r = id ? await getDraftRequest(id) : null
        if (!r || r.resourceType !== t.type || r.resourceId !== t.id) return requestNotFound()
        const request = await cancelDraftRequest(actor, r.id, req)
        return NextResponse.json({ ...(await stateFor(admin, t)), request })
      }
    }
  } catch (err) {
    const locked = draftLockResponse(err)
    if (locked) return locked
    if (isDraftRequestError(err)) {
      const tk = await getTranslations('admin.core')
      return NextResponse.json({ ...(await stateFor(admin, t)), error: tk(`api.draftLocks.${REQUEST_ERROR[err.code]}`), code: err.code, request: err.request }, { status: err.status })
    }
    console.error('[draft-locks]', body.action, t.type, t.id, err)
    const tk = await getTranslations('admin.core')
    return NextResponse.json({ error: tk('api.common.failed') }, { status: 500 })
  }
  return NextResponse.json(await stateFor(admin, t))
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
