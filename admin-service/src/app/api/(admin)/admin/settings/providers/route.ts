import { NextRequest, NextResponse } from 'next/server'
import { getTranslations } from 'next-intl/server'
import { requireAdminScope } from '@/lib/auth/jwt'
import { isPlatformOwner } from '@/lib/auth/scopes'
import { controlPlanePool } from '@/lib/tenant-registry'
import { resolveTenantId } from '@/lib/tenancy/tenant-context'
import { getSmsDltConfig, invalidateSmsDltConfig } from '@/lib/providers/sms-dlt'
import {
  PLATFORM_ONLY_PROVIDER_KEYS,
  PROVIDER_SETTING_KEYS,
  STORE_EDITABLE_PROVIDER_KEYS,
  type ProviderSettingKey,
  clearProviderSetting,
  listProviderSettings,
  normalizeWithRegistry,
  setProviderSetting,
} from '@/lib/providers/policy'
import { messagingEffective, messagingProviderReadiness } from '@/lib/shared/messaging'
import { aiGatewayHeaders, aiGatewayUrl } from '@/lib/shared/ai-client'
import { onControllerHost } from '@/lib/controller-auth/gate'
import { getVoiceConfigView, voiceSecretsStatus, type VoiceConfigView } from '@/lib/providers/voice-config'

export const dynamic = 'force-dynamic'

// Settings → Providers. Changes come only from the controller (the platform default or one store's overrides);
// every admin panel, the flagship's and each store's, shows the current configuration read-only. No credential
// is accepted or returned. Secret names and presence, env var names, key fallbacks, voice and DLT config go to the
// controller only.

/** Writes off controller.<root>: refused, since the admin panels show providers read-only. */
const readOnlyHere = async (req: NextRequest) => {
  if (onControllerHost(req)) return null
  const t = await getTranslations('admin.core')
  return NextResponse.json({ error: t('api.settings.providers.changedInController') }, { status: 403 })
}

const UUID = /^[0-9a-f-]{36}$/i
const keyOf = (v: unknown) => PROVIDER_SETTING_KEYS.find(k => k === v) as ProviderSettingKey | undefined
const MESSAGING_KEYS: ProviderSettingKey[] = ['sms_provider', 'whatsapp_provider']

type Actor = { admin: { adminId?: string; email?: string; role: string; scopes: string[] }; flagship: boolean; tenantId: string | null }

/** Flagship platform owner (tenantId null) or a store admin (its own tenant id); else a refusal. */
async function actor(scope: 'credentials:read' | 'credentials:write', req: NextRequest): Promise<Actor | NextResponse> {
  const admin = await requireAdminScope(req, scope)
  if (admin instanceof NextResponse) return admin
  const tenant = await resolveTenantId().catch(() => 'unknown' as const)
  if (!tenant) {
    if (!isPlatformOwner(admin.role)) {
      const t = await getTranslations('admin.core')
      return NextResponse.json({ error: t('api.common.forbidden') }, { status: 403 })
    }
    return { admin, flagship: true, tenantId: null }
  }
  if (tenant === 'unknown') {
    const t = await getTranslations('admin.core')
    return NextResponse.json({ error: t('api.common.forbidden') }, { status: 403 })
  }
  return { admin, flagship: false, tenantId: tenant }
}

/** tenantId: null/absent = platform default; else a store uuid. undefined = invalid. */
function scopeOf(v: unknown): string | null | undefined {
  if (v == null || v === '') return null
  return typeof v === 'string' && UUID.test(v) ? v : undefined
}

type Gateway = { gateway: any | null; gatewayError?: string }

