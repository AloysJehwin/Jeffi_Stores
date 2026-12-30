import { query } from '@/lib/shared/db'
import { getBusinessValues, invalidateSiteControlsCache } from '@/lib/catalog/site-controls'
import { resolveDelhiveryToken } from '@/lib/integrations/resolve'
import { billingTenantId } from '@/lib/tenancy/tenant-context'
import { rankOf, type ShipmentStatus } from '@/lib/shipping/shipment-status'
import { resilientFetch } from '@jeffi/resilience'

/** A pg Pool or client. */
type Queryable = { query: (text: string, params?: any[]) => Promise<unknown> }

const DELHIVERY_EDIT_URL = 'https://track.delhivery.com/api/p/edit'
const DELHIVERY_CREATE_URL = 'https://track.delhivery.com/api/cmu/create.json'

export interface PincodeServiceability {
  serviceable: boolean
  pickup: boolean
  cod: boolean
  prepaid: boolean
  district?: string
  state?: string
  error?: string
  /** The store has no account to ask with: nothing is known about the pincode. */
  unconfigured?: boolean
}

/**
 * Delhivery pincode serviceability. Validates a pickup pincode at the point the owner types it,
 * rather than at provisioning where a bad one is only discovered long after they have left the
 * form — and where the step is skipped silently.
 *
 * Note this validates the PINCODE, not the address: a wrong house number still passes.
 * Never throws — an unreachable Delhivery must not block onboarding, so an error is reported
 * as "could not check" and the caller decides.
 */
export async function checkPincodeServiceability(pincode: string, tenantId?: string): Promise<PincodeServiceability> {
  const token = await resolveDelhiveryToken(tenantId).catch(() => '')
  const pin = String(pincode ?? '').replace(/\D/g, '')
  if (!/^\d{6}$/.test(pin))
    return { serviceable: false, pickup: false, cod: false, prepaid: false, error: 'A pincode is six digits.' }
  if (!token)
    return { serviceable: false, pickup: false, cod: false, prepaid: false, error: 'Delivery partner not configured.', unconfigured: true }

  try {
    const res = await resilientFetch('delhivery', `https://track.delhivery.com/c/api/pin-codes/json/?filter_codes=${pin}`, {
      headers: { Authorization: `Token ${token}`, Accept: 'application/json' },
      cache: 'no-store',
    })
    if (!res.ok)
      return {
        serviceable: false,
        pickup: false,
        cod: false,
        prepaid: false,
        error: `Could not check this pincode (${res.status}).`,
      }
    const data = await res.json().catch(() => null)
    const entry = data?.delivery_codes?.[0]?.postal_code
    if (!entry) return { serviceable: false, pickup: false, cod: false, prepaid: false }
    const yes = (v: unknown) => String(v ?? '').toUpperCase() === 'Y' || v === true
    return {
      serviceable: true,
      pickup: yes(entry.pickup),
      cod: yes(entry.cod),
      prepaid: yes(entry.pre_paid),
      district: entry.district ?? undefined,
      state: entry.state_code ?? undefined,
    }
  } catch {
    return {
      serviceable: false,
      pickup: false,
      cod: false,
      prepaid: false,
      error: 'Could not reach the delivery partner.',
    }
  }
}

// Delhivery has no delete for a client warehouse — the edit endpoint is the only way to retire
// one, so we flip it inactive rather than removing the address. Keyed by warehouse name (the
// pickup_location). Best-effort / idempotent: a missing warehouse is treated as already gone.
export type DelhiveryTokenCheck = 'valid' | 'invalid' | 'unverified'

// Delhivery answers 401 for a token it does not recognise. Anything short of a clear yes or no
// (network failure, 5xx) is 'unverified', so an outage on their side is never read as a bad token.
export async function verifyDelhiveryToken(token: string): Promise<DelhiveryTokenCheck> {
  try {
    const res = await resilientFetch('delhivery', 'https://track.delhivery.com/c/api/pin-codes/json/?filter_codes=110001', {
      headers: { Authorization: `Token ${token}`, Accept: 'application/json' },
      cache: 'no-store',
    })
    if (res.ok) return 'valid'
    if (res.status === 401 || res.status === 403) return 'invalid'
    return 'unverified'
  } catch {
    return 'unverified'
  }
}

