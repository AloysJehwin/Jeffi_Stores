import 'server-only'
// seam: round 1's provider layer (lib/shipping/providers getProvider) replaces these calls
import { query, queryMany, queryOne } from '@/lib/shared/db'
import { billingTenantId } from '@/lib/tenancy/tenant-context'
import { resolveDelhiveryToken } from '@/lib/integrations/resolve'
import {
  createDelhiveryPickupLocation,
  deactivateDelhiveryPickupLocation,
  setDefaultPickupLocation,
} from '@/lib/shipping/delhivery'
import type { ProviderId, ProviderLocation, Warehouse } from './types'

// The only module that talks to a delivery provider about pickup locations and pickups.

export type ProviderResult = { ok: boolean; error?: string }
const NOT_CONNECTED: ProviderResult = { ok: false, error: 'not connected' }
const DELHIVERY_PICKUP_URL = 'https://track.delhivery.com/fm/request/new/'
const DELHIVERY_TRACK_URL = 'https://track.delhivery.com/api/v1/packages/json/'

export async function connectedProviders(): Promise<ProviderId[]> {
  const out: ProviderId[] = []
  const token = await resolveDelhiveryToken(await billingTenantId().catch(() => undefined)).catch(() => null)
  if (token) out.push('delhivery')
  return out
}

async function loadWarehouse(id: string): Promise<Warehouse | null> {
  return queryOne<Warehouse>(`SELECT * FROM warehouses WHERE id = $1`, [id])
}

async function upsertRow(
  warehouseId: string,
  provider: ProviderId,
  patch: { status: ProviderLocation['status']; remote_name?: string | null; error?: string | null }
) {
  await query(
    `INSERT INTO warehouse_provider_locations (warehouse_id, provider, remote_name, status, last_error, attempts, synced_at)
     VALUES ($1, $2, $3, $4, $5, 1, CASE WHEN $4 = 'synced' THEN NOW() END)
     ON CONFLICT (warehouse_id, provider) DO UPDATE SET
       remote_name = COALESCE(warehouse_provider_locations.remote_name, EXCLUDED.remote_name),
       status = EXCLUDED.status, last_error = EXCLUDED.last_error,
       attempts = warehouse_provider_locations.attempts + 1,
       synced_at = CASE WHEN EXCLUDED.status = 'synced' THEN NOW() ELSE warehouse_provider_locations.synced_at END,
       updated_at = NOW()`,
    [warehouseId, provider, patch.remote_name ?? null, patch.status, patch.error ?? null]
  )
}

async function remoteRow(warehouseId: string, provider: ProviderId) {
  return queryOne<{ remote_name: string | null; status: string }>(
    `SELECT remote_name, status FROM warehouse_provider_locations WHERE warehouse_id = $1 AND provider = $2`,
    [warehouseId, provider]
  )
}

async function pushLocation(w: Warehouse, provider: ProviderId): Promise<ProviderResult & { remoteName?: string }> {
  if (provider !== 'delhivery') return NOT_CONNECTED
  if (!(await connectedProviders()).includes('delhivery')) return NOT_CONNECTED
  if (!w.phone || !w.pincode || !w.address) return { ok: false, error: 'Address, phone and pincode are needed to register the location' }
  // Delhivery cannot rename a location: once registered the same name is pushed again.
  const existing = await remoteRow(w.id, provider)
  const remoteName = existing?.remote_name || w.name
  const r = await createDelhiveryPickupLocation({
    name: remoteName,
    phone: w.phone,
    pincode: w.pincode,
    address: [w.address, w.address_line2].filter(Boolean).join(', '),
    registeredName: w.name,
    email: w.email ?? undefined,
    city: w.city ?? undefined,
    state: w.state ?? undefined,
    tenantId: await billingTenantId().catch(() => undefined),
  })
  return { ...r, remoteName }
}

/** Registers (or re-pushes) a warehouse at each connected provider and records the outcome. */
export async function syncWarehouseToProviders(warehouseId: string, opts: { providers?: ProviderId[] } = {}): Promise<ProviderLocation[]> {
  const w = await loadWarehouse(warehouseId)
  if (!w) return []
  const providers = opts.providers ?? (await connectedProviders())
  for (const p of providers) {
    try {
      const r = await pushLocation(w, p)
      await upsertRow(w.id, p, { status: r.ok ? 'synced' : 'failed', remote_name: r.remoteName, error: r.ok ? null : r.error ?? 'failed' })
    } catch (err) {
      await upsertRow(w.id, p, { status: 'failed', error: err instanceof Error ? err.message : String(err) }).catch(() => {})
    }
  }
  return queryMany<ProviderLocation>(`SELECT * FROM warehouse_provider_locations WHERE warehouse_id = $1 ORDER BY provider`, [warehouseId])
}

