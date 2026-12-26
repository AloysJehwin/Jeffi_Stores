import { NextRequest, NextResponse } from 'next/server'
import { getTranslations } from 'next-intl/server'
import { z } from 'zod'
import { normalizeQuery } from '@jeffi/list-filters'
import { hasScope } from '@/lib/auth/scopes'
import { PRODUCT_CHANNELS, type ProductChannel } from '@/lib/channels/product-channels'
import { batchProducts, setListed, setNewProductsRule, type ChoiceTarget, type Moved, type UnitRef } from '@/lib/channels/product-choice'
import { channelProducts, filterTarget, onSaleThere, targetIds } from '@/lib/channels/product-list'
import { forgetWaiting } from '@/lib/channels/product-ready'
import { productsAdmin } from '@/lib/channels/product-route'
import { sendNow } from '@/lib/channels/product-send'
import { actorOf, afterAnswer, channelError, readJson } from '@/lib/channels/route'
import { channelProductsEntity } from '@/lib/filters/entities/channel-products'

export const dynamic = 'force-dynamic'
// A push of a few products waits for the channel's answers.
export const maxDuration = 300

// Literal write scopes (the scope audit reads them from this file).
const WRITE_SCOPE: Record<ProductChannel, string> = {
  amazon: 'amazon:write',
  flipkart: 'flipkart:write',
  myntra: 'myntra:write',
  ajio: 'ajio:write',
  gmc: 'merchant_sync:write',
  meta_ads: 'meta_ads:write',
}

/** More products than this are sent after the answer. */
const WAIT_FOR = 50
const MAX_PICKED = 5_000
const PROBLEMS_SHOWN = 50

type Ctx = { params: Promise<{ channel: string }> }

/** The channel's products, by the list's filters: ?<filters>&sort=&dir=&page=&pageSize=. */
export async function GET(request: NextRequest, { params }: Ctx) {
  const who = await productsAdmin(request, (await params).channel)
  if (who instanceof NextResponse) return who
  const sp = request.nextUrl.searchParams
  const int = (name: string, fallback: number, max: number) => Math.min(max, Math.max(1, parseInt(sp.get(name) || '', 10) || fallback))
  try {
    const q = normalizeQuery(channelProductsEntity(who.channel), sp)
    return NextResponse.json(
      await channelProducts(who.channel, q, { sort: sp.get('sort') ?? undefined, dir: sp.get('dir') ?? undefined, page: int('page', 1, 10_000), pageSize: int('pageSize', 25, 100) })
    )
  } catch (e) {
    return channelError(e)
  }
}

const id = z.guid()
// Products by id, options by theirs, or every product the list's filters match (as its address has them).
const ids = z.array(id).min(1).max(MAX_PICKED).optional()
const units = z.array(z.object({ productId: id, variantId: id, subVariantId: id.nullish() })).min(1).max(MAX_PICKED).optional()
const filter = z.string().max(8000).optional()
const batch = z.string().regex(/^[\d :.+-]{19,40}$/)
// With a filter that asks for a choice ("Not listed on Amazon"): what the choices of just now took out of it.
const moved = z.array(z.object({ channel: z.enum(PRODUCT_CHANNELS), batch })).max(100).optional()
const Body = z.discriminatedUnion('action', [
  z.object({ action: z.literal('choose'), listed: z.boolean(), preview: z.boolean().optional(), ids, units, filter, moved }),
  z.object({ action: z.literal('send'), batch: batch.optional(), remove: z.boolean().optional(), ids, filter }),
  z.object({ action: z.literal('rule'), rule: z.enum(['list', 'wait']) }),
])

async function targetOf(channel: ProductChannel, b: { ids?: string[]; units?: UnitRef[]; filter?: string; moved?: Moved[] }): Promise<ChoiceTarget | null> {
  if ([b.ids, b.units, b.filter].filter(x => x !== undefined).length !== 1) return null
  if (b.units) return { units: b.units }
  if (b.ids) return { productIds: b.ids }
  return filterTarget(channel, normalizeQuery(channelProductsEntity(channel), new URLSearchParams(b.filter)), b.moved)
}

/**
 * What the store lists there:
 * { action: 'choose', listed, ids | units | filter + moved? } puts products or options on the channel or takes them off;
 * with `preview` it only answers how many are on sale there. { action: 'send', batch | ids | filter, remove? } brings a choice
 * (the `batch` it answered) to the channel at once. { action: 'rule', rule } is the rule for new products.
 */
export async function POST(request: NextRequest, { params }: Ctx) {
  const who = await productsAdmin(request, (await params).channel)
  if (who instanceof NextResponse) return who
  const { channel, admin } = who
  const t = await getTranslations('admin.core')
  if (!hasScope(admin.role, admin.scopes, WRITE_SCOPE[channel])) return NextResponse.json({ error: t('api.common.forbidden') }, { status: 403 })
  const parsed = Body.safeParse(await readJson(request))
  const invalid = () => NextResponse.json({ error: t('api.common.invalidRequest') }, { status: 400 })
  if (!parsed.success) return invalid()
  const body = parsed.data
  const actor = actorOf(admin)
  const refused = (problems: string[]) => NextResponse.json({ error: problems.join(' ') || t('api.channels.couldNotSave'), problems }, { status: 400 })

  try {
    if (body.action === 'rule') {
      const out = await setNewProductsRule(channel, body.rule, actor)
      forgetWaiting()
      return out.ok ? NextResponse.json({ ok: true, rule: body.rule }) : refused(out.problems)
    }

    if (body.action === 'choose') {
      const target = await targetOf(channel, body)
      if (!target) return invalid()
      if (body.preview) return 'units' in target ? invalid() : NextResponse.json(await onSaleThere(channel, target))
      const out = await setListed(channel, target, body.listed, actor)
      forgetWaiting()
      return out.ok ? NextResponse.json({ ok: true, ...out.result }) : refused(out.problems)
    }

    let products: string[]
    if (body.batch !== undefined) products = await batchProducts(channel, body.batch)
    else {
      const target = await targetOf(channel, body)
      if (!target || 'units' in target) return invalid()
      products = await targetIds(target)
    }
    if (products.length > WAIT_FOR) {
      await afterAnswer(() => sendNow(channel, products, body, actor))
      return NextResponse.json({ ok: true, started: true, products: products.length })
    }
    const out = await sendNow(channel, products, body, actor)
    if (!out.ok || !out.result) return refused(out.problems)
    const { problems, ...result } = out.result
    return NextResponse.json({ ok: true, products: products.length, ...result, failed: problems.length, problems: problems.slice(0, PROBLEMS_SHOWN) })
  } catch (e) {
    return channelError(e)
  }
}