export async function deactivateDelhiveryPickupLocation(
  name: string,
  tenantId?: string
): Promise<{ ok: boolean; error?: string }> {
  const token = await resolveDelhiveryToken(tenantId)
  if (!token) return { ok: false, error: 'DELHIVERY_API_KEY not configured' }
  if (!name) return { ok: false, error: 'no pickup location name' }

  try {
    const res = await resilientFetch('delhivery:warehouse', 'https://track.delhivery.com/api/backend/clientwarehouse/edit/', {
      method: 'POST',
      headers: {
        Authorization: `Token ${token}`,
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: JSON.stringify({ name, is_active: false, active: false }),
      cache: 'no-store',
    })

    const data = await res.json().catch(() => ({}))
    if (res.ok && data && data.success !== false) {
      await deactivatePickupLocationRow(name, tenantId).catch(() => {})
      return { ok: true }
    }

    const message = JSON.stringify(data).toLowerCase()
    if (message.includes('does not exist') || message.includes('not found')) {
      await deactivatePickupLocationRow(name, tenantId).catch(() => {})
      return { ok: true }
    }

    return { ok: false, error: data.error || data.rmk || `Delhivery warehouse deactivation failed (${res.status})` }
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) }
  }
}

async function deactivatePickupLocationRow(name: string, tenantId?: string): Promise<void> {
  const tid = tenantId ?? (await billingTenantId())
  await query(
    `UPDATE delhivery_pickup_locations SET active = false, updated_at = NOW()
     WHERE tenant_id = $1::uuid AND name = $2`,
    [tid, name]
  )
}

export async function createDelhiveryPickupLocation(params: {
  name: string
  phone: string
  pincode: string
  address: string
  registeredName?: string
  email?: string
  city?: string
  state?: string
  tenantId?: string
}, opts: {
  /** Where the warehouse row is mirrored: the store's own database from outside it (provisioning), null to skip. */
  db?: Queryable | null
} = {}): Promise<{ ok: boolean; error?: string }> {
  const token = await resolveDelhiveryToken(params.tenantId)
  if (!token) return { ok: false, error: 'DELHIVERY_API_KEY not configured' }

  const { name, phone, pincode, address, registeredName, email, city, state } = params

  const body: Record<string, string> = {
    name,
    phone,
    address,
    country: 'India',
    pin: pincode,
    return_address: address,
    return_pin: pincode,
    return_country: 'India',
  }
  if (registeredName) body.registered_name = registeredName
  if (email) body.email = email
  if (city) {
    body.city = city
    body.return_city = city
  }
  if (state) {
    body.state = state
    body.return_state = state
  }

  try {
    const res = await resilientFetch('delhivery:warehouse', 'https://track.delhivery.com/api/backend/clientwarehouse/create/', {
      method: 'POST',
      headers: {
        Authorization: `Token ${token}`,
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: JSON.stringify(body),
      cache: 'no-store',
    })

    const data = await res.json().catch(() => ({}))
    const message = JSON.stringify(data).toLowerCase()

    const created = res.ok && data && data.success !== false
    const alreadyExists =
      message.includes('already exists') || message.includes('duplicate') || message.includes('warehouse name')

    if (created || alreadyExists) {
      // Delhivery has no working GET-list API for this token, so we mirror every warehouse we
      // register into our own table and list from there. Upsert keeps re-registration idempotent.
      if (opts.db !== null)
        await upsertPickupLocation({ name, pin: pincode, phone, address, city, state, tenantId: params.tenantId }, opts.db).catch(
          () => {}
        )
      return { ok: true }
    }

    return { ok: false, error: data.error || data.rmk || `Delhivery warehouse creation failed (${res.status})` }
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) }
  }
}

async function upsertPickupLocation(params: {
  name: string
  pin: string
  phone: string
  address: string
  city?: string
  state?: string
  tenantId?: string
}, db?: Queryable): Promise<void> {
  const tenantId = params.tenantId ?? (await billingTenantId())
  await (db ? db.query.bind(db) : query)(
    `INSERT INTO delhivery_pickup_locations (tenant_id, name, pin, phone, address, city, state, active, updated_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, true, NOW())
     ON CONFLICT (COALESCE(tenant_id, '00000000-0000-0000-0000-000000000000'::uuid), name)
     DO UPDATE SET pin = EXCLUDED.pin, phone = EXCLUDED.phone, address = EXCLUDED.address,
                   city = EXCLUDED.city, state = EXCLUDED.state, active = true, updated_at = NOW()`,
    [tenantId, params.name, params.pin, params.phone, params.address, params.city ?? '', params.state ?? '']
  )
}

export interface DelhiveryPickupLocation {
  name: string
  pin: string
  phone: string
  address: string
  city: string
  state: string
  active: boolean
}

