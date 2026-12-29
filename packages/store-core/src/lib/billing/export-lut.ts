import { lutHolds, type LetterOfUndertaking } from '@jeffi/gst'
import { controlPlanePool } from '@/lib/tenant-registry'

// The platform's letter of undertaking for its export invoices, a platform_infra row the founder keeps in Console →
// Pricing → Countries. Read here for the console and for the invoices, so both agree on whether one holds today.
export const LUT_SETTING = 'export_lut'

/** The stored value as a letter, or null. */
export function lutOf(raw: string | null | undefined): LetterOfUndertaking | null {
  let v: unknown = null
  try {
    v = raw ? JSON.parse(raw) : null
  } catch {
    return null
  }
  const l = v as { number?: unknown; year?: unknown } | null
  return l && typeof l === 'object' && typeof l.number === 'string' ? { number: l.number, year: typeof l.year === 'string' ? l.year : null } : null
}

/** The platform's letter, as the console holds it. */
export async function exportLut(): Promise<LetterOfUndertaking | null> {
  const raw = await controlPlanePool()
    .query<{ value: string | null }>('SELECT value FROM platform_infra WHERE key = $1', [LUT_SETTING])
    .then(r => r.rows[0]?.value ?? null)
    .catch(() => null)
  return lutOf(raw)
}

/** The letter an invoice of `day` (YYYY-MM-DD) is issued under, or null: none holds that day, so none is issued abroad. */
export async function lutFor(day: string): Promise<string | null> {
  const lut = await exportLut()
  return lut && lutHolds(lut, day) ? lut.number!.trim() : null
}