async function gatewayProviders(): Promise<Gateway> {
  const base = aiGatewayUrl()
  try {
    const r = await fetch(`${base}/v1/providers`, { headers: aiGatewayHeaders(), signal: AbortSignal.timeout(5000), cache: 'no-store' })
    if (!r.ok) {
      const t = await getTranslations('admin.core')
      return { gateway: null, gatewayError: t('api.settings.providers.gatewayHttp', { status: r.status }) }
    }
    return { gateway: await r.json() }
  } catch (err: any) {
    const t = await getTranslations('admin.core')
    const gatewayError = err?.message
      ? t('api.settings.providers.gatewayUnreachable', { reason: err.message })
      : t('api.settings.providers.gatewayRequestFailed')
    return { gateway: null, gatewayError }
  }
}

const GATEWAY_CAPS = ['text', 'image', 'video', 'stt', 'tts', 'embed']

/** The gateway report as an admin panel may see it: each provider's yes/no and models, and the default orders. */
function panelGateway(gw: any | null) {
  if (!gw) return gw
  const row = ({ name, label, configured, healthy, models }: any) => ({ name, ...(label ? { label } : {}), configured, healthy, models })
  return Object.fromEntries([...GATEWAY_CAPS.filter(c => Array.isArray(gw[c])).map(c => [c, gw[c].map(row)]), ['defaults', gw.defaults]])
}

/** The platform's own call account and DLT ids. */
const CONTROLLER_SETTINGS = ['voice_config', 'sms_dlt_entity_id', 'sms_dlt_sender_ids']

const configured = (list: unknown, name: string): boolean =>
  Array.isArray(list) && list.some((p: any) => p?.name === name && p?.configured)

// unknown: the gateway didn't answer, so its providers' keys can't be judged (not the same as missing).
type Secret = { name: string; group: 'ai' | 'messaging' | 'calling' | 'voice'; present: boolean; unknown?: boolean; provider?: string }

function aiSecrets(gw: any | null): Secret[] {
  const any = (name: string, ...caps: string[]) => caps.some(c => configured(gw?.[c], name))
  const mk = (name: string, present: boolean): Secret => (gw ? { name, group: 'ai', present } : { name, group: 'ai', present: false, unknown: true })
  return [
    mk('AZURE_OPENAI_API_KEY', any('azure', 'text', 'embed', 'image', 'video')),
    mk('GOOGLE_AI_API_KEY', any('google', 'image', 'video')),
    mk('REPLICATE_API_TOKEN', any('replicate', 'image', 'video')),
    mk('SARVAM_API_KEY', any('sarvam', 'stt', 'tts')),
    mk('Anthropic federation', any('anthropic', 'text')),
  ]
}

function messagingSecrets(): Secret[] {
  const has = (n: string) => !!(process.env[n] || '').trim()
  return [
    { name: 'TWILIO_ACCOUNT_SID', group: 'messaging', present: has('TWILIO_ACCOUNT_SID') },
    { name: 'TWILIO_AUTH_TOKEN', group: 'messaging', present: has('TWILIO_AUTH_TOKEN') },
    { name: 'AWS (platform role)', group: 'messaging', present: true },
  ]
}

/** The voice view in the shape the Providers page reads: V2's per-part readiness folded into each part. */
function pageVoice(v: VoiceConfigView) {
  return {
    provider: v.provider,
    exotel: { ...v.exotel, configured: v.parts.exotel },
    twilioTest: { ...v.twilioTest, configured: v.parts.twilio },
    testNumbers: v.testNumbers,
    sarvam: { ...v.sarvam, configured: v.parts.sarvam },
    speech: v.speech,
    azureSpeech: { ...v.azureSpeech, configured: v.parts.azure },
    llmModel: v.llmModel,
    anthropic: { federation: !!v.anthropicIdentity, configured: v.parts.claude },
    ready: v.ready,
  }
}

async function voiceParts(): Promise<{ secrets: Secret[]; voice: ReturnType<typeof pageVoice> | null }> {
  const voice = await getVoiceConfigView().then(pageVoice).catch(() => null)
  return { secrets: voiceSecretsStatus(!!voice?.anthropic.configured), voice }
}

