import { query, queryOne } from '@/lib/shared/db'
import type { PackingSettings } from './types'

const KEY = 'packing_station'
export const DEFAULT_SETTINGS: PackingSettings = {
  requireSealedPhoto: false,
  requireWeight: true,
  requireBox: true,
  scanEachUnit: false,
  autoBookOnSeal: false,
  autoPrintLabel: false,
  weightTolerancePct: 15,
}

const BOOLS = ['requireSealedPhoto', 'requireWeight', 'requireBox', 'scanEachUnit', 'autoBookOnSeal', 'autoPrintLabel'] as const

/** Keeps only known keys of the right type; anything else falls back to the default. */
export function normalizeSettings(raw: unknown, base: PackingSettings = DEFAULT_SETTINGS): PackingSettings {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>
  const out = { ...base }
  for (const k of BOOLS) if (typeof r[k] === 'boolean') out[k] = r[k] as boolean
  const tol = Number(r.weightTolerancePct)
  if (Number.isFinite(tol) && tol >= 0 && tol <= 100) out.weightTolerancePct = tol
  return out
}

export async function getPackingSettings(): Promise<PackingSettings> {
  const row = await queryOne<{ value: unknown }>(`SELECT value FROM site_settings WHERE key = $1`, [KEY])
  let v: unknown = row?.value
  if (typeof v === 'string') {
    try {
      v = JSON.parse(v)
    } catch {
      v = null
    }
  }
  return normalizeSettings(v)
}

export async function savePackingSettings(patch: unknown): Promise<PackingSettings> {
  const next = normalizeSettings(patch, await getPackingSettings())
  await query(
    `INSERT INTO site_settings (key, value, updated_at) VALUES ($1, $2, NOW())
     ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = NOW()`,
    [KEY, JSON.stringify(next)]
  )
  return next
}