/**
 * List the account's registered Delhivery client warehouses (pickup locations). Used to populate the
 * warehouse dropdown on shipment creation and to cross-validate a posted pickup_location server-side.
 *
 * Delhivery exposes no working GET-list endpoint for our token (the clientwarehouse GET returns an HTML
 * login page), so we read from our own delhivery_pickup_locations table, which every create mirrors into.
 * The tenant's default warehouse (bv.pickupLocation) is backfilled into the table on read so the list
 * always contains at least the default, even before any explicit create. Never throws.
 */
export async function listDelhiveryPickupLocations(tenantId?: string): Promise<DelhiveryPickupLocation[]> {
  const bv = await getBusinessValues().catch(() => null)
  const defaultName = bv?.pickupLocation

  try {
    if (defaultName) {
      await upsertPickupLocation({
        name: defaultName,
        pin: bv?.delhiveryOriginPincode ?? '',
        phone: bv?.sellerPhone ?? '',
        address: bv?.sellerAddress ?? '',
        tenantId,
      }).catch(() => {})
    }

    const tid = tenantId ?? (await billingTenantId())
    const result = await query<{
      name: string
      pin: string
      phone: string
      address: string
      city: string
      state: string
      active: boolean
    }>(
      `SELECT name, pin, phone, address, city, state, active FROM delhivery_pickup_locations
       WHERE tenant_id = $1::uuid AND active = true
       ORDER BY (name = $2) DESC, name ASC`,
      [tid, defaultName ?? '']
    )

    const mapped = result.rows.map((r): DelhiveryPickupLocation => ({
      name: String(r.name),
      pin: String(r.pin ?? ''),
      phone: String(r.phone ?? ''),
      address: String(r.address ?? ''),
      city: String(r.city ?? ''),
      state: String(r.state ?? ''),
      active: r.active !== false,
    }))

    if (mapped.length > 0) return mapped
  } catch {
    // fall through to the default-only fallback below
  }

  return defaultName ? [{ name: defaultName, pin: '', phone: '', address: '', city: '', state: '', active: true }] : []
}

// Promote a stored pickup location to the tenant's default warehouse. Copies the row's full identity
// (name, pincode, phone, address) into the delhivery_* site_settings so the buyer delivery charge, EDD
// origin, and shipment pickup all switch to it. The seller name mirrors the warehouse name unless a row
// carries a distinct one (we only store one name). Returns the resolved name on success.
export async function setDefaultPickupLocation(
  name: string,
  tenantId?: string
): Promise<{ ok: boolean; error?: string }> {
  if (!name) return { ok: false, error: 'no pickup location name' }
  const tid = tenantId ?? (await billingTenantId())
  const found = await query<{ name: string; pin: string; phone: string; address: string }>(
    `SELECT name, pin, phone, address FROM delhivery_pickup_locations
     WHERE tenant_id = $1::uuid AND name = $2 AND active = true`,
    [tid, name]
  )
  const row = found.rows[0]
  if (!row) return { ok: false, error: 'Warehouse not found' }
  if (!/^\d{6}$/.test(String(row.pin ?? ''))) {
    return {
      ok: false,
      error: 'This warehouse has no ship-from pincode on file. Re-add it with a pincode before setting it as default.',
    }
  }

  const settings: Array<[string, string]> = [
    ['delhivery_pickup_location', row.name],
    ['delhivery_seller_name', row.name],
    ['delhivery_seller_address', row.address ?? ''],
    ['delhivery_seller_phone', row.phone ?? ''],
    ['delhivery_origin_pincode', row.pin ?? ''],
  ]
  for (const [key, value] of settings) {
    await query(
      `INSERT INTO site_settings (key, value, updated_at) VALUES ($1, $2, NOW())
       ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = NOW()`,
      [key, String(value)]
    )
  }
  invalidateSiteControlsCache()
  return { ok: true }
}