/** Which provider sends per channel, without the env var names it needs: all an admin panel may see. */
const withoutEnvNames = (e: ReturnType<typeof messagingEffective>) =>
  Object.fromEntries(Object.entries(e).map(([ch, { chosen, effective, fellBack }]) => [ch, { chosen, effective, fellBack }]))

const asMap = (rows: { key: string; value: unknown }[]) => Object.fromEntries(rows.map(r => [r.key, r.value]))

export async function GET(req: NextRequest) {
  const a = await actor('credentials:read', req)
  if (a instanceof NextResponse) return a
  const asked = scopeOf(req.nextUrl.searchParams.get('tenant'))
  if (asked === undefined) {
    const t = await getTranslations('admin.core')
    return NextResponse.json({ error: t('api.settings.providers.invalidTenant') }, { status: 400 })
  }
  const tenantId = a.flagship ? asked : a.tenantId
  const controller = onControllerHost(req)
  const canWrite = controller && !(await requireAdminScope(req, 'credentials:write').then(r => r instanceof NextResponse))
  try {
    const cp = controlPlanePool()
    const [rows, gw, prices, tenants, name] = await Promise.all([
      listProviderSettings(),
      gatewayProviders(),
      cp.query(
        `SELECT capability, provider, model, unit_type, price_inr FROM ai_price_list WHERE active ORDER BY capability, provider, model, unit_type`
      ),
      a.flagship ? cp.query(`SELECT id, slug, display_name FROM tenants WHERE status NOT IN ('terminated','rejected') ORDER BY display_name`) : null,
      tenantId ? cp.query(`SELECT display_name FROM tenants WHERE id = $1::uuid`, [tenantId]) : null,
    ])
    const platform = asMap(rows.filter(r => !r.tenant_id))
    const own = tenantId ? asMap(rows.filter(r => r.tenant_id === tenantId)) : {}
    // A store never sees the flagship-only keys (voice, DLT ids); the platform's own account details are the controller's.
    const may = (k: string) =>
      a.flagship
        ? controller || !CONTROLLER_SETTINGS.includes(k)
        : STORE_EDITABLE_PROVIDER_KEYS.includes(k as ProviderSettingKey) || MESSAGING_KEYS.includes(k as ProviderSettingKey)
    const visible = (m: Record<string, unknown>) => Object.fromEntries(Object.entries(m).filter(([k]) => may(k)))
    // An admin panel is told only that the gateway did not answer; the controller sees why.
    let gatewayError = gw.gatewayError
    if (gatewayError && !controller) {
      const t = await getTranslations('admin.core')
      gatewayError = t('api.settings.providers.gatewayNoAnswer')
    }
    const body: Record<string, unknown> = {
      scope: tenantId
        ? { kind: 'store', tenantId, tenantName: (name?.rows[0] as any)?.display_name ?? undefined }
        : { kind: 'platform' },
      canEdit: {
        messaging: a.flagship && canWrite,
        calling: a.flagship && canWrite && !tenantId,
        ai: canWrite,
        // Exotel, the Twilio test line, call voice and DLT: platform settings (voice_config, sms_dlt_*), like calling.
        integrations: a.flagship && canWrite && !tenantId,
      },
      settings: visible(tenantId ? { ...platform, ...own } : platform),
      inherited: tenantId ? visible(platform) : {},
      overridden: Object.keys(visible(own)),
      gateway: controller ? gw.gateway : panelGateway(gw.gateway),
      ...(gatewayError ? { gatewayError } : {}),
      prices: prices.rows,
      messaging: messagingProviderReadiness(),
    }
    // What actually sends per channel for the scope shown (its settings, else Twilio); a store's own sender rows aren't in this.
    const shown = body.settings as Record<string, unknown>
    const effective = messagingEffective({ sms: shown.sms_provider as string, whatsapp: shown.whatsapp_provider as string })
    body.messagingEffective = controller ? effective : withoutEnvNames(effective)
    if (a.flagship) body.tenants = tenants?.rows ?? []
    if (a.flagship && controller) {
      // The DLT ids SMS actually uses: the settings rows, else the AWS_SMS_DLT_* env fallback.
      const [v, dlt] = await Promise.all([voiceParts(), getSmsDltConfig(null, { fresh: true }).catch(() => null)])
      if (dlt) body.dlt = dlt
      const seen = new Set<string>()
      body.secrets = [...aiSecrets(gw.gateway), ...messagingSecrets(), ...v.secrets].filter(s => !seen.has(s.name) && seen.add(s.name))
      body.voice = v.voice
    }
    return NextResponse.json(body)
  } catch (err: any) {
    const t = await getTranslations('admin.core')
    return NextResponse.json({ error: err?.message || t('api.common.serverError') }, { status: 500 })
  }
}

