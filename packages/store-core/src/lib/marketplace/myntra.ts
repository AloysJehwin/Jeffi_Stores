import { createHash } from 'crypto'
import type { MarketplaceCreds } from '@/lib/integrations/resolve'
import type { DocumentKind, InventoryResult, MarketplaceAdapter, OrderActionInput, OrderActionResult } from './adapter'
import { endpointUrl, resolveEndpoints, type ResolvedEndpoints } from './endpoints'
import { MarketplaceApiError, cachedToken, marketplaceRequest, type MarketplaceRequest } from './http'
import { chunk, readDocument } from './mapping'
import { myntraListingTask, uploadMyntraSheet } from './myntra-listings'
import { hydrateMyntraPoll, isMyntraPoll, normalizeMyntraPoll, pollMyntraOrders } from './myntra-poll'
import { reconcileMyntraReturns } from './myntra-returns'
import { myntraSettlements } from './myntra-settlements'
import { enrichMyntraEvent, findKey, normalizeMyntraEvent, parseMyntraPush, str, type MyntraModel } from './myntra-push'

// Myntra Seller API V4 (PPMP and Omni): https://documenter.getpostman.com/view/34879541/2sA3JNbLQG,
// developer portal https://mmip.myntrainfo.com. Myntra issues the Merchant ID, Secret Key and store
// codes after onboarding. We call Myntra for accept/reject, ready to dispatch, ready to ship, cancel,
// stock and documents; Myntra calls us for orders and returns (myntra-push.ts), and the sync cron
// reads the order search as a fallback (myntra-poll.ts), reconciles returns (myntra-returns.ts), pulls
// payouts (myntra-settlements.ts) and uploads catalogue sheets (myntra-listings.ts).
// Unconfirmed: the live host (api.pretr.com is from the published collection) and there is no
// published sandbox host. Both are overridable with MARKETPLACE_ENDPOINTS_JSON.

export const MYNTRA_STORE = 'MYNTRA'
export const MYNTRA_DEFAULT_PROCESSING_DAYS = 1

/** Rejection reason ids for ACCEPT/REJECT; free text goes as OTHERS. */
export const MYNTRA_REJECT_REASONS: Record<string, number> = {
  BSPD: 1, BCMM: 2, INVMM: 3, LPTS: 4, MQD: 5, PDD: 6, PDWC: 7, PDNA: 8, SIMM: 9, TAGM: 10, TECERR: 11, UNIPD: 12, OSMST: 13, OTHERS: 14,
}

export const myntraModel = (fields: Record<string, string>): MyntraModel => (fields.fulfilment_model === 'omni' ? 'omni' : 'ppmp')

const DOCUMENT_KEYS = { base64: ['data', 'pdf', 'fileContent'], url: ['url', 'downloadUrl'] } as const

const storeCodes = (f: Record<string, string>) =>
  String(f.warehouse_ids ?? '')
    .split(/[,\s]+/)
    .map(s => s.trim())
    .filter(Boolean)

/** Myntra reads India time as "yyyy-MM-dd HH:mm:ss". */
export const istStamp = (d = new Date()) => new Date(d.getTime() + 5.5 * 3600_000).toISOString().slice(0, 19).replace('T', ' ')

const parseJson = (s: string): any => {
  try {
    return JSON.parse(s)
  } catch {
    return null
  }
}

/** Myntra reports some failures as HTTP 200 with statusType ERROR. */
const failure = (body: any): string | null =>
  String(body?.statusType ?? '').toUpperCase() === 'ERROR' ? String(body.statusMessage || `error ${body.statusCode ?? ''}`).trim() : null

const failedEntries = (body: unknown): any[] => {
  const v = findKey(body, 'failedEntries')
  return Array.isArray(v) ? v : []
}

/** Throws when nothing went through; returns the note to show when only some lines failed. */
function lineOutcome(body: unknown, lines: number): string | undefined {
  const failed = failedEntries(body)
  const why = failed.map(f => str(f?.errorMessage) ?? str(f?.remarks) ?? str(f?.errorCode)).filter(Boolean).join('; ')
  const err = failure(body)
  if (err || (failed.length && failed.length >= lines)) throw new Error(`Myntra: ${why || err || 'the change was refused'}`)
  return failed.length ? `Myntra refused ${failed.length} of ${lines} lines: ${why}` : undefined
}

const readable = (e: unknown) => {
  if (!(e instanceof MarketplaceApiError)) return e
  const msg = str(parseJson(e.body)?.statusMessage)
  return msg ? new MarketplaceApiError(`Myntra: ${msg}`, e.status, e.body) : e
}

