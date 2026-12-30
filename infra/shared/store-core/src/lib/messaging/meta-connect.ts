import 'server-only'
import { query, queryMany } from '@/lib/shared/db'
import { hasScope, isPlatformAdmin } from '@/lib/auth/scopes'
import { messagingTenant, serviceToken } from '@/lib/messaging/library'
import { STORE_WHATSAPP_KEY } from '@/lib/catalog/store-socials'
import type { WhatsAppConnection } from '@/lib/support/inbox-types'
import {
  MetaGraphError, REDIRECT_MISMATCH, debugToken, exchangeSignupCode, getBusinessProfile, getPhoneNumber, listPhoneNumbers, metaWhatsAppEnv, registerNumber, startAppSync,
  subscribeApp, unsubscribeApp,
} from './meta-graph'
import { expiryFrom, reportMetaAuthError, tokenState } from './meta-token'
import { deleteTenantSender, getTenantSender, listTenantSenders, saveTenantSender, updateSenderMeta } from './tenant-senders'
import { resilientFetch } from '@jeffi/resilience'

// Settings > WhatsApp: connect a store's own number to the Meta Cloud API through Embedded Signup, show its state,
// disconnect. The platform's Meta app (env) is the Tech Provider; the store's business token lives encrypted on its
// tenant_messaging_senders row (customer audience, provider meta). Meta bills the store's WABA directly.

const MESSAGING_URL = (process.env.MESSAGING_URL || 'http://localhost:3101').replace(/\/$/, '')
const digits = (v: string) => v.replace(/\D/g, '')

export class WhatsAppConnectError extends Error {
  constructor(message: string, readonly status = 400) {
    super(message)
  }
}

/** Meta's error codes → what the store owner can act on. */
export function friendly(e: unknown): WhatsAppConnectError {
  if (e instanceof WhatsAppConnectError) return e
  if (e instanceof MetaGraphError) {
    const ref = e.traceId ? ` (Meta ref ${e.traceId})` : ''
    if (e.code === 100 && e.subcode === 36007) return new WhatsAppConnectError(`Meta's sign-in expired before it reached us${ref}. Start the connection again.`)
    if (e.code === 100 && e.subcode === 36009) return new WhatsAppConnectError(`That sign-in was already used${ref}. Start the connection again.`)
    if (e.code === 190 || (e.code === 100 && (e.subcode === REDIRECT_MISMATCH || /verification code|authorization code/i.test(e.message)))) {
      return new WhatsAppConnectError(`Meta did not accept the sign-in: ${e.message}${ref}. Start the connection again.`)
    }
    if (e.code === 133005) return new WhatsAppConnectError('The two-step verification PIN does not match the one already set on this number.')
    if (e.code === 133006) return new WhatsAppConnectError('This number needs to be verified in WhatsApp Manager first.')
    if (e.code === 133016) return new WhatsAppConnectError('Too many registration attempts for this number. Try again later.', 429)
    if (e.code === 4 || e.code === 17 || e.code === 80007 || e.status === 429) return new WhatsAppConnectError('Meta is limiting requests right now. Try again in a few minutes.', 429)
    return new WhatsAppConnectError(`Meta: ${e.message}`, e.status >= 400 && e.status < 600 ? e.status : 502)
  }
  return new WhatsAppConnectError(e instanceof Error ? e.message : 'Could not connect WhatsApp', 500)
}

export interface Viewer {
  role: string
  scopes: string[]
}

export const canManageWhatsApp = (v: Viewer) => hasScope(v.role, v.scopes, 'credentials:write') && hasScope(v.role, v.scopes, 'whatsapp:write')