export async function deactivateWarehouseAtProviders(warehouseId: string): Promise<void> {
  const rows = await queryMany<{ provider: ProviderId; remote_name: string | null }>(
    `SELECT provider, remote_name FROM warehouse_provider_locations WHERE warehouse_id = $1`,
    [warehouseId]
  )
  for (const row of rows) {
    if (row.provider !== 'delhivery' || !row.remote_name) continue
    const r = await deactivateDelhiveryPickupLocation(row.remote_name, await billingTenantId().catch(() => undefined)).catch(
      (e: unknown) => ({ ok: false, error: e instanceof Error ? e.message : String(e) })
    )
    await query(
      `UPDATE warehouse_provider_locations SET status = $3, last_error = $4, attempts = attempts + 1, updated_at = NOW()
       WHERE warehouse_id = $1 AND provider = $2`,
      [warehouseId, row.provider, r.ok ? 'deactivated' : 'failed', r.ok ? null : r.error ?? 'failed']
    )
  }
}

export async function setDefaultAtProviders(warehouseId: string): Promise<ProviderResult> {
  const rows = await queryMany<{ provider: ProviderId; remote_name: string | null }>(
    `SELECT provider, remote_name FROM warehouse_provider_locations WHERE warehouse_id = $1 AND status = 'synced'`,
    [warehouseId]
  )
  let last: ProviderResult = { ok: true }
  for (const row of rows) {
    if (row.provider !== 'delhivery' || !row.remote_name) continue
    last = await setDefaultPickupLocation(row.remote_name, await billingTenantId().catch(() => undefined))
  }
  return last
}

/** The provider's name for a warehouse's pickup address, falling back to the default warehouse's. */
export async function pickupLocationFor(warehouseId: string | null, provider: ProviderId = 'delhivery'): Promise<string | null> {
  const lookup = (id: string | null) =>
    id
      ? queryOne<{ remote_name: string | null }>(
          `SELECT remote_name FROM warehouse_provider_locations WHERE warehouse_id = $1 AND provider = $2 AND status = 'synced'`,
          [id, provider]
        )
      : queryOne<{ remote_name: string | null }>(
          `SELECT p.remote_name FROM warehouse_provider_locations p JOIN warehouses w ON w.id = p.warehouse_id
           WHERE w.is_default AND w.is_active AND p.provider = $1 AND p.status = 'synced'`,
          [provider]
        )
  const own = warehouseId ? await lookup(warehouseId) : null
  if (own?.remote_name) return own.remote_name
  return (await lookup(null))?.remote_name ?? null
}

export async function pickupLocationForOrder(orderId: string, provider: ProviderId = 'delhivery'): Promise<string | null> {
  const o = await queryOne<{ warehouse_id: string | null }>(`SELECT warehouse_id FROM orders WHERE id = $1`, [orderId])
  return pickupLocationFor(o?.warehouse_id ?? null, provider)
}

export async function schedulePickupAtProvider(
  provider: ProviderId,
  p: { location: string; date: string; time?: string; packageCount: number }
): Promise<ProviderResult & { pickupId?: string | null; raw?: unknown }> {
  if (provider !== 'delhivery') return NOT_CONNECTED
  const token = await resolveDelhiveryToken(await billingTenantId().catch(() => undefined)).catch(() => null)
  if (!token) return NOT_CONNECTED
  const res = await fetch(DELHIVERY_PICKUP_URL, {
    method: 'POST',
    headers: { Authorization: `Token ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      pickup_time: p.time || '14:00:00',
      pickup_date: p.date,
      pickup_location: p.location,
      expected_package_count: p.packageCount,
    }),
    cache: 'no-store',
  })
  const data = (await res.json().catch(() => ({}))) as Record<string, unknown>
  if (!res.ok || data.error) return { ok: false, error: String(data.error || data.prepaid || 'Delhivery rejected the pickup request'), raw: data }
  return { ok: true, pickupId: (data.pickup_id as string | undefined) ?? null, raw: data }
}

/** Raw tracking status types per AWB (e.g. 'PU', 'IT'); empty when the provider cannot answer. */
export async function providerAwbStatuses(provider: ProviderId, awbs: string[]): Promise<Record<string, string> | null> {
  if (provider !== 'delhivery' || !awbs.length) return null
  const token = await resolveDelhiveryToken(await billingTenantId().catch(() => undefined)).catch(() => null)
  if (!token) return null
  const res = await fetch(`${DELHIVERY_TRACK_URL}?waybill=${awbs.join(',')}`, { headers: { Authorization: `Token ${token}` }, cache: 'no-store' })
  if (!res.ok) return null
  const data = (await res.json().catch(() => ({}))) as { ShipmentData?: { Shipment?: { AWB?: string; Status?: { StatusType?: string } } }[] }
  const out: Record<string, string> = {}
  for (const e of data.ShipmentData ?? []) {
    const s = e.Shipment
    if (s?.AWB) out[s.AWB] = String(s.Status?.StatusType ?? '').toUpperCase()
  }
  return out
}
