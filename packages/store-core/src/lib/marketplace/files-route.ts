import { NextRequest, NextResponse } from 'next/server'
import type { AdminJWTPayload } from '@/lib/auth/jwt'
import { actorOf, channelError } from '@/lib/channels/route'
import { runChange } from '@/lib/channels/change-log'
import { readSetting, writeSettings } from '@/lib/google-ads/notify'
import { resolveMarketplaceCreds } from '@/lib/integrations/resolve'
import { queryMany, queryOne } from '@/lib/shared/db'
import { marketplaceKit, type ChannelFileKind } from './registry'
import { CHANNEL_LABEL, type MarketplaceChannel } from './types'

// /api/admin/marketplaces/[channel]/files/[kind]: a file the seller brings from the marketplace's portal, as the
// channel's kit describes it. Without commit=1 it shows the columns, the map (saved, else suggested) and what would
// happen; with it a file in is imported and a file out comes back filled. The map is kept per channel and kind.

const MAX_UPLOAD_BYTES = 15 * 1024 * 1024
const bad = (error: string, status = 400) => NextResponse.json({ error }, { status })
const settingKey = (channel: string, kind: string) => `${channel}_file_mapping_${kind}`
type Mapping = Record<string, string | null | undefined>

function parseMapping(raw: unknown): Mapping | null {
  if (typeof raw !== 'string' || !raw) return null
  try {
    const v = JSON.parse(raw)
    return v && typeof v === 'object' && !Array.isArray(v) ? (v as Mapping) : null
  } catch {
    return null
  }
}

async function savedMapping(channel: string, kind: string, def: ChannelFileKind, headers: string[]): Promise<Mapping | null> {
  const saved = parseMapping(await readSetting(settingKey(channel, kind)))
  if (!saved) return null
  const kept = Object.fromEntries(Object.entries(saved).filter(([, h]) => h && headers.includes(h)))
  return def.problems(kept, headers).length ? null : kept
}

/** The kinds of file a channel takes, with their columns, and how many orders were left out after the way of connecting changed. */
export async function channelFilesGet(channel: MarketplaceChannel): Promise<NextResponse> {
  const files = marketplaceKit(channel)?.files ?? {}
  const { LEFT_OUT_BEFORE_SWITCH } = await import('./ingest')
  const left = await queryOne<{ n: number }>(
    `SELECT count(DISTINCT external_order_id)::int AS n FROM marketplace_webhook_events WHERE channel = $1 AND status = 'ignored' AND last_error = $2`,
    [channel, LEFT_OUT_BEFORE_SWITCH]
  )
  return NextResponse.json({ kinds: Object.entries(files).map(([kind, f]) => ({ kind, direction: f.direction, fields: f.fields })), leftOut: left?.n ?? 0 })
}

export async function channelFilePost(request: NextRequest, channel: MarketplaceChannel, kind: string, admin: AdminJWTPayload): Promise<NextResponse> {
  const files = marketplaceKit(channel)?.files ?? {}
  const def = Object.hasOwn(files, kind) ? files[kind] : undefined
  if (!def) return bad('Not found', 404)
  try {
    let form: FormData
    try {
      form = await request.formData()
    } catch {
      return bad('Send the file as a form upload.')
    }
    const file = form.get('file')
    if (!(file instanceof File) || !file.size) return bad('Choose the file.')
    if (file.size > MAX_UPLOAD_BYTES) return bad('The file is larger than 15 MB.', 413)
    const creds = await resolveMarketplaceCreds(channel)
    if (!creds) return bad(`Connect ${CHANNEL_LABEL[channel]} first.`, 409)
    const buf = Buffer.from(await file.arrayBuffer())
    const info = await def.inspect(buf)
    const mapping = parseMapping(form.get('mapping')) ?? (await savedMapping(channel, kind, def, info.headers)) ?? def.suggest(info.headers)
    const problems = def.fields.length ? def.problems(mapping, info.headers) : []
    const input = { buf, mapping, creds, filename: file.name }

    if (form.get('commit') !== '1') {
      const preview = problems.length ? { ready: 0, errors: [] } : await def.run({ ...input, commit: false })
      return NextResponse.json({ kind, direction: def.direction, fields: def.fields, mapping, problems, ...info, ...('file' in preview ? {} : { ...preview, errors: preview.errors.slice(0, 20) }) })
    }
    if (problems.length) return bad(problems.join(' '))
    const remember = () => (def.fields.length ? writeSettings({ [settingKey(channel, kind)]: JSON.stringify(mapping) }) : Promise.resolve())

    // A file out changes nothing here: it is filled and handed back.
    if (def.direction === 'out') {
      const out = await def.run({ ...input, commit: true })
      if (!('file' in out)) return bad(out.errors[0] ?? 'Nothing to fill.')
      await remember()
      return new NextResponse(new Uint8Array(out.file), {
        headers: {
          'content-type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
          'content-disposition': `attachment; filename="${out.filename}"`,
          'cache-control': 'no-store',
          'x-file-counts': JSON.stringify(out.counts),
        },
      })
    }
    const outcome = await runChange(
      {
        channel,
        action: `files.${kind}`,
        entityType: 'file',
        summary: `Read the ${CHANNEL_LABEL[channel]} file ${file.name} (${kind.replace(/_/g, ' ')})`,
        apply: async () => {
          const r = await def.run({ ...input, commit: true })
          await remember()
          return r
        },
      },
      actorOf(admin),
      false
    )
    if (!outcome.ok) return bad(outcome.problems.join(' ') || 'The file was rejected')
    const r = outcome.result
    return NextResponse.json({ ok: true, ...(r && !('file' in r) ? { ready: r.ready, errors: r.errors.slice(0, 20), ...r.summary } : {}) })
  } catch (e) {
    return channelError(e)
  }
}

/** Each listing's state on the marketplace, with a sentence of what to do. */
export async function listingStatesGet(channel: MarketplaceChannel): Promise<NextResponse> {
  const kit = marketplaceKit(channel)
  if (!kit?.listingStates) return bad(`${CHANNEL_LABEL[channel]} gives no listing state.`, 404)
  try {
    const creds = await resolveMarketplaceCreds(channel)
    if (!creds) return bad(`Connect ${CHANNEL_LABEL[channel]} first.`, 409)
    const listings = await queryMany<{ product_id: string; name: string; sku: string }>(
      `SELECT l.product_id::text, p.name, COALESCE(NULLIF(l.marketplace_sku, ''), l.our_sku) AS sku
         FROM marketplace_listings l JOIN products p ON p.id = l.product_id
        WHERE l.channel = $1 AND COALESCE(NULLIF(l.marketplace_sku, ''), l.our_sku) IS NOT NULL
        ORDER BY p.name LIMIT 500`,
      [channel]
    )
    if (!listings.length) return NextResponse.json({ listings: [] })
    const states = new Map((await kit.listingStates(creds, listings.map(l => l.sku))).map(s => [s.sku.toLowerCase(), s]))
    return NextResponse.json({
      listings: listings.map(l => {
        const s = states.get(l.sku.toLowerCase())
        return { productId: l.product_id, name: l.name, sku: l.sku, state: s?.state ?? 'unknown', sentence: s?.sentence ?? '' }
      }),
    })
  } catch (e) {
    return channelError(e)
  }
}
