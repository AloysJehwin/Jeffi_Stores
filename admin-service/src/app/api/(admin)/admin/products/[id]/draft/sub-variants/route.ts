import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { authenticateAdmin } from '@/lib/auth/jwt'
import { hasScope } from '@/lib/auth/scopes'
import { queryOne, queryMany, withTransaction } from '@/lib/shared/db'
import { isDigitalProduct } from '@/lib/catalog/digital-guard'
import { priceMsgs, roundMoneyFields } from '@/lib/catalog/product-validation'
import { actorOf, assertDraftHolder, draftLockResponse, epochFrom, type DraftActor } from '@/lib/admin/draft-locks'
import { productDraftIdFor } from '@/lib/catalog/product-draft-id'
import { adminApi, adminZod } from '@/lib/i18n/api-text'
import { getStoreRegion } from '@/lib/region/store-region-server'
import type { StoreRegion } from '@/lib/region/store-region'
import { storePriceMsg } from '@/lib/catalog/store-price-msg'

export const dynamic = 'force-dynamic'

interface Params {
  params: Promise<{ id: string }>
}

const amount = z.union([z.number(), z.string(), z.null()]).optional()
const SubVariantFields = z
  .object({
    sub_variant_name: z.string().trim().min(1, 'subVariantName').max(255).optional(),
    sku: z.string().trim().max(100).nullable().optional(),
    price: amount,
    mrp: amount,
    price_ex_gst: amount,
    mrp_ex_gst: amount,
    cost_price: amount,
    discount_pct: amount,
    weight_grams: amount,
    length_cm: amount,
    breadth_cm: amount,
    height_cm: amount,
    extra_delivery_days: z.number().int().min(0).max(365).nullable().optional(),
    extra_delivery_charge: z.number().min(0).max(99999999.99).nullable().optional(),
  })
  .passthrough()
const PostSchema = SubVariantFields.extend({
  sub_variant_name: z.string().trim().min(1, 'subVariantName').max(255),
})
const PatchSchema = SubVariantFields.extend({ id: z.string().min(1, 'subVariantId') })
const DeleteSchema = z.object({ id: z.string().min(1, 'subVariantId') })

class RouteError extends Error {
  constructor(
    message: string,
    public status: number,
    /** An `admin.api` key (and its values) wording the message in the caller's language; `message` is the English. */
    public key?: string,
    public values?: Record<string, string | number>
  ) {
    super(message)
  }
}

async function readBody<T>(req: NextRequest, schema: z.ZodType<T>): Promise<T> {
  const raw = await req.json().catch(() => null)
  if (!raw || typeof raw !== 'object') throw new RouteError('Invalid JSON body', 400, 'invalidJsonBody')
  const parsed = schema.safeParse(raw)
  if (!parsed.success) {
    const issue = parsed.error.issues[0]
    const where = issue.path.length ? `${issue.path.join('.')}: ` : ''
    throw new RouteError(`${where}${await adminZod(parsed.error)}`, 400)
  }
  return parsed.data
}

// admin.api keys wording each price issue (the English is `priceIssueText` after `Sub-variant "<name>": `).
const PRICE_KEYS: Record<string, string> = {
  notNumber: 'subVariantPriceNotNumber',
  negative: 'subVariantPriceNegative',
  tooLarge: 'subVariantPriceTooLarge',
  discountRange: 'subVariantDiscountRange',
  aboveMrp: 'subVariantPriceAboveMrp',
  exGstAboveMrp: 'subVariantPriceExGstAboveMrp',
  // A store abroad (storePriceMsg).
  aboveListPrice: 'subVariantPriceAboveListPrice',
  notNumberListPrice: 'subVariantListPriceNotNumber',
  negativeListPrice: 'subVariantListPriceNegative',
  tooLargeListPrice: 'subVariantListPriceTooLarge',
}

function priceCheck(sv: Record<string, any>, region: Pick<StoreRegion, 'isIndia' | 'currency'>) {
  const prices = {
    price: sv.price,
    mrp: sv.mrp,
    priceExGst: sv.price_ex_gst,
    mrpExGst: sv.mrp_ex_gst,
    cost: sv.cost_price,
    discountPct: sv.discount_pct,
  }
  const m = priceMsgs(undefined, prices, { currency: region.currency }).flatMap(x => storePriceMsg(x, region))[0]
  if (!m) return
  const name = String(sv.sub_variant_name ?? '')
  throw new RouteError(`Sub-variant "${name}": ${m.text}`, 400, PRICE_KEYS[m.key.split('.').pop()!], { name, ...m.values })
}

function nameClash(all: any[], variantId: string | null, name: unknown, exceptId?: string) {
  const n = String(name ?? '')
    .trim()
    .toLowerCase()
  if (!n) return
  const clash = all.find(
    (sv: any) =>
      !sv._cleared &&
      sv.variant_id === variantId &&
      sv.id !== exceptId &&
      String(sv.sub_variant_name ?? '')
        .trim()
        .toLowerCase() === n
  )
  if (clash) throw new RouteError(`A sub-variant named "${String(name).trim()}" already exists for this variant.`, 409, 'subVariantClash', { name: String(name).trim() })
}

