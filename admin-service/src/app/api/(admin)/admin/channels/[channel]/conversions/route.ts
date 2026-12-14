import { NextRequest, NextResponse } from 'next/server'
import { getTranslations } from 'next-intl/server'
import { CHANNEL_INFO } from '@/lib/channels/types'
import { hasScope } from '@/lib/auth/scopes'
import { channelAdmin, actorOf, channelError } from '@/lib/channels/route'
import { runChange } from '@/lib/channels/change-log'
import { deleteRule, saveRule, type RuleInput } from '@/lib/channel-standard/load'
import { channelReadiness, conversionsPayload, previewProduct, searchAmazonProductTypes, searchProducts } from '@/lib/channel-standard/report'
import { isStandardChannel, type StandardChannel } from '@/lib/channel-standard/types'

export const dynamic = 'force-dynamic'

// The Conversions tab: how products convert for a channel (as families, split into styles, or as
// standalone listings), per channel, category or product (lib/channel-standard).

// Literal write scopes (the scope audit reads them from this file).
const WRITE_SCOPE: Record<StandardChannel, string> = {
  amazon: 'amazon:write',
  flipkart: 'flipkart:write',
  myntra: 'myntra:write',
  ajio: 'ajio:write',
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

async function notFound() {
  const t = await getTranslations('admin.core')
  return NextResponse.json({ error: t('api.common.notFound') }, { status: 404 })
}

async function writer(request: NextRequest, channel: StandardChannel) {
  const admin = await channelAdmin(request, CHANNEL_INFO[channel].readScope, CHANNEL_INFO[channel].label)
  if (admin instanceof NextResponse) return admin
  if (!hasScope(admin.role, admin.scopes, WRITE_SCOPE[channel])) {
    const t = await getTranslations('admin.core')
    return NextResponse.json({ error: t('api.common.forbidden') }, { status: 403 })
  }
  return admin
}

/** The rules (default), one product's conversion (?productId=), the catalogue's readiness (?readiness=1),
 * products to pick (?search=) or, on Amazon, product types (?productTypes=). */
export async function GET(request: NextRequest, { params }: { params: Promise<{ channel: string }> }) {
  const { channel } = await params
  if (!isStandardChannel(channel)) return notFound()
  const admin = await channelAdmin(request, CHANNEL_INFO[channel].readScope, CHANNEL_INFO[channel].label)
  if (admin instanceof NextResponse) return admin
  try {
    const q = request.nextUrl.searchParams
    const productId = q.get('productId')
    if (productId) {
      if (!UUID.test(productId)) return NextResponse.json({ error: 'productId is not valid' }, { status: 400 })
      const preview = await previewProduct(channel, productId)
      return preview ? NextResponse.json({ preview }) : notFound()
    }
    if (q.get('readiness') === '1') return NextResponse.json({ readiness: await channelReadiness(channel) })
    if (q.has('search')) return NextResponse.json({ products: await searchProducts(q.get('search') ?? '') })
    if (q.has('productTypes')) {
      if (channel !== 'amazon') return NextResponse.json({ productTypes: [] })
      return NextResponse.json({ productTypes: await searchAmazonProductTypes(q.get('productTypes') ?? '') })
    }
    return NextResponse.json(await conversionsPayload(channel))
  } catch (e) {
    return channelError(e)
  }
}

/** Creates or replaces a scope's rule ({ scope, categoryId?, productId?, mode?, channelCategory?, settings? }). */
export async function PUT(request: NextRequest, { params }: { params: Promise<{ channel: string }> }) {
  const { channel } = await params
  if (!isStandardChannel(channel)) return notFound()
  const admin = await writer(request, channel)
  if (admin instanceof NextResponse) return admin
  const body = (await request.json().catch(() => ({}))) as Partial<RuleInput>
  if (body.scope !== 'channel' && body.scope !== 'category' && body.scope !== 'product') return NextResponse.json({ error: 'scope must be channel, category or product' }, { status: 400 })
  for (const id of [body.categoryId, body.productId]) if (id != null && (typeof id !== 'string' || !UUID.test(id))) return NextResponse.json({ error: 'The id is not valid' }, { status: 400 })
  const input = body as RuleInput
  const out = await runChange(
    {
      channel,
      action: 'conversion_rule',
      entityType: input.scope,
      entityId: input.categoryId ?? input.productId ?? null,
      summary: `${CHANNEL_INFO[channel].label} conversion for the ${input.scope === 'channel' ? 'whole catalogue' : input.scope}: ${input.mode ?? 'inherited'}`,
      after: { mode: input.mode ?? null, channelCategory: input.channelCategory ?? null, settings: input.settings ?? {} },
      apply: () => saveRule(channel, input, admin.email ?? null),
    },
    actorOf(admin),
    false
  )
  if (!out.ok) return NextResponse.json({ error: out.problems.join(' ') || 'Could not save', problems: out.problems }, { status: 400 })
  return NextResponse.json({ ok: true, rule: out.result })
}

/** Removes a rule (?id=); the scope falls back to the one above it. */
export async function DELETE(request: NextRequest, { params }: { params: Promise<{ channel: string }> }) {
  const { channel } = await params
  if (!isStandardChannel(channel)) return notFound()
  const admin = await writer(request, channel)
  if (admin instanceof NextResponse) return admin
  const id = request.nextUrl.searchParams.get('id') ?? ''
  if (!UUID.test(id)) return NextResponse.json({ error: 'id is not valid' }, { status: 400 })
  const out = await runChange(
    {
      channel,
      action: 'conversion_rule_removed',
      entityType: 'conversion_rule',
      entityId: id,
      summary: `${CHANNEL_INFO[channel].label} conversion rule removed`,
      apply: async () => {
        if (!(await deleteRule(channel, id))) throw new Error('That rule is already gone.')
        return true
      },
    },
    actorOf(admin),
    false
  )
  if (!out.ok) return NextResponse.json({ error: out.problems.join(' ') || 'Could not remove', problems: out.problems }, { status: 400 })
  return NextResponse.json({ ok: true })
}
