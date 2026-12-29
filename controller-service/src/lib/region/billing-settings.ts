import 'server-only'
import { BILLED_CURRENCIES, RUPEE, providerFor } from '@jeffi/pricing'
import { lutHolds, lutYearOf, type LetterOfUndertaking } from '@jeffi/gst'
import { controlPlanePool } from '@/lib/tenant-registry'
import { controllerAudit } from '@/lib/controller-auth/audit'
import type { Actor } from './country-prices'

// Two settings of Console → Pricing → Countries that only the founder changes (country-prices-access): the currencies the
// platform's bills may be charged in (rupees always), and the letter of undertaking its export invoices are issued under.
// Both are platform_infra rows; without one, rupees only and no invoice abroad.
export const BILLED_SETTING = 'billed_currencies'
export const LUT_SETTING = 'export_lut'

const read = (key: string) =>
  controlPlanePool()
    .query<{ value: string | null }>('SELECT value FROM platform_infra WHERE key = $1', [key])
    .then(r => r.rows[0]?.value ?? null)
    .catch(() => null)

const write = (key: string, value: string) =>
  controlPlanePool().query(
    `INSERT INTO platform_infra (key, value) VALUES ($1, $2) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now()`,
    [key, value]
  )

const json = (raw: string | null): unknown => {
  try {
    return raw ? JSON.parse(raw) : null
  } catch {
    return null
  }
}

/** Rupees, then each code a provider can charge, once. */
export function cleanCurrencies(list: readonly unknown[]): string[] {
  const codes = list.filter((c): c is string => typeof c === 'string').map(c => c.trim().toUpperCase())
  return [RUPEE, ...new Set(codes.filter(c => c !== RUPEE && /^[A-Z]{3}$/.test(c) && !!providerFor(c)))]
}

/** The currencies billing may charge in: the console's setting, else the code's (rupees only). */
export async function billedCurrencies(): Promise<string[]> {
  const v = json(await read(BILLED_SETTING))
  return cleanCurrencies(Array.isArray(v) ? v : [...BILLED_CURRENCIES])
}

export async function saveBilledCurrencies(list: readonly string[], actor: Actor, request?: Request | null): Promise<string[]> {
  const before = await billedCurrencies()
  const after = cleanCurrencies(list)
  await write(BILLED_SETTING, JSON.stringify(after))
  await controllerAudit({
    actorId: actor.id, actorEmail: actor.email, action: 'billed_currencies', entityType: 'platform_setting', entityId: BILLED_SETTING,
    summary: `Bills may be charged in ${after.join(', ')}`, metadata: { before, after }, request: request ?? null,
  })
  return after
}

/** The platform's letter of undertaking, as the console holds it. */
export async function exportLut(): Promise<LetterOfUndertaking | null> {
  const v = json(await read(LUT_SETTING)) as LetterOfUndertaking | null
  return v && typeof v === 'object' && typeof v.number === 'string' ? { number: v.number, year: typeof v.year === 'string' ? v.year : null } : null
}

/** Saves the letter (empty number = none: invoices abroad stop). */
export async function saveExportLut(lut: { number: string; year: string }, actor: Actor, request?: Request | null): Promise<LetterOfUndertaking | null> {
  const number = lut.number.trim().toUpperCase()
  const next = number ? { number, year: lut.year.trim() } : null
  await write(LUT_SETTING, JSON.stringify(next))
  await controllerAudit({
    actorId: actor.id, actorEmail: actor.email, action: 'export_lut', entityType: 'platform_setting', entityId: LUT_SETTING,
    summary: next ? `Export invoices under LUT ${next.number} (${next.year})` : 'Export invoices stopped: no LUT', metadata: { lut: next }, request: request ?? null,
  })
  return next
}

/** The letter an invoice of `day` (YYYY-MM-DD) is issued under, or null: none holds that day, so none is issued abroad. */
export async function lutFor(day: string): Promise<string | null> {
  const lut = await exportLut()
  return lut && lutHolds(lut, day) ? lut.number!.trim() : null
}

/** The day in India (YYYY-MM-DD): the day an invoice is dated and the letter's year is read. */
export const indiaDay = (now = new Date()): string => new Date(now.getTime() + 330 * 60_000).toISOString().slice(0, 10)

/** This financial year, as a letter names it. */
export const lutYearNow = (now = new Date()): string => lutYearOf(indiaDay(now))