export async function cancelDelhiveryShipment(awbNumber: string, tenantId?: string): Promise<void> {
  const tid = tenantId ?? (await billingTenantId())
  const token = await resolveDelhiveryToken(tid)
  if (!token) throw new Error('DELHIVERY_API_KEY not configured')

  // Read before the AWB is cleared: a shipment Delhivery already picked up becomes an RTO, which
  // Delhivery still bills, so its wallet hold must NOT be released here.
  let priorStatus: string | null = null
  try {
    const r = await query<{ shipment_status: string | null }>(
      'SELECT shipment_status FROM orders WHERE awb_number = $1 LIMIT 1',
      [awbNumber]
    )
    priorStatus = r?.rows?.[0]?.shipment_status ?? null
  } catch {
    /* unknown status → treated as pre-pickup */
  }

  const res = await resilientFetch('delhivery:book', DELHIVERY_EDIT_URL, {
    method: 'POST',
    headers: {
      Authorization: `Token ${token}`,
      'Content-Type': 'application/json',
      Accept: 'application/json',
    },
    body: JSON.stringify({ waybill: awbNumber, cancellation: 'true' }),
    cache: 'no-store',
  })

  const data = await res.json().catch(() => ({}))
  if (!res.ok) {
    throw new Error(`Delhivery cancellation failed (${res.status}): ${JSON.stringify(data)}`)
  }

  await query('UPDATE orders SET awb_number = NULL WHERE awb_number = $1', [awbNumber])

  // Release the wallet hold for a pre-pickup cancel (forward OR reverse AWB). Best-effort.
  if (tid && rankOf(priorStatus as ShipmentStatus | null) < rankOf('picked_up')) {
    try {
      const { refundEstimateForAwbs } = await import('@/lib/payments/wallet')
      await refundEstimateForAwbs({ tenantId: tid, awbs: [awbNumber] })
    } catch {
      /* wallet refund best-effort */
    }
  }
}

export async function createRVPShipment(params: {
  consigneeName: string
  address: string
  pin: string
  city: string
  state: string
  phone: string
  invoiceRef: string
  totalAmount: string
  orderDate: string
  weightKg: number
  productDesc: string
  quantity: number
  tenantId?: string
  returnWarehouse?: { name: string; pin: string; phone: string; address: string; city: string; state: string }
}): Promise<string> {
  const token = await resolveDelhiveryToken(params.tenantId)
  if (!token) throw new Error('DELHIVERY_API_KEY not configured')

  const bv = await getBusinessValues()
  // The return destination is the warehouse the admin picked, falling back to the tenant's
  // default. City/state come from the warehouse row (empty on older rows — Delhivery routes on
  // the pincode). No hardcoded location: a tenant's return goes to the tenant's own warehouse.
  const wh = params.returnWarehouse
  const PICKUP_LOCATION = wh?.name || bv.pickupLocation
  const RETURN_NAME = wh?.name || bv.sellerName
  const RETURN_PIN = wh?.pin || bv.delhiveryOriginPincode
  const RETURN_ADD = wh?.address || bv.sellerAddress
  const RETURN_PHONE = wh?.phone || bv.sellerPhone
  const RETURN_CITY = wh?.city || ''
  const RETURN_STATE = wh?.state || ''

  const {
    consigneeName,
    address,
    pin,
    city,
    state,
    invoiceRef,
    totalAmount,
    orderDate,
    weightKg,
    productDesc,
    quantity,
  } = params

  const c = courierConsignee({ name: consigneeName, phones: [params.phone], addressParts: [address], city, state })
  if (!c.ok) throw new Error(c.error)
  const phone = c.phone

  const shipmentPayload = {
    shipments: [
      {
        name: c.name,
        add: c.address,
        pin,
        city: c.city,
        state: c.state,
        country: 'India',
        phone,
        order: `RVP-${invoiceRef}`,
        payment_mode: 'Pickup',
        order_type: 'reverse',
        return_name: RETURN_NAME,
        return_pin: RETURN_PIN,
        return_city: RETURN_CITY,
        return_phone: RETURN_PHONE,
        return_add: RETURN_ADD,
        return_state: RETURN_STATE,
        return_country: 'India',
        products_desc: productDesc,
        hsn_code: '7318',
        cod_amount: '0',
        order_date: orderDate,
        total_amount: totalAmount,
        seller_add: RETURN_ADD,
        seller_name: RETURN_NAME,
        seller_inv: invoiceRef,
        quantity: String(quantity),
        waybill: '',
        shipment_width: '15',
        shipment_height: '15',
        shipment_length: '20',
        weight: String(weightKg),
        qc_type: 'non_param',
      },
    ],
    pickup_location: { name: PICKUP_LOCATION },
  }

  const formData = new URLSearchParams()
  formData.append('format', 'json')
  formData.append('data', JSON.stringify(shipmentPayload))

  const res = await resilientFetch('delhivery:book', DELHIVERY_CREATE_URL, {
    method: 'POST',
    headers: {
      Authorization: `Token ${token}`,
      'Content-Type': 'application/x-www-form-urlencoded',
    },
    body: formData.toString(),
    cache: 'no-store',
  })

  const data = await res.json().catch(() => ({}))

  if (!res.ok || !data.packages || data.packages.length === 0) {
    throw new Error(data.rmk || 'Delhivery RVP creation failed')
  }

  const pkg = data.packages[0]
  if (pkg.status === 'Fail' || pkg.err_code) {
    throw new Error(delhiveryRefusal(pkg.remarks?.join('; ') || `RVP creation failed (${pkg.err_code})`))
  }

  if (!pkg.waybill) {
    throw new Error('No AWB returned by Delhivery')
  }

  return pkg.waybill as string
}