// Access tokens last 30 days. Myntra allows generate_token once; later tokens come from the
// non-expiring refresh token, so the pair is kept with the store's credentials.

export interface MyntraSession {
  key: string
  access_token: string
  refresh_token: string
  expires_at: string
}

const sessions = new Map<string, MyntraSession>()
export const clearMyntraSessions = () => sessions.clear()

/** A session belongs to one host, merchant and secret. */
const sessionKey = (base: string, f: Record<string, string>) =>
  createHash('sha256').update([base, f.merchant_id ?? '', f.secret_key ?? ''].join('\u001f')).digest('hex').slice(0, 20)

const storedSession = (v: Record<string, string> | undefined, key: string) =>
  v && v.key === key && v.refresh_token ? (v as unknown as MyntraSession) : null

const newest = (a: MyntraSession | null, b: MyntraSession | null) => (!a ? b : !b ? a : Date.parse(b.expires_at) > Date.parse(a.expires_at) ? b : a)

async function saveSession(session: MyntraSession): Promise<void> {
  const { resolveMarketplaceCreds, saveMarketplaceCreds } = await import('@/lib/integrations/resolve')
  const saved = await resolveMarketplaceCreds('myntra')
  if (!saved || sessionKey(resolveEndpoints('myntra', saved).base, saved.fields) !== session.key) return
  await saveMarketplaceCreds('myntra', { ...saved, session: { ...session } })
}

