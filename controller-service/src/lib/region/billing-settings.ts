import 'server-only'
import { BILLED_CURRENCIES, RUPEE, providerFor } from '@jeffi/pricing'
import { indiaDay, lutYearOf, type LetterOfUndertaking } from '@jeffi/gst'
import { controlPlanePool } from '@/lib/tenant-registry'
import { LUT_SETTING, exportLut, exportLuts, lutFor } from '@/lib/billing/export-lut'
import { controllerAudit } from '@/lib/controller-auth/audit'
import type { Actor } from './country-prices'

// Two settings of Console → Pricing → Countries that only the founder changes (country-prices-access): the currencies the
// platform's bills may be charged in (rupees always), and the letters of undertaking its export invoices are issued under,
// one per financial year. Both are platform_infra rows; without one, rupees only and no invoice abroad.
export const BILLED_SETTING = 'billed_currencies'
export { LUT_SETTING, exportLut, exportLuts, lutFor, indiaDay }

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

/** Saves the letter of one financial year, the other years' kept (empty number = none: that year's invoices abroad wait). */
export async function saveExportLut(lut: { number: string; year: string }, actor: Actor, request?: Request | null): Promise<LetterOfUndertaking | null> {
  const number = lut.number.trim().toUpperCase()
  const year = lut.year.trim()
  const letters = await exportLuts()
  if (number) letters[year] = number
  else delete letters[year]
  await write(LUT_SETTING, JSON.stringify({ letters }))
  const next = number ? { number, year } : null
  await controllerAudit({
    actorId: actor.id, actorEmail: actor.email, action: 'export_lut', entityType: 'platform_setting', entityId: LUT_SETTING,
    summary: next ? `Export invoices of ${year} under LUT ${number}` : `No LUT for ${year}: its export invoices wait`, metadata: { year, lut: next, letters }, request: request ?? null,
  })
  return next
}

/** This financial year, as a letter names it. */
export const lutYearNow = (now = new Date()): string => lutYearOf(indiaDay(now))
