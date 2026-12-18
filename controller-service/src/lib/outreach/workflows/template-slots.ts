import { planSlots, type WaBlocks } from '@jeffi/api-contracts/src/whatsapp-rules'
import { outreachPool } from '../db'
import type { TemplateSlots } from './message-checks'

// The values the platform's standard templates take, read from the shared template tables (the server's side of
// message-checks.ts; the editor gets them from the options route).

const PLATFORM_TENANT = '00000000-0000-0000-0000-000000000000'

// messaging-service fills these itself (send.ts), so a step never has to.
const AUTO_FILLED = new Set(['store_name', 'brand_name', 'store_email', 'store_phone', 'store_web', 'current_year', 'date', 'customer_first_name', 'customer_name', 'customer_last_name'])

/** A template body's values: WhatsApp's own {{n}}, its header media and link button (the send fails without them), an SMS body's {{names}}. */
export function slotsOf(channel: string, body: string, blocks: WaBlocks | null): string[] {
  if (channel === 'whatsapp') {
    const plan = planSlots(body, blocks, blocks?.variables ?? {})
    return [...plan.bodySlots, ...(plan.media ? ['header'] : []), ...(plan.links.some(Boolean) ? ['button'] : [])]
  }
  const names = [...body.matchAll(/\{\{\s*([A-Za-z_][A-Za-z0-9_]*)\s*\}\}/g)].map(m => m[1])
  return [...new Set(names)].filter(n => !AUTO_FILLED.has(n))
}

let cached: { at: number; slots: TemplateSlots } | null = null
const TTL_MS = 30_000

/** Every live standard template's values, or undefined when they cannot be read (the check is then skipped). */
export async function templateSlots(): Promise<TemplateSlots | undefined> {
  if (cached && Date.now() - cached.at < TTL_MS) return cached.slots
  try {
    const r = await outreachPool().query(
      `SELECT t.channel, f.slug, ver.body, ver.blocks
         FROM template t JOIN template_family f ON f.id = t.family_id
         JOIN template_variant v ON v.id = t.current_variant_id JOIN template_version ver ON ver.id = v.current_version_id
        WHERE t.channel IN ('whatsapp', 'sms') AND f.tenant_id = $1 AND f.space = 'store' AND NOT f.flagship_only AND t.status <> 'archived'`,
      [PLATFORM_TENANT]
    )
    const out: TemplateSlots = { whatsapp: {}, sms: {} }
    for (const row of r.rows as { channel: 'whatsapp' | 'sms'; slug: string; body: string | null; blocks: WaBlocks | null }[]) {
      out[row.channel][row.slug] = slotsOf(row.channel, row.body ?? '', row.blocks)
    }
    cached = { at: Date.now(), slots: out }
    return out
  } catch {
    return undefined
  }
}