/** The Myntra adapter for a store's sandbox or live credentials. */
export function myntraAdapter(
  creds: Pick<MarketplaceCreds, 'mode' | 'fields' | 'endpoints' | 'session'>,
  opts: { onSession?: (s: MyntraSession) => Promise<void> } = {}
): MarketplaceAdapter {
  const mode = creds.mode === 'sandbox' ? 'sandbox' : 'live'
  const f = creds.fields ?? {}
  const ep: ResolvedEndpoints = resolveEndpoints('myntra', creds)
  const merchant = f.merchant_id ?? ''
  const key = sessionKey(ep.base, f)
  const tokenKey = `myntra:${key}`
  const model = myntraModel(f)
  const stores = storeCodes(f)

  const known = () => newest(sessions.get(key) ?? null, storedSession(creds.session, key))

  const authCall = async (path: 'token' | 'tokenRefresh', headers: Record<string, string>): Promise<MyntraSession> => {
    const res = await marketplaceRequest({
      url: endpointUrl(ep, path),
      method: 'POST',
      headers: { 'x-partner-store': MYNTRA_STORE, ...headers },
      body: { merchant_id: merchant },
      timeoutMs: 20_000,
    })
    const body = parseJson(await res.text())
    // The tokens come back as response headers.
    const access = res.headers.get('access_token')
    if (!access || failure(body)) throw new MarketplaceApiError(`Myntra: ${failure(body) ?? 'no access token returned'}`, res.status === 200 ? 401 : res.status, '')
    return {
      key,
      access_token: access,
      refresh_token: res.headers.get('refresh_token') ?? headers.refresh_token ?? '',
      expires_at: new Date(Date.now() + ep.tokenTtlSecs * 1000).toISOString(),
    }
  }

  const getToken = (force: boolean) =>
    cachedToken(
      tokenKey,
      async () => {
        const have = known()
        const left = have ? Math.floor((Date.parse(have.expires_at) - Date.now()) / 1000) : 0
        if (!force && have && left > 60) return { token: have.access_token, expiresInSecs: left }
        let next: MyntraSession | null = null
        let refused: unknown = null
        if (have) {
          next = await authCall('tokenRefresh', { refresh_token: have.refresh_token }).catch(e => {
            // Only a refused refresh token justifies another generate_token.
            if (!(e instanceof MarketplaceApiError) || ![400, 401, 403, 477].includes(e.status)) throw e
            refused = e
            return null
          })
        }
        next ??= await authCall('token', { secret_key: f.secret_key ?? '' }).catch(e => {
          throw readable(refused ?? e)
        })
        sessions.set(key, next)
        await (opts.onSession ?? saveSession)(next).catch(e => console.error('[myntra] could not save the session', e instanceof Error ? e.message : e))
        return { token: next.access_token, expiresInSecs: ep.tokenTtlSecs }
      },
      force
    )

  const send = async (req: MarketplaceRequest): Promise<Response> => {
    const full: MarketplaceRequest = {
      ...req,
      headers: { 'x-partner-store': MYNTRA_STORE, ...req.headers },
      auth: { getToken, header: ep.headers.auth, scheme: ep.headers.authScheme },
      paceKey: tokenKey,
      perSecond: ep.rateLimit.perSecond,
    }
    try {
      try {
        return await marketplaceRequest(full)
      } catch (e) {
        // Myntra answers 477 for an expired token.
        if (!(e instanceof MarketplaceApiError) || e.status !== 477) throw e
        await getToken(true)
        return await marketplaceRequest(full)
      }
    } catch (e) {
      throw readable(e)
    }
  }
  const call = async (req: MarketplaceRequest): Promise<any> => parseJson(await (await send(req)).text())
  /** For reads: an ERROR body is a failure even with HTTP 200. */
  const read = async (req: MarketplaceRequest): Promise<any> => {
    const body = await call(req)
    const err = failure(body)
    if (err) throw new MarketplaceApiError(`Myntra: ${err}`, 200, '')
    return body
  }

  async function cancelItems(input: OrderActionInput, lines: string[]) {
    const comment = (input.reason || 'Cancelled by seller').slice(0, 250)
    const body = await call({
      url: endpointUrl(ep, 'orderAction', { orderId: input.externalOrderId, action: 'cancelItems' }),
      method: 'PUT',
      body: lines.map(orderLineId => ({ orderLineId, comment })),
    })
    return { body, note: lineOutcome(body, lines.length) }
  }

  async function acceptOrReject(input: OrderActionInput, lines: string[], action: 'ACCEPT' | 'REJECT') {
    const code = (input.reason ?? '').trim().split(/[\s:,-]+/)[0].toUpperCase()
    const warehouse = str(findKey(input.raw, 'warehouse')) ?? stores[0] ?? ''
    const body = await call({
      url: endpointUrl(ep, 'orderAction', { orderId: input.externalOrderId, action }),
      method: 'PUT',
      body: {
        eventTime: istStamp(),
        warehouse,
        orderLineEntries: lines.map(orderLineId =>
          action === 'REJECT' ? { orderLineId, rejectionReasonId: MYNTRA_REJECT_REASONS[code] ?? MYNTRA_REJECT_REASONS.OTHERS } : { orderLineId }
        ),
      },
    })
    return { body, note: lineOutcome(body, lines.length) }
  }

  return {
    channel: 'myntra',
    mode,
    async test() {
      if (!merchant || !f.secret_key) return { ok: false, message: 'Enter the Merchant ID and Secret Key.' }
      if (!ep.base) return { ok: false, message: 'Myntra publishes no sandbox address. Use Mock to try the flow, or Live with the keys Myntra gave you.' }
      try {
        await getToken(true)
        return { ok: true, message: 'Myntra issued an access token for this Merchant ID.' }
      } catch (e) {
        const status = e instanceof MarketplaceApiError ? e.status : 0
        const why = (e as Error).message
        const hint = 'If these keys were connected before, ask Myntra to reset them.'
        return { ok: false, message: [400, 401, 403].includes(status) ? `Myntra rejected the Merchant ID or Secret Key. ${why} ${hint}` : `Could not reach Myntra: ${why}` }
      }
    },
    session() {
      const s = known()
      return s ? { ...s } : null
    },
    parsePush(body) {
      return parseMyntraPush(body)
    },
    async pollOrders(since) {
      if (!ep.base) return []
      const orders = await pollMyntraOrders(read, ep, since)
      // A failed reconciliation must not lose the orders just found.
      const returns = await reconcileMyntraReturns(read, ep, stores).catch(e => {
        console.error('[myntra] return reconciliation failed:', e instanceof Error ? e.message : e)
        return []
      })
      return [...orders, ...returns]
    },
    settlements(range) {
      return ep.base ? myntraSettlements(read, ep, range) : Promise.resolve([])
    },
    submitSheet(file) {
      return uploadMyntraSheet(call, ep, (f.partner_email ?? '').trim(), file)
    },
    listingTask(taskId) {
      return myntraListingTask(read, send, ep, taskId)
    },
    hydrate(event) {
      if (isMyntraPoll(event)) return hydrateMyntraPoll(event)
      return enrichMyntraEvent(event, {
        packetOrderId: async packetId => str(findKey(await call({ url: endpointUrl(ep, 'packet', { packetId }) }), 'sellerOrderId')),
      })
    },
    normalize(event) {
      return isMyntraPoll(event) ? normalizeMyntraPoll(event, model) : normalizeMyntraEvent(event, model)
    },
    // Myntra takes the reply to its push as the acknowledgement.
    async ack() {},
    async pushInventory(updates) {
      const days = Math.max(0, Math.round(Number(f.processing_days || MYNTRA_DEFAULT_PROCESSING_DAYS))) || 0
      const out: InventoryResult[] = []
      for (const batch of chunk(updates, ep.batch.inventory)) {
        const rows = batch.map(u => ({ quantity: u.quantity, sku: u.sku, processingSla: days, store_code: u.warehouseId || stores[0] || '' }))
        try {
          const body = await call({ url: endpointUrl(ep, 'inventory'), method: 'PUT', body: rows })
          const failed = failedEntries(body)
          const err = failure(body)
          for (const u of batch) {
            const hit = failed.find(x => str(x?.sku) === u.sku)
            const error = hit ? str(hit.remarks) ?? 'Rejected by Myntra' : err ?? undefined
            out.push({ sku: u.sku, warehouseId: u.warehouseId, ok: !error, error })
          }
        } catch (e) {
          for (const u of batch) out.push({ sku: u.sku, warehouseId: u.warehouseId, ok: false, error: (e as Error).message })
        }
      }
      return out
    },
    async orderAction(input): Promise<OrderActionResult> {
      const lines = input.lineIds ?? []
      if (!lines.length) throw new Error('This order has no live lines to act on.')
      switch (input.action) {
        case 'accept': {
          if (model !== 'omni') throw new Error('PPMP orders need no acceptance: Myntra releases them for packing.')
          const { body, note } = await acceptOrReject(input, lines, 'ACCEPT')
          return { ok: true, status: 'accepted', message: note, raw: body }
        }
        case 'reject': {
          const { body, note } = model === 'omni' && input.status === 'created' ? await acceptOrReject(input, lines, 'REJECT') : await cancelItems(input, lines)
          return { ok: true, status: 'rejected', message: note, raw: body }
        }
        case 'cancel': {
          const { body, note } = await cancelItems(input, lines)
          return { ok: true, status: 'cancelled', message: note, raw: body }
        }
        case 'pack': {
          // Myntra's "ready to dispatch" creates the packet and assigns the courier and tracking number.
          // Sent without invoice fields, so it suits Myntra-generated invoices.
          const warehouse = str(findKey(input.raw, 'warehouse')) ?? stores[0]
          const body = await call({
            url: endpointUrl(ep, 'readyToDispatch'),
            method: 'PUT',
            body: { ...(model === 'omni' && warehouse ? { warehouse } : {}), orderLineEntries: lines.map(orderLineId => ({ sellerOrderId: input.externalOrderId, orderLineId })) },
          })
          const message = lineOutcome(body, lines.length)
          const packetId = str(findKey(body, 'packetId'))
          const trackingNumber = str(findKey(body, 'trackingNumber'))
          return {
            ok: true,
            status: 'packed',
            shipment: packetId || trackingNumber ? { packetId, trackingNumber, courier: str(findKey(body, 'courierCode')), lineIds: lines } : null,
            message,
            raw: body,
          }
        }
        case 'ready_to_dispatch': {
          if (!input.trackingNumber) throw new Error('This order has no Myntra tracking number yet: pack it here first, or record it as already done.')
          const body = await call({ url: endpointUrl(ep, 'readyToShip', { trackingNumber: input.trackingNumber }), method: 'PUT' })
          const err = failure(body)
          if (err) throw new Error(`Myntra: ${err}`)
          return { ok: true, status: 'ready_to_dispatch', shipment: { packetId: input.packetId, trackingNumber: input.trackingNumber }, raw: body }
        }
      }
    },
    async document(kind: DocumentKind, _externalOrderId, ref) {
      if (kind === 'manifest') throw new Error('Myntra has no manifest API: print the manifest on the Partner Portal.')
      if (!ref) throw new Error('Pack the order first: Myntra issues documents per packet.')
      const res = await send({ url: endpointUrl(ep, kind, { packetId: ref }), headers: { Accept: 'application/pdf, application/json' } })
      if ((res.headers.get('content-type') ?? '').includes('json')) {
        const err = failure(parseJson(await res.clone().text()))
        if (err) throw new Error(`Myntra: ${err}`)
      }
      return readDocument(res, `myntra-${kind}-${ref}.pdf`, DOCUMENT_KEYS)
    },
  }
}
