import { indiaDay, lutYearOf, type LetterOfUndertaking } from '@jeffi/gst'
import { controlPlanePool } from '@/lib/tenant-registry'

// The platform's letters of undertaking for its export invoices, one per financial year: a platform_infra row the founder
// keeps in Console → Pricing → Countries, {"letters": {"2026-27": "AD33…"}} (an older single {number, year} counts for
// its year). Read here for the console and for the invoices, so both agree on which letter a day falls under.
export const LUT_SETTING = 'export_lut'
const YEAR = /^\d{4}-\d{2}$/

/** The stored value as the letters by the financial year each was given for. */
export function lutsOf(raw: string | null | undefined): Record<string, string> {
  let v: unknown = null
  try {
    v = raw ? JSON.parse(raw) : null
  } catch {
    return {}
  }
  if (!v || typeof v !== 'object') return {}
  const o = v as { letters?: unknown; number?: unknown; year?: unknown }
  const pairs: [unknown, unknown][] = o.letters && typeof o.letters === 'object' ? Object.entries(o.letters) : [[o.year, o.number]]
  const out: Record<string, string> = {}
  for (const [year, number] of pairs) if (typeof year === 'string' && YEAR.test(year) && typeof number === 'string' && number.trim()) out[year] = number.trim()
  return out
}

/** Every letter the console holds, by financial year. */
export async function exportLuts(): Promise<Record<string, string>> {
  const raw = await controlPlanePool()
    .query<{ value: string | null }>('SELECT value FROM platform_infra WHERE key = $1', [LUT_SETTING])
    .then(r => r.rows[0]?.value ?? null)
    .catch(() => null)
  return lutsOf(raw)
}

/** The letter of the financial year `day` (YYYY-MM-DD, today in India by default) falls in, or null. */
export async function exportLut(day = indiaDay()): Promise<LetterOfUndertaking | null> {
  const year = lutYearOf(day)
  const number = (await exportLuts())[year]
  return number ? { number, year } : null
}

/** The letter an invoice names for a charge of `day`, that day's year's; null: none, so the invoice is held. */
export async function lutFor(day: string): Promise<string | null> {
  return (await exportLut(day))?.number ?? null
}