export interface DelhiveryInvoiceCharges {
  total: number
  freight: number
  codCharge: number
  oda: number
  /** Pre-tax amount; total includes GST. */
  gross: number
  tax: number
  chargedWeightG: number
  zone: string | null
}

/**
 * Chargeable weight in grams for the charges API. Delhivery bills on the weight it measured;
 * our quoted weight (volumetric-aware, set at shipment creation) is the fallback.
 *
 * allowFloor governs the missing-weight case. The 500 g floor exists so a display/quote call
 * cannot send cgm=0 (which the API rejects). The wallet-debit path passes allowFloor=false and
 * gets 0 instead: with no trustworthy weight, billing the 500 g slab would systematically
 * under-charge, so the caller must skip billing rather than debit a floored guess.
 */
export function chargeableGrams(chargedKg: unknown, quotedKg: unknown, allowFloor = true): number {
  const kg = Number(chargedKg) || Number(quotedKg) || 0
  if (kg > 0) return Math.round(kg * 1000)
  return allowFloor ? 500 : 0
}

export interface InvoiceChargeQuery {
  awb: string
  /** Terminal state Delhivery bills on. The API rejects anything else. */
  settledStatus: 'Delivered' | 'RTO' | 'DTO'
  /** Chargeable weight in grams. */
  chargedWeightG: number
  originPin: string
  destPin: string
  /** S = Surface, E = Express. */
  mode?: 'S' | 'E'
  paymentType?: 'Pre-paid' | 'COD'
  /** Passed by off-ALS callers (sync-statuses cron) so the tenant's own token is used. */
  tenantId?: string
}

/**
 * Actual charges Delhivery billed for a shipment.
 *
 * The endpoint has five mandatory query params. The previous version sent only `waybill`, so
 * every call came back 400 ("md is mandatory field...") and the `!res.ok → null` guard turned
 * that into a silent "no charges yet" — the sync looked healthy and never once worked.
 *
 * Field names were wrong too: the response has no freight/cod/oda keys. Freight is `charge_DL`
 * and COD is `charge_COD`, so even a successful call would have stored zeros.
 *
 * Charges exist only once a shipment reaches a billed terminal state (Delivered / RTO / DTO) —
 * `ss` accepts nothing else — so there is nothing to fetch at "shipped".
 *
 * Still resolves to null rather than throwing (the caller treats charges as optional), but now
 * logs why, because a silent null is what hid this.
 */