async function errorResponse(err: any, productId: string, action: string) {
  const locked = draftLockResponse(err)
  if (locked) return locked
  if (err instanceof RouteError) return NextResponse.json({ error: err.key ? await adminApi(err.key, err.values) : err.message }, { status: err.status })
  console.error(`[draft-sub-variants] ${action} failed for`, productId, err)
  return NextResponse.json({ error: err?.message || `Failed to ${action} sub-variant` }, { status: 500 })
}

async function getAllDraftSubVariants(draftId: string | null): Promise<any[]> {
  if (!draftId) return []
  const row = await queryOne<{ sub_variants: any[] }>(`SELECT sub_variants FROM product_drafts WHERE id = $1`, [draftId])
  return Array.isArray(row?.sub_variants) ? row!.sub_variants : []
}

// A variant is "touched" in the draft once it has ANY row (staged edit/add or a
// _cleared sentinel). The draft column is meant to be a COMPLETE snapshot per
// touched variant — not a sparse override list — so read-back and publish can
// treat it as authoritative. Seeding on first touch is what makes that true.
function variantTouched(all: any[], variantId: string): boolean {
  return all.some((sv: any) => sv.variant_id === variantId)
}

// An option added in the draft: the form's id for it until it is published.
const isNewOption = (variantId: string) => variantId.startsWith('temp-')

type Client = { query: (sql: string, params?: unknown[]) => Promise<{ rows: any[] }> }

// Locked read-modify-write of product_drafts.sub_variants: concurrent add/edit/delete calls
// serialise on the draft row instead of overwriting each other's array.
async function mutateSubVariants<T>(
  draftId: string | null,
  fn: (all: any[], client: Client) => Promise<{ next: any[]; result: T }>,
  lock?: { actor: DraftActor; epoch: number | null }
): Promise<T> {
  return withTransaction(async client => {
    const r = draftId ? await client.query(`SELECT sub_variants FROM product_drafts WHERE id = $1 FOR UPDATE`, [draftId]) : { rows: [] }
    if (!r.rows[0]) throw new RouteError('No draft exists for this product. Reload the edit page and try again.', 404, 'noDraftForProduct')
    const all = Array.isArray(r.rows[0].sub_variants) ? r.rows[0].sub_variants : []
    const { next, result } = await fn(all, client)
    await client.query(`UPDATE product_drafts SET sub_variants = $2::jsonb, updated_at = NOW() WHERE id = $1`, [
      draftId,
      JSON.stringify(next),
    ])
    // Same transaction: a refusal (someone else holds the draft) rolls the write back.
    await assertDraftHolder(client, lock?.actor, 'product', draftId!, { epoch: lock?.epoch })
    return result
  })
}

// On the first mutation of a variant in draft mode, copy its FULL live sub-variant
// set (created_at order) into the draft array so siblings aren't lost and order is
// stable. Live rows are tagged `_seeded` so publish knows the whole set is staged.
async function ensureVariantSeeded(client: Client, variantId: string, all: any[]): Promise<any[]> {
  if (variantTouched(all, variantId) || isNewOption(variantId)) return all
  const live = (
    await client.query(`SELECT * FROM product_sub_variants WHERE variant_id = $1 ORDER BY created_at ASC`, [variantId])
  ).rows
  if (!live.length) return all
  return [...all, ...live.map(sv => ({ ...sv, _seeded: true }))]
}

async function gate(req: NextRequest, write: boolean): Promise<{ denied: NextResponse | null; actor: DraftActor }> {
  const a = await authenticateAdmin(req)
  if (!a) return { denied: NextResponse.json({ error: 'Unauthorized' }, { status: 401 }), actor: null }
  const allowed = write ? hasScope(a.role, a.scopes, 'products:write') : hasScope(a.role, a.scopes, 'products:read')
  return {
    denied: allowed ? null : NextResponse.json({ error: 'Insufficient permissions' }, { status: 403 }),
    actor: actorOf(a),
  }
}

// GET — return the complete sub-variant set for a variant. If the variant has been
// touched in the draft, the draft holds the full snapshot (seeded on first edit);
// otherwise fall back to the live rows.
export async function GET(req: NextRequest, { params }: Params) {
  const { id } = await params
  const { denied, actor } = await gate(req, false)
  if (denied) return denied
  const draftId = await productDraftIdFor(req, id, actor?.adminId)

  const variantId = req.nextUrl.searchParams.get('variant_id')
  if (!variantId) return NextResponse.json({ error: await adminApi('variantIdRequired') }, { status: 400 })

  try {
    const all = await getAllDraftSubVariants(draftId)
    if (!variantTouched(all, variantId)) {
      // A new option of the draft (temp-…) has no live rows yet.
      if (isNewOption(variantId)) return NextResponse.json({ sub_variants: [] })
      const live = await queryMany(`SELECT * FROM product_sub_variants WHERE variant_id = $1 ORDER BY created_at ASC`, [
        variantId,
      ])
      return NextResponse.json({ sub_variants: live })
    }
    // Touched → the draft is the complete snapshot for this variant.
    return NextResponse.json({ sub_variants: all.filter((sv: any) => !sv._cleared && sv.variant_id === variantId) })
  } catch (err) {
    return errorResponse(err, id, 'load')
  }
}

