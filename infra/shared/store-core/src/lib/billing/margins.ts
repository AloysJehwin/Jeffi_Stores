import { controlPlanePool } from '@/lib/tenant-registry'

// The platform's margins on AI and shipping (controller › Pricing): what a tenant pays is our cost × (1 + pct / 100),
// Jeffi Stores included. Control-plane platform_infra 'ai_pricing' / 'shipping_pricing' = {"marginPct": n}; cached a
// minute, defaults until the first read. Messaging's margin lives on its pricing sheet (@jeffi/pricing).

export type MarginKind = 'ai' | 'shipping'

export const DEFAULT_MARGIN_PCT: Record<MarginKind, number> = { ai: 200, shipping: 40 }
const KEY: Record<MarginKind, string> = { ai: 'ai_pricing', shipping: 'shipping_pricing' }
const TTL_MS = 60_000

const pcts: Record<MarginKind, number> = { ...DEFAULT_MARGIN_PCT }
let loadedAt = 0

const valid = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= 1000

export async function loadMargins(force = false): Promise<Record<MarginKind, number>> {
  if (!force && Date.now() - loadedAt < TTL_MS) return { ...pcts }
  try {
    const r = await controlPlanePool().query<{ key: string; value: string | null }>(
      `SELECT key, value FROM platform_infra WHERE key = ANY($1::text[])`,
      [Object.values(KEY)]
    )
    for (const kind of Object.keys(KEY) as MarginKind[]) {
      const row = r.rows.find(x => x.key === KEY[kind])
      let pct: unknown
      try {
        pct = row?.value ? JSON.parse(row.value)?.marginPct : undefined
      } catch {
        pct = undefined
      }
      pcts[kind] = valid(pct) ? pct : DEFAULT_MARGIN_PCT[kind]
    }
    loadedAt = Date.now()
  } catch {
    // control plane unreachable: keep the last values (or the defaults); retried on the next call
  }
  return { ...pcts }
}

/** The last loaded margin, as a multiplier on cost (3 for 200%). */
export function marginFactor(kind: MarginKind): number {
  return 1 + pcts[kind] / 100
}

/** Cost plus the loaded margin, to 4 decimals. */
export function withPlatformMargin(kind: MarginKind, costInr: number): number {
  return Math.round(costInr * marginFactor(kind) * 10000) / 10000
}

/** Saves a margin. The AI price list's price_inr follows (cost_inr × the new factor), so quotes match the charge. */
export async function saveMargin(kind: MarginKind, pct: number): Promise<number> {
  if (!valid(pct)) throw new Error('marginPct must be a number from 0 to 1000')
  const pool = controlPlanePool()
  await pool.query(
    `INSERT INTO platform_infra (key, value) VALUES ($1, $2)
     ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now()`,
    [KEY[kind], JSON.stringify({ marginPct: pct })]
  )
  pcts[kind] = pct
  loadedAt = Date.now()
  if (kind === 'ai') {
    await pool.query(`UPDATE ai_price_list SET price_inr = round(cost_inr * $1::numeric, 4), updated_at = now()`, [marginFactor('ai')])
  }
  return pct
}

/** Test hook. */
export function __resetMargins(): void {
  Object.assign(pcts, DEFAULT_MARGIN_PCT)
  loadedAt = 0
}
