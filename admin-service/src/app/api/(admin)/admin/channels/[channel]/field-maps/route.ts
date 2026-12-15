import { NextRequest, NextResponse } from 'next/server'
import { getTranslations } from 'next-intl/server'
import { CHANNEL_INFO } from '@/lib/channels/types'
import { hasScope } from '@/lib/auth/scopes'
import { channelAdmin, actorOf, channelError } from '@/lib/channels/route'
import { runChange } from '@/lib/channels/change-log'
import { fieldMapScreen } from '@/lib/channel-standard/field-maps/screen'
import { deleteMapRow, readRowInput, saveMapRow } from '@/lib/channel-standard/field-maps/store'
import { saveTemplateMapping, validMapping } from '@/lib/marketplace/catalog-export'
import { isMarketplaceChannel } from '@/lib/marketplace/types'
import { isStandardChannel, type StandardChannel } from '@/lib/channel-standard/types'

export const dynamic = 'force-dynamic'

// The field map: where each marketplace field takes its value, per marketplace category (Amazon product type,
// Flipkart / Myntra / AJIO template category) and optionally per one of our categories.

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

/** The marketplace categories, and for ?channelCategory= its fields, the store's rows, defaults and suggestions;
 * ?productId= adds what each field would get for that product. */
export async function GET(request: NextRequest, { params }: { params: Promise<{ channel: string }> }) {
  const { channel } = await params
  if (!isStandardChannel(channel)) return notFound()
  const admin = await channelAdmin(request, CHANNEL_INFO[channel].readScope, CHANNEL_INFO[channel].label)
  if (admin instanceof NextResponse) return admin
  const q = request.nextUrl.searchParams
  const productId = q.get('productId')
  if (productId && !UUID.test(productId)) return NextResponse.json({ error: 'productId is not valid' }, { status: 400 })
  const channelCategory = (q.get('channelCategory') ?? '').trim().slice(0, 120) || null
  try {
    return NextResponse.json(await fieldMapScreen(channel, { channelCategory, productId }))
  } catch (e) {
    return channelError(e)
  }
}

/** Adds a template category from a blank portal template already read through the export's ?action=inspect
 * ({ category, mapping }: the sheet, header row and the suggested columns, with headers / required kept). */
export async function POST(request: NextRequest, { params }: { params: Promise<{ channel: string }> }) {
  const { channel } = await params
  if (!isStandardChannel(channel) || !isMarketplaceChannel(channel)) return notFound()
  const admin = await writer(request, channel)
  if (admin instanceof NextResponse) return admin
  const body = await request.json().catch(() => ({}))
  const category = typeof body?.category === 'string' ? body.category.trim().slice(0, 100) : ''
  if (!category) return NextResponse.json({ error: 'Name the category this template is for.' }, { status: 400 })
  if (!validMapping(body?.mapping)) return NextResponse.json({ error: 'The column mapping is not valid.' }, { status: 400 })
  const mapping = body.mapping
  const out = await runChange(
    {
      channel,
      action: 'field_map_template',
      entityType: 'field_map',
      entityId: null,
      summary: `${CHANNEL_INFO[channel].label} ${category}: added from the blank template`.slice(0, 300),
      after: { category, sheet: mapping.sheet, columns: mapping.headers?.length ?? Object.keys(mapping.columns).length },
      apply: async () => {
        await saveTemplateMapping(channel, category, mapping)
        return true
      },
    },
    actorOf(admin),
    false
  )
  if (!out.ok) return NextResponse.json({ error: out.problems.join(' ') || 'Could not save', problems: out.problems }, { status: 400 })
  return NextResponse.json({ ok: true, category })
}

/** Saves one field's row ({ channelCategory, categoryId?, field, sources, fixed?, translations? }). */
export async function PUT(request: NextRequest, { params }: { params: Promise<{ channel: string }> }) {
  const { channel } = await params
  if (!isStandardChannel(channel)) return notFound()
  const admin = await writer(request, channel)
  if (admin instanceof NextResponse) return admin
  const parsed = readRowInput(await request.json().catch(() => ({})))
  if ('error' in parsed) return NextResponse.json({ error: parsed.error }, { status: 400 })
  const row = parsed.row
  const out = await runChange(
    {
      channel,
      action: 'field_map',
      entityType: 'field_map',
      entityId: row.categoryId,
      summary: `${CHANNEL_INFO[channel].label} ${row.channelCategory}: ${row.field} from ${[...row.sources, ...(row.fixed ? [`"${row.fixed}"`] : [])].join(' > ')}`.slice(0, 300),
      after: { channelCategory: row.channelCategory, field: row.field, sources: row.sources, fixed: row.fixed, translations: row.translations },
      apply: () => saveMapRow(channel, row, admin.email ?? null),
    },
    actorOf(admin),
    false
  )
  if (!out.ok) return NextResponse.json({ error: out.problems.join(' ') || 'Could not save', problems: out.problems }, { status: 400 })
  return NextResponse.json({ ok: true, row: out.result })
}

/** Removes a field's row (?channelCategory=&field=&categoryId=); the field falls back to the default. */
export async function DELETE(request: NextRequest, { params }: { params: Promise<{ channel: string }> }) {
  const { channel } = await params
  if (!isStandardChannel(channel)) return notFound()
  const admin = await writer(request, channel)
  if (admin instanceof NextResponse) return admin
  const q = request.nextUrl.searchParams
  const channelCategory = (q.get('channelCategory') ?? '').trim()
  const field = (q.get('field') ?? '').trim()
  const categoryId = q.get('categoryId') || null
  if (!channelCategory || !field) return NextResponse.json({ error: 'channelCategory and field are needed' }, { status: 400 })
  if (categoryId && !UUID.test(categoryId)) return NextResponse.json({ error: 'categoryId is not valid' }, { status: 400 })
  const out = await runChange(
    {
      channel,
      action: 'field_map_removed',
      entityType: 'field_map',
      entityId: categoryId,
      summary: `${CHANNEL_INFO[channel].label} ${channelCategory}: ${field} back to the default`.slice(0, 300),
      apply: async () => {
        if (!(await deleteMapRow(channel, { channelCategory, categoryId, field }))) throw new Error('That mapping is already gone.')
        return true
      },
    },
    actorOf(admin),
    false
  )
  if (!out.ok) return NextResponse.json({ error: out.problems.join(' ') || 'Could not remove', problems: out.problems }, { status: 400 })
  return NextResponse.json({ ok: true })
}