export async function whatsappConnection(tenantId: string, viewer: Viewer): Promise<WhatsAppConnection> {
  const env = await metaWhatsAppEnv()
  const senders = await listTenantSenders(tenantId)
  const row = senders.find(s => s.channel === 'whatsapp' && s.audience === 'inbox' && s.status !== 'disabled')
  const app = senders.find(s => s.channel === 'whatsapp' && s.audience === 'customer' && s.status === 'active')
  const meta = (row?.meta ?? {}) as Record<string, any>
  const str = (v: unknown) => (typeof v === 'string' && v ? v : null)

  let connected: WhatsAppConnection['connected'] = null
  if (row?.provider === 'meta') {
    const counts = { approved: 0, pending: 0, rejected: 0 }
    const rows = await queryMany<{ status: string; n: string }>(`SELECT status, count(*)::text AS n FROM wa_meta_templates GROUP BY status`).catch(() => [])
    for (const r of rows) if (r.status in counts) counts[r.status as keyof typeof counts] = Number(r.n)
    connected = {
      number: row.sender,
      verifiedName: str(meta.verified_name),
      phoneNumberId: str(meta.phone_number_id) ?? '',
      wabaId: str(meta.waba_id) ?? '',
      mode: meta.mode === 'coexistence' ? 'coexistence' : 'cloud',
      quality: str(meta.quality),
      status: str(meta.status),
      connectedAt: str(meta.connected_at) ?? row.createdAt,
      templates: counts,
      sync: { contacts: str(meta.sync_contacts), history: str(meta.sync_history) },
      profilePictureUrl: str(meta.profile_picture_url),
      about: str(meta.about),
      token: tokenState(meta),
    }
  }
  return {
    configured: env.configured,
    // Env var names: a controller session only.
    missing: isPlatformAdmin(viewer.role) ? env.missing : [],
    appId: env.configured ? env.appId : null,
    configId: env.configured ? env.configId : null,
    graphVersion: env.graphVersion,
    connected,
    // The number the store's own messages (orders, codes, campaigns) go out from: linking here doesn't change it.
    otherProvider: app && app.provider !== 'meta' ? { provider: app.provider, number: app.sender } : null,
    canManage: canManageWhatsApp(viewer),
  }
}

export interface ConnectInput {
  tenantId: string
  /** From FB.login (Embedded Signup): single use. */
  code: string
  /** From Embedded Signup's FINISH event. Missing when Meta skipped its account/number step ("Continue with your previous
   *  settings"): then the one WABA the code was granted and its one number are used, or the owner is asked to pick. */
  wabaId?: string
  phoneNumberId?: string
  /** coexistence: the number stays on the WhatsApp Business app; cloud: a number not on WhatsApp, registered with a PIN. */
  mode: 'coexistence' | 'cloud'
  pin?: string
  /** The redirect_uri and fallback_redirect_uri of the OAuth dialog the Facebook SDK opened, and the page that opened
   *  it: candidates for the code exchange when Meta refuses it for a redirect mismatch. */
  dialogRedirects?: string[]
  pageUrl?: string
  adminId: string | null
  viewer: Viewer
}

/** redirect_uri forms to try after none: the dialog's exact ones (then without a fragment), empty, the page, the site root. */
export function redirectCandidates(i: Pick<ConnectInput, 'dialogRedirects' | 'pageUrl'>): string[] {
  const dialog = i.dialogRedirects ?? []
  const out: string[] = [...dialog, ...dialog.map(r => r.split('#')[0])]
  out.push('')
  if (i.pageUrl) {
    try {
      const u = new URL(i.pageUrl)
      out.push(`${u.origin}${u.pathname}`, `${u.origin}/`)
    } catch {
      /* not a URL */
    }
  }
  return [...new Set(out)]
}

const PICK_IN_META = 'Meta did not say which WhatsApp number to link. Start again and, in the Meta window, choose Edit settings (not Continue), then pick the WhatsApp account and number.'

