import { usdInr } from '@jeffi/pricing'
import { loadUsdInr } from '@/lib/billing/fx'
import { mergeVoiceSettings } from '@/lib/providers/voice-settings'
import type { Queryable } from '@controller/lib/outreach/db'

// Fills outreach_calls.cost_paise with what the telephony provider billed for the call: Exotel (INR) or the Twilio
// test line (USD → INR at the live rate). Providers price a call some minutes after it ends, so only calls ended
// 10+ minutes ago are asked, and an unpriced one stays null for the next run.

export interface CallPriceResult {
  filled: number
  /** Asked but not priced yet (the provider has no price for it). */
  pending: number
  failed: { id: string; error: string }[]
  /** Providers whose credentials or settings are missing, with the reason. */
  skipped: string[]
}

interface CallRow {
  id: string
  provider: string
  provider_call_id: string
}

const CONCURRENCY = 4
const TIMEOUT_MS = 10_000
const FETCH = { redirect: 'manual', cache: 'no-store' } as const
const env = (name: string) => process.env[name]?.trim() || ''

/** A price as a finite number, or null for missing/empty/unparseable. */
function toNumber(v: unknown): number | null {
  if (typeof v === 'number') return Number.isFinite(v) ? v : null
  if (typeof v === 'string' && v.trim() !== '') {
    const n = Number(v)
    return Number.isFinite(n) ? n : null
  }
  return null
}

/** Exotel's call JSON → paise (Price is INR, a string or a number); null when it has no price yet. */
export function exotelPricePaise(json: unknown): number | null {
  const price = toNumber((json as { Call?: { Price?: unknown } } | null)?.Call?.Price)
  return price === null ? null : Math.round(Math.abs(price) * 100)
}

/** Twilio's call JSON → paise: price is a negative decimal string (null until priced), price_unit USD converted at `rate`. */
export function twilioPricePaise(json: unknown, rate: number): number | null {
  const j = json as { price?: unknown; price_unit?: unknown } | null
  const price = toNumber(j?.price)
  if (price === null) return null
  const unit = typeof j?.price_unit === 'string' ? j.price_unit.toUpperCase() : 'USD'
  if (unit === 'INR') return Math.round(Math.abs(price) * 100)
  if (unit !== 'USD') throw new Error(`Unsupported Twilio price unit ${unit}`)
  return Math.round(Math.abs(price) * rate * 100)
}

async function getJson(url: string, auth: string, who: string): Promise<unknown> {
  const r = await fetch(url, { headers: { authorization: `Basic ${Buffer.from(auth).toString('base64')}`, accept: 'application/json' }, ...FETCH, signal: AbortSignal.timeout(TIMEOUT_MS) })
  if (!r.ok) throw new Error(`${who} answered ${r.status}`)
  return r.json()
}

/** Runs `fn` over `items` with at most `limit` in flight. */
async function pooled<T>(items: T[], limit: number, fn: (item: T) => Promise<void>) {
  let next = 0
  await Promise.all(
    Array.from({ length: Math.min(limit, items.length) }, async () => {
      while (next < items.length) await fn(items[next++])
    })
  )
}

/** Asks the providers for the price of recent ended calls that have none and writes cost_paise. */
export async function fillCallPrices(pool: Queryable, opts: { limit?: number } = {}): Promise<CallPriceResult> {
  const out: CallPriceResult = { filled: 0, pending: 0, failed: [], skipped: [] }
  const rows: CallRow[] = (
    await pool.query(
      `SELECT id::text AS id, provider, provider_call_id FROM outreach_calls
        WHERE cost_paise IS NULL AND provider_call_id IS NOT NULL AND ended_at IS NOT NULL
          AND ended_at < now() - interval '10 minutes' AND ended_at > now() - interval '35 days'
        ORDER BY ended_at ASC LIMIT $1`,
      [opts.limit ?? 200]
    )
  ).rows
  if (!rows.length) return out

  const exotelRows = rows.filter(r => r.provider === 'exotel')
  const twilioRows = rows.filter(r => r.provider === 'twilio_test')
  const jobs: { row: CallRow; price: () => Promise<number | null> }[] = []

  if (exotelRows.length) {
    const key = env('EXOTEL_API_KEY')
    const token = env('EXOTEL_API_TOKEN')
    const s = await pool.query(`SELECT value FROM platform_provider_settings WHERE tenant_id IS NULL AND key = 'voice_config'`)
    const { accountSid, subdomain } = mergeVoiceSettings(s.rows[0]?.value).exotel
    if (!key || !token) out.skipped.push('exotel: EXOTEL_API_KEY and EXOTEL_API_TOKEN are not set')
    else if (!accountSid) out.skipped.push('exotel: the account SID is not set')
    else
      for (const row of exotelRows)
        jobs.push({
          row,
          price: async () =>
            exotelPricePaise(await getJson(`https://${subdomain}/v1/Accounts/${encodeURIComponent(accountSid)}/Calls/${encodeURIComponent(row.provider_call_id)}.json`, `${key}:${token}`, 'Exotel')),
        })
  }

  if (twilioRows.length) {
    const sid = env('TWILIO_ACCOUNT_SID')
    const token = env('TWILIO_AUTH_TOKEN')
    if (!sid || !token) out.skipped.push('twilio_test: TWILIO_ACCOUNT_SID and TWILIO_AUTH_TOKEN are not set')
    else {
      const rate = await loadUsdInr().then(f => f.rate, () => usdInr())
      for (const row of twilioRows)
        jobs.push({
          row,
          price: async () =>
            twilioPricePaise(await getJson(`https://api.twilio.com/2010-04-01/Accounts/${encodeURIComponent(sid)}/Calls/${encodeURIComponent(row.provider_call_id)}.json`, `${sid}:${token}`, 'Twilio'), rate),
        })
    }
  }

  await pooled(jobs, CONCURRENCY, async ({ row, price }) => {
    try {
      const paise = await price()
      if (paise === null) return void out.pending++
      const r = await pool.query(`UPDATE outreach_calls SET cost_paise = $2 WHERE id = $1 AND cost_paise IS NULL`, [row.id, paise])
      if (r.rowCount !== 0) out.filled++
    } catch (e) {
      out.failed.push({ id: row.id, error: e instanceof Error ? e.message : String(e) })
    }
  })
  return out
}