export async function PUT(req: NextRequest) {
  const a = await actor('credentials:write', req)
  if (a instanceof NextResponse) return a
  const ro = await readOnlyHere(req)
  if (ro) return ro
  const b = await req.json().catch(() => ({}))
  const key = keyOf(b.key)
  const tenantId = a.flagship ? scopeOf(b.tenantId) : a.tenantId
  if (!key || tenantId === undefined) {
    const t = await getTranslations('admin.core')
    return NextResponse.json({ error: t('api.settings.providers.keyAndTenantOrNull') }, { status: 400 })
  }
  if (!a.flagship && (!STORE_EDITABLE_PROVIDER_KEYS.includes(key) || (b.tenantId && b.tenantId !== a.tenantId))) {
    const t = await getTranslations('admin.core')
    return NextResponse.json({ error: t('api.common.forbidden') }, { status: 403 })
  }
  if (tenantId && PLATFORM_ONLY_PROVIDER_KEYS.includes(key)) {
    const t = await getTranslations('admin.core')
    return NextResponse.json({ error: t('api.settings.providers.platformOnlyKey', { key }) }, { status: 400 })
  }
  const value = await normalizeWithRegistry(key, b.value)
  if (value === null) {
    const t = await getTranslations('admin.core')
    return NextResponse.json({ error: t('api.settings.providers.invalidValue', { key }) }, { status: 400 })
  }
  try {
    await setProviderSetting(tenantId, key, value, a.admin.email || a.admin.adminId || null)
    invalidateSmsDltConfig()
    return NextResponse.json({ ok: true, tenantId, key, value })
  } catch (err: any) {
    if (err?.code === '23503') {
      const t = await getTranslations('admin.core')
      return NextResponse.json({ error: t('api.settings.providers.unknownStore') }, { status: 400 })
    }
    const t = await getTranslations('admin.core')
    return NextResponse.json({ error: err?.message || t('api.common.serverError') }, { status: 500 })
  }
}

export async function DELETE(req: NextRequest) {
  const a = await actor('credentials:write', req)
  if (a instanceof NextResponse) return a
  const ro = await readOnlyHere(req)
  if (ro) return ro
  const sp = req.nextUrl.searchParams
  const key = keyOf(sp.get('key'))
  const tenantId = a.flagship ? scopeOf(sp.get('tenantId')) : a.tenantId
  if (!key || tenantId === undefined) {
    const t = await getTranslations('admin.core')
    return NextResponse.json({ error: t('api.settings.providers.keyAndTenantOrNone') }, { status: 400 })
  }
  if (!a.flagship && (!STORE_EDITABLE_PROVIDER_KEYS.includes(key) || (sp.get('tenantId') && sp.get('tenantId') !== a.tenantId))) {
    const t = await getTranslations('admin.core')
    return NextResponse.json({ error: t('api.common.forbidden') }, { status: 403 })
  }
  try {
    const removed = await clearProviderSetting(tenantId, key)
    invalidateSmsDltConfig()
    return NextResponse.json({ ok: true, removed })
  } catch (err: any) {
    const t = await getTranslations('admin.core')
    return NextResponse.json({ error: err?.message || t('api.common.serverError') }, { status: 500 })
  }
}