/** The WABA and number to link: the FINISH event's, else the only ones the code was granted (debug_token + the WABA's numbers). */
async function resolveSignupIds(i: ConnectInput, granted: string[], token: string): Promise<{ wabaId: string; phoneNumberId: string }> {
  const wabaId = i.wabaId ?? (granted.length === 1 ? granted[0] : null)
  if (!wabaId) throw new WhatsAppConnectError(granted.length ? PICK_IN_META : 'No WhatsApp account was shared during sign-up. Start again and, in the Meta window, choose Edit settings and select one.')
  if (i.phoneNumberId) return { wabaId, phoneNumberId: i.phoneNumberId }
  const numbers = await listPhoneNumbers(wabaId, token)
  if (numbers.length === 1) return { wabaId, phoneNumberId: String(numbers[0].id) }
  throw new WhatsAppConnectError(numbers.length ? PICK_IN_META : 'That WhatsApp account has no phone number yet. Start again and add your number in the Meta window.')
}

export async function connectWhatsApp(i: ConnectInput): Promise<WhatsAppConnection> {
  const env = await metaWhatsAppEnv()
  if (!env.configured) throw new WhatsAppConnectError('WhatsApp connect is not set up on this platform yet.', 503)
  // Embedded Signup again for the number already linked renews its token in place: no PIN, re-registration, history
  // import or template submission, and the link keeps its date and sync state.
  let old: Record<string, any> | null = null
  try {
    const existing = await getTenantSender(i.tenantId, 'whatsapp', 'inbox')
    if (existing?.provider === 'meta') old = (existing.meta ?? {}) as Record<string, any>
  } catch {
    /* nothing linked yet */
  }
  // A known number can fail fast on the PIN before the single-use code is spent.
  if (i.mode === 'cloud' && i.phoneNumberId && !(old && old.phone_number_id === i.phoneNumberId) && !/^\d{6}$/.test(i.pin ?? '')) throw new WhatsAppConnectError('Choose a 6-digit PIN for this number.')
  try {
    const token = await exchangeSignupCode(i.code, redirectCandidates(i))
    const dbg = await debugToken(token).catch(() => null)
    const granted = dbg?.wabaIds ?? []
    const { wabaId, phoneNumberId } = await resolveSignupIds(i, granted, token)
    const renew = !!old && old.phone_number_id === phoneNumberId
    if (i.mode === 'cloud' && !renew && !/^\d{6}$/.test(i.pin ?? '')) throw new WhatsAppConnectError('Choose a 6-digit PIN for this number.')
    if (granted.length && !granted.includes(wabaId)) throw new WhatsAppConnectError('This WhatsApp account was not shared during sign-up. Connect again and select it.')
    await subscribeApp(wabaId, token)
    const number = await getPhoneNumber(phoneNumberId, token)
    if (i.mode === 'cloud' && !renew) await registerNumber(phoneNumberId, token, i.pin!)
    const profile = await getBusinessProfile(phoneNumberId, token).catch(() => ({} as Awaited<ReturnType<typeof getBusinessProfile>>))
    const display = digits(number.display_phone_number || '')
    if (!display) throw new WhatsAppConnectError('Meta returned no phone number for this account.', 502)

    await saveTenantSender({
      tenantId: i.tenantId,
      channel: 'whatsapp',
      audience: 'inbox',
      provider: 'meta',
      sender: `+${display}`,
      config: { access_token: token, phone_number_id: phoneNumberId, waba_id: wabaId, mode: i.mode },
      createdBy: i.adminId,
      // Full ids: the webhook routes on them (the masked config hints keep only the last 4).
      extraMeta: {
        phone_number_id: phoneNumberId,
        waba_id: wabaId,
        verified_name: number.verified_name ?? null,
        quality: number.quality_rating ?? null,
        status: number.status ?? null,
        mode: i.mode,
        connected_at: renew ? old!.connected_at ?? new Date().toISOString() : new Date().toISOString(),
        connected_by: renew ? old!.connected_by ?? i.adminId : i.adminId,
        profile_picture_url: profile.profile_picture_url ?? null,
        about: profile.about ?? null,
        // The configuration's system-user token lapses after 60 days (debug_token says when).
        token_expires_at: expiryFrom(dbg?.expiresAt),
        token_renewed_at: new Date().toISOString(),
        ...(renew ? { sync_contacts: old!.sync_contacts ?? null, sync_history: old!.sync_history ?? null } : {}),
      },
    })

    await query(
      `INSERT INTO site_settings (key, value, updated_at) VALUES ($1, $2, NOW())
       ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = NOW() WHERE COALESCE(site_settings.value, '') = ''`,
      [STORE_WHATSAPP_KEY, display]
    ).catch(() => {})

    if (i.mode === 'coexistence' && !renew) {
      const sync: Record<string, string> = {}
      for (const [key, type] of [['sync_contacts', 'smb_app_state_sync'], ['sync_history', 'history']] as const) {
        try {
          await startAppSync(phoneNumberId, token, type)
          sync[key] = 'requested'
        } catch (e) {
          sync[key] = `failed: ${e instanceof Error ? e.message : 'error'}`.slice(0, 200)
        }
      }
      await updateSenderMeta(i.tenantId, 'whatsapp', 'inbox', sync).catch(() => {})
    }

    // Submitting the inbox templates to Meta takes a while; the page shows their counts as they come in.
    if (!renew) void resyncTemplates(i.tenantId).catch(e => console.error('[meta-connect] template sync failed', e instanceof Error ? e.message : e))
    return whatsappConnection(i.tenantId, i.viewer)
  } catch (e) {
    if (e instanceof MetaGraphError) console.error('[meta-connect] connect failed', { status: e.status, code: e.code, subcode: e.subcode, message: e.message, trace: e.traceId })
    throw friendly(e)
  }
}