export async function fetchDelhiveryInvoiceCharges(q: InvoiceChargeQuery): Promise<DelhiveryInvoiceCharges | null> {
  const token = await resolveDelhiveryToken(q.tenantId)
  if (!token) return null

  if (!q.originPin || !q.destPin || !q.chargedWeightG) {
    console.warn('[delhivery] invoice charges skipped — missing params', {
      awb: q.awb,
      originPin: q.originPin,
      destPin: q.destPin,
      chargedWeightG: q.chargedWeightG,
    })
    return null
  }

  const params = new URLSearchParams({
    waybill: q.awb,
    md: q.mode ?? 'S',
    ss: q.settledStatus,
    cgm: String(Math.max(1, Math.round(q.chargedWeightG))),
    o_pin: q.originPin,
    d_pin: q.destPin,
    ...(q.paymentType ? { pt: q.paymentType } : {}),
  })

  try {
    const res = await resilientFetch('delhivery:rate', `https://track.delhivery.com/api/kinko/v1/invoice/charges/.json?${params}`, {
      headers: { Authorization: `Token ${token}` },
      signal: AbortSignal.timeout(10_000),
      cache: 'no-store',
    }, { timeoutMs: 0, retries: 0 })

    const body = await res.text()
    if (!res.ok) {
      console.warn(`[delhivery] invoice charges ${res.status} for ${q.awb}: ${body.slice(0, 200)}`)
      return null
    }

    let data: unknown
    try {
      data = JSON.parse(body)
    } catch {
      console.warn(`[delhivery] invoice charges non-JSON for ${q.awb}: ${body.slice(0, 200)}`)
      return null
    }

    const record = (Array.isArray(data) ? data[0] : data) as Record<string, any> | undefined
    if (!record || typeof record !== 'object') return null
    if (record.error) {
      console.warn(`[delhivery] invoice charges error for ${q.awb}: ${String(record.error).slice(0, 200)}`)
      return null
    }

    const num = (...vals: unknown[]): number => {
      for (const v of vals) {
        if (v != null && v !== '' && !Number.isNaN(Number(v))) return Number(v)
      }
      return 0
    }

    const tax =
      record.tax_data && typeof record.tax_data === 'object'
        ? Object.values(record.tax_data as Record<string, unknown>).reduce<number>((s, v) => s + num(v), 0)
        : 0

    return {
      total: num(record.total_amount),
      gross: num(record.gross_amount),
      // charge_DL is the delivery/freight leg; RTO and DTO shipments bill on their own legs.
      freight: num(record.charge_DL, record.charge_RTO, record.charge_DTO),
      codCharge: num(record.charge_COD, record.charge_CCOD),
      oda: num(record.charge_ODA, record.charge_ODA),
      tax,
      chargedWeightG: num(record.charged_weight),
      zone: typeof record.zone === 'string' ? record.zone : null,
    }
  } catch (err) {
    console.warn(`[delhivery] invoice charges failed for ${q.awb}:`, err)
    return null
  }
}

// Delhivery refuses placeholder phones (9999999999) and can't store symbols like & # ; % " or emoji and newlines in
// the name or address. Every shipment's consignee goes through this first.
const courierText = (s: string | null | undefined, max: number) =>
  (s ?? '')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/&/g, ' and ')
    .replace(/[^A-Za-z0-9 ,.\-/()]/g, ' ')
    .replace(/\s+/g, ' ')
    .replace(/\s*(,\s*)+/g, ', ')
    .replace(/^[\s,.-]+|[\s,.-]+$/g, '')
    .slice(0, max)
    .trim()

export function courierPhone(raw: string | null | undefined): string | null {
  let d = String(raw ?? '').replace(/\D/g, '')
  if (d.length === 12 && d.startsWith('91')) d = d.slice(2)
  else if (d.length === 11 && d.startsWith('0')) d = d.slice(1)
  if (!/^[6-9]\d{9}$/.test(d)) return null
  if (/^(\d)\1{9}$/.test(d) || d === '1234567890') return null
  return d
}

/** Courier-safe consignee fields, or the reason the order can't be shipped as-is (shown to the admin). */
export function courierConsignee(o: {
  name?: string | null
  phones: Array<string | null | undefined>
  addressParts: Array<string | null | undefined>
  city?: string | null
  state?: string | null
}): { ok: true; name: string; phone: string; address: string; city: string; state: string } | { ok: false; error: string } {
  const name = courierText(o.name, 60)
  const phone = o.phones.map(courierPhone).find(Boolean) ?? null
  const address = courierText(o.addressParts.filter(Boolean).join(', '), 200)
  const problems: string[] = []
  if (!/[A-Za-z]{2,}/.test(name) || /^(test|customer|na|n\/a|abc|xyz)$/i.test(name)) problems.push('a real consignee name')
  if (!phone) problems.push('a valid 10-digit mobile number')
  if (address.replace(/[^A-Za-z0-9]/g, '').length < 8) problems.push('a complete street address')
  if (problems.length) return { ok: false, error: `Delhivery can't take this shipment yet: the delivery address needs ${problems.join(', ')}. Edit the order's address and try again.` }
  return { ok: true, name, phone: phone!, address, city: courierText(o.city, 50), state: courierText(o.state, 50) }
}

/** A refused booking as staff should read it. Delhivery's blocks hang on the customer, not on what the order says
 *  (its help pages, "Common Remarks"), so another try gets the same answer. Any other remark stays as Delhivery wrote it. */
export function delhiveryRefusal(remark: string): string {
  const why = /suspicious order\/consignee/i.test(remark)
    ? 'Delhivery has blocked this customer in its own system and will not take the parcel.'
    : /historical delivery outcomes/i.test(remark)
      ? "Delhivery has blocked this customer's number because many parcels to it came back."
      : null
  if (!why) return remark
  return `${why} Trying again or changing the address will not help. Ask your Delhivery contact to check the block, or use another courier. (${remark})`
}