// POST — add a sub-variant. Seed the variant's full set first so the draft stays
// a complete snapshot, then append the new draft row.
export async function POST(req: NextRequest, { params }: Params) {
  const { id } = await params
  const { denied, actor } = await gate(req, true)
  if (denied) return denied
  const lock = { actor, epoch: epochFrom(req) }
  const draftId = await productDraftIdFor(req, id, actor?.adminId)

  try {
    const variantId = req.nextUrl.searchParams.get('variant_id')
    if (!variantId) throw new RouteError('variant_id required', 400, 'variantIdRequired')
    if (await isDigitalProduct(id)) throw new RouteError('Digital products cannot have variants', 409, 'digitalProductsCannotHaveVariants')
    const body = await readBody(req, PostSchema)
    const region = await getStoreRegion()
    priceCheck(body, region)

    const newSv = await mutateSubVariants(
      draftId,
      async (stored, client) => {
        const all = await ensureVariantSeeded(client, variantId, stored)
        nameClash(all, variantId, body.sub_variant_name)
        const sv = {
          ...roundMoneyFields(body, undefined, region.currency),
          id: `draft-sv-${Date.now()}-${Math.random().toString(36).slice(2)}`,
          variant_id: variantId,
        }
        return { next: [...all, sv], result: sv }
      },
      lock
    )
    return NextResponse.json({ sub_variant: newSv }, { status: 201 })
  } catch (err) {
    return errorResponse(err, id, 'add')
  }
}

// DELETE — remove a sub-variant. Seed first so siblings survive, then drop the row
// (live rows also leave a _cleared sentinel so publish deletes them).
export async function DELETE(req: NextRequest, { params }: Params) {
  const { id } = await params
  const { denied, actor } = await gate(req, true)
  if (denied) return denied
  const lock = { actor, epoch: epochFrom(req) }
  const draftId = await productDraftIdFor(req, id, actor?.adminId)

  try {
    const variantId = req.nextUrl.searchParams.get('variant_id')
    const { id: svId } = await readBody(req, DeleteSchema)
    await mutateSubVariants(
      draftId,
      async (stored, client) => {
        const all = variantId ? await ensureVariantSeeded(client, variantId, stored) : stored
        const filtered = all.filter((sv: any) => sv.id !== svId)
        // Live sub-variants (real UUID ids) get a cleared sentinel so publish deletes them;
        // draft-sv- rows are just dropped.
        if (!String(svId).startsWith('draft-sv-')) {
          filtered.push({ _cleared: true, id: `cleared-sv-${Date.now()}`, variant_id: variantId, original_id: svId })
        }
        return { next: filtered, result: null }
      },
      lock
    )
    return NextResponse.json({ success: true })
  } catch (err) {
    return errorResponse(err, id, 'delete')
  }
}

// PATCH — edit a sub-variant. Seed first so the row is present, then update it in
// place by id (never append a lone live row again).
export async function PATCH(req: NextRequest, { params }: Params) {
  const { id } = await params
  const { denied, actor } = await gate(req, true)
  if (denied) return denied
  const lock = { actor, epoch: epochFrom(req) }
  const draftId = await productDraftIdFor(req, id, actor?.adminId)

  try {
    const variantId = req.nextUrl.searchParams.get('variant_id')
    const body = await readBody(req, PatchSchema)
    const region = await getStoreRegion()
    const { id: svId, ...updates } = roundMoneyFields(body, undefined, region.currency)

    const result = await mutateSubVariants(
      draftId,
      async (stored, client) => {
        const all = variantId ? await ensureVariantSeeded(client, variantId, stored) : stored
        const existing = all.find((sv: any) => sv.id === svId)
        priceCheck({ ...(existing || {}), ...updates }, region)
        if (updates.sub_variant_name !== undefined)
          nameClash(all, existing?.variant_id ?? variantId, updates.sub_variant_name, svId)
        // Merge onto the existing row and mark it edited so publish reliably detects a change;
        // a row not found even after seeding (a brand-new client id) is added.
        const next = existing
          ? all.map((sv: any) => (sv.id === svId ? { ...sv, ...updates, _edited: true } : sv))
          : [...all, { ...body, variant_id: variantId, _edited: true }]
        return { next, result: next.find((sv: any) => sv.id === svId) }
      },
      lock
    )
    return NextResponse.json({ sub_variant: result })
  } catch (err) {
    return errorResponse(err, id, 'update')
  }
}