/** Re-reads the number's name, quality, status, photo and about from Meta (best effort on the profile). */
export async function refreshProfile(tenantId: string): Promise<void> {
  const sender = await getTenantSender(tenantId, 'whatsapp', 'inbox')
  if (sender?.provider !== 'meta') throw new WhatsAppConnectError('No WhatsApp number is connected.', 404)
  const { access_token: token, phone_number_id: phoneId } = sender.config
  if (!token || !phoneId) throw new WhatsAppConnectError('No WhatsApp number is connected.', 404)
  try {
    const [number, profile] = await Promise.all([
      getPhoneNumber(phoneId, token),
      getBusinessProfile(phoneId, token).catch(() => ({} as Awaited<ReturnType<typeof getBusinessProfile>>)),
    ])
    await updateSenderMeta(tenantId, 'whatsapp', 'inbox', {
      verified_name: number.verified_name ?? null,
      quality: number.quality_rating ?? null,
      status: number.status ?? null,
      profile_picture_url: profile.profile_picture_url ?? null,
      about: profile.about ?? null,
    })
  } catch (e) {
    await reportMetaAuthError(e)
    throw friendly(e)
  }
}

/** Removes the store's own Meta number only; the number itself stays with the store on WhatsApp. */
export async function disconnectWhatsApp(tenantId: string): Promise<void> {
  const sender = await getTenantSender(tenantId, 'whatsapp', 'inbox')
  if (sender?.provider !== 'meta') throw new WhatsAppConnectError('No WhatsApp number is connected.', 404)
  const { access_token: token, waba_id: wabaId } = sender.config
  if (token && wabaId) await unsubscribeApp(wabaId, token).catch(() => {})
  await deleteTenantSender(tenantId, 'whatsapp', 'inbox')
}

/** Asks messaging-service to submit (or refresh) the inbox template set on the store's own WABA. */
export async function resyncTemplates(_tenantId: string, slug?: string): Promise<number> {
  const tenant = await messagingTenant()
  const res = await resilientFetch('messaging:sync', `${MESSAGING_URL}/wa/meta/templates/sync`, {
    method: 'POST',
    headers: { authorization: `Bearer ${serviceToken(tenant.tenantId, tenant.slug)}`, 'content-type': 'application/json' },
    body: JSON.stringify(slug ? { slug } : {}),
    cache: 'no-store',
    signal: AbortSignal.timeout(60_000),
  })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new WhatsAppConnectError(data?.message || data?.error || `Template sync failed (HTTP ${res.status})`, 502)
  return Array.isArray(data.templates) ? data.templates.length : 0
}
