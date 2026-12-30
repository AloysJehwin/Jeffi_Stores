'use client'

import { useState, useEffect } from 'react'
import { createPortal } from 'react-dom'
import { useRouter } from 'next/navigation'
import { Settings, X } from 'lucide-react'
import { useTranslations } from 'next-intl'
import { useCanWrite } from '@/contexts/AdminScopesContext'
import MetaAppCard from './MetaAppCard'
import OwnAppPanel from './integrations/OwnAppPanel'
import AdminSelect from './AdminSelect'
import { badgeCls } from '@/components/admin/kit/tones'
import { phoneIcon } from '@/components/admin/kit/phone-icon'
import { SP_API_HOSTS } from '@/lib/amazon/sp-api-hosts'
import { OAUTH_NETWORK_NAMES } from '@/lib/integrations/oauth-networks'
import { portalRoot } from '@/lib/shared/portal-root'
import Ltr from '@/components/ui/Ltr'

type IntegrationRow = { provider: string; label: string | null; status: string; meta: Record<string, any> }
type SocialRow = {
  provider: 'facebook' | 'instagram'
  page_name: string | null
  page_id?: string | null
  status: string
}
type OAuthInfo = { enabled: boolean; redirectUri: string; ownApp?: boolean; platformOwner?: boolean }
type MetaStatus = { pickPending?: boolean; missingPermissions?: string[] }
type OAuthMap = Partial<Record<'google_merchant' | 'amazon_seller' | 'meta', OAuthInfo>>
type Toast = { ok: boolean; text: string } | null
type SetToast = (toast: Toast) => void
type Translator = ReturnType<typeof useTranslations>

// Store-admin credentials popup. Opened by a gear button on /admin/merchant and /admin/amazon (google + amazon)
// and /admin/social-posts (meta). Each provider can connect by OAuth (when the platform app is
// configured) or by entering credentials directly. All fetches target the admin-scoped routes; the
// tenant is resolved from the admin host server-side, never sent from the client.

// Sign-in error code to its message id under integrations.popup.errors.
const ERROR_IDS: Record<string, string> = {
  not_configured: 'notConfigured',
  bad_state: 'badState',
  missing_params: 'missingParams',
  invalid_merchant_id: 'invalidMerchantId',
  scope_not_granted: 'scopeNotGranted',
  no_refresh_token: 'noRefreshToken',
  access_denied: 'accessDenied',
}

// The sign-ins this popup reports. Others land on the same pages (YouTube, Business Profile… on Social posts,
// as connected=1|0&network=..) and are reported by the page.
const SCOPE_PROVIDERS: Record<'merchant' | 'social', string[]> = { merchant: ['google', 'amazon'], social: ['meta'] }

function resultToast(scope: 'merchant' | 'social', t: Translator): Toast {
  const p = new URLSearchParams(window.location.search)
  const connected = p.get('connected')
  const provider = p.get('provider') || connected
  if (!connected || !provider || !SCOPE_PROVIDERS[scope].includes(provider)) return null
  const err = p.get('error')
  const name = OAUTH_NETWORK_NAMES[provider]
  if (connected === '0' || err) {
    const id = ERROR_IDS[err || '']
    // i18n-keys: admin.core.integrations.popup.errors.*
    const reason = id ? t(`integrations.popup.errors.${id}`) : String(err)
    return { ok: false, text: t('integrations.popup.connectFailed', { name, reason }) }
  }
  const reg = p.get('register_error')
  if (reg) return { ok: false, text: t('integrations.popup.syncNotEnabled', { name, reason: reg }) }
  if (p.get('pick')) return { ok: true, text: t('integrations.popup.choosePageToast') }
  return { ok: true, text: t('integrations.popup.connectedToast', { name }) }
}

export default function AdminIntegrationsPopup({
  scope,
  integrations,
  socialAccounts,
  oauth = {},
  meta = {},
}: {
  scope: 'merchant' | 'social'
  integrations: IntegrationRow[]
  socialAccounts: SocialRow[]
  oauth?: OAuthMap
  meta?: MetaStatus
}) {
  const router = useRouter()
  const t = useTranslations('admin.core')
  const tc = useTranslations('common')
  const canWrite = useCanWrite(scope === 'merchant' ? 'merchant_sync' : 'social')
  const [open, setOpen] = useState(false)
  const [toast, setToast] = useState<Toast>(null)

  useEffect(() => {
    if (new URLSearchParams(window.location.search).get('connect') === '1') setOpen(true)
    const result = resultToast(scope, t)
    if (!result) return
    setToast(result)
    setOpen(true)
    const url = new URL(window.location.href)
    for (const k of ['connected', 'error', 'provider', 'register_error', 'pick']) url.searchParams.delete(k)
    window.history.replaceState({}, '', url.toString())
  }, [scope, t])

  const google = integrations.find(i => i.provider === 'google_merchant')
  const amazon = integrations.find(i => i.provider === 'amazon_seller')
  const fb = socialAccounts.find(s => s.provider === 'facebook' && s.status === 'connected')
  const ig = socialAccounts.find(s => s.provider === 'instagram' && s.status === 'connected')
  const done = () => router.refresh()

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        title={t('integrations.popup.configureTitle')}
        className={`inline-flex items-center gap-1.5 px-3 h-control-sm rounded-lg border border-border-default text-foreground-secondary hover:bg-surface-secondary text-sm font-medium transition-colors ${phoneIcon}`}
      >
        <Settings className="w-4 h-4" /> {t('integrations.popup.configure')}
      </button>

      {/* At the page's root: on phones this button waits in the closed "…" menu, where nothing shows. */}
      {open && createPortal(
        <div
          className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-black/40 p-4 sm:p-8"
          onClick={() => setOpen(false)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label={scope === 'merchant' ? t('integrations.popup.marketplaceTitle') : t('integrations.popup.socialTitle')}
            className="w-full max-w-2xl rounded-2xl border border-border-default bg-surface-elevated shadow-xl"
            onClick={e => e.stopPropagation()}
          >
            <div className="flex items-center justify-between gap-2 border-b border-border-default px-4 py-4 sm:px-6">
              <h2 className="text-base font-bold text-foreground">
                {scope === 'merchant' ? t('integrations.popup.marketplaceTitle') : t('integrations.popup.socialTitle')}
              </h2>
              <button
                type="button"
                onClick={() => setOpen(false)}
                aria-label={tc('actions.close')}
                className="shrink-0 p-1 rounded-lg text-foreground-muted hover:bg-surface-secondary max-md:relative max-md:hit-44"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="space-y-4 p-4 sm:p-6">
              {toast && <Notice ok={toast.ok} text={toast.text} />}
              {scope === 'merchant' ? (
                <>
                  <GoogleCard
                    row={google}
                    oauth={oauth.google_merchant}
                    canWrite={canWrite}
                    onDone={done}
                    setToast={setToast}
                  />
                  <AmazonCard
                    row={amazon}
                    oauth={oauth.amazon_seller}
                    canWrite={canWrite}
                    onDone={done}
                    setToast={setToast}
                  />
                </>
              ) : (
                <MetaCard
                  fb={fb}
                  ig={ig}
                  oauth={oauth.meta}
                  status={meta}
                  canWrite={canWrite}
                  onDone={done}
                  setToast={setToast}
                />
              )}
            </div>
          </div>
        </div>,
        portalRoot()
      )}
    </>
  )
}

function Notice({ ok, text }: { ok: boolean; text: string }) {
  return (
    <div
      className={`rounded-xl border px-4 py-3 text-sm break-words ${
        ok
          ? 'border-green-200 dark:border-green-900/40 bg-green-50 dark:bg-green-900/20 text-green-700 dark:text-green-400'
          : 'border-red-200 dark:border-red-900/40 bg-red-50 dark:bg-red-900/20 text-red-700 dark:text-red-400'
      }`}
    >
      {text}
    </div>
  )
}

function StatusBadge({ connected }: { connected: boolean }) {
  const t = useTranslations('admin.core')
  return (
    <span className={`shrink-0 ${badgeCls(connected ? 'green' : 'muted')}`}>
      {connected ? t('integrations.popup.connected') : t('integrations.popup.notConnected')}
    </span>
  )
}

function CardShell({
  title,
  subtitle,
  connected,
  children,
}: {
  title: string
  subtitle: string
  connected: boolean
  children: React.ReactNode
}) {
  return (
    <div className="rounded-2xl border border-border-default bg-surface-secondary/40 p-4 sm:p-5 flex flex-col">
      <div className="flex items-start justify-between gap-3 mb-1">
        <h3 className="text-sm font-bold text-foreground">{title}</h3>
        <StatusBadge connected={connected} />
      </div>
      <p className="text-xs text-foreground-muted mb-4">{subtitle}</p>
      <div className="mt-auto space-y-3">{children}</div>
    </div>
  )
}

function Detail({ label, value }: { label: string; value?: string | null }) {
  if (!value) return null
  return (
    <div className="text-xs text-foreground-muted">
      {label}: <Ltr className="text-foreground font-medium font-mono break-all">{value}</Ltr>
    </div>
  )
}

// Shown when the platform has not set up the provider's OAuth app: tells the tenant to use manual
// entry, and the platform owner which redirect URI to register.
function OAuthUnavailable({ provider, oauth }: { provider: string; oauth?: OAuthInfo }) {
  const t = useTranslations('admin.core')
  return (
    <p className="text-xs text-foreground-muted">
      {t('integrations.popup.oauthUnavailable', { provider })}
      {oauth?.redirectUri && (
        <>
          {' '}
          {t.rich('integrations.popup.oauthRegister', {
            provider,
            redirectUri: oauth.redirectUri,
            mono: chunks => <Ltr className="font-mono break-all">{chunks}</Ltr>,
          })}
        </>
      )}
    </p>
  )
}

const btnSecondary =
  'px-4 h-control rounded-lg border border-border-default text-foreground-secondary hover:bg-surface-secondary disabled:opacity-40 text-sm font-medium transition-colors'
const btnPrimary =
  'inline-flex items-center px-4 h-control rounded-lg bg-accent-600 hover:bg-accent-700 disabled:opacity-40 text-white text-sm font-semibold transition-colors'
const inputCls =
  'w-full text-sm rounded-lg border border-border-default bg-surface-secondary px-3 h-control text-foreground'

function Field({ label, hint, children }: { label: string; hint?: string; children: React.ReactNode }) {
  return (
    <div>
      <label className="block text-xs font-medium text-foreground-muted mb-1">{label}</label>
      {children}
      {hint && <p className="mt-1 text-[11px] text-foreground-muted">{hint}</p>}
    </div>
  )
}

async function postJson(t: Translator, url: string, method: string, body?: unknown): Promise<{ ok: boolean; data: any }> {
  try {
    const res = await fetch(url, {
      method,
      headers: { 'Content-Type': 'application/json' },
      ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
    })
    const data = await res.json().catch(() => ({}))
    return { ok: res.ok, data }
  } catch {
    return { ok: false, data: { error: t('integrations.popup.networkError') } }
  }
}

function TestButton({ provider, setToast }: { provider: string; setToast: SetToast }) {
  const t = useTranslations('admin.core')
  const [busy, setBusy] = useState(false)
  async function run() {
    setBusy(true)
    setToast(null)
    const { ok, data } = await postJson(t, '/api/admin/integrations/test', 'POST', { provider })
    setToast({ ok: ok && !!data.ok, text: data.message || data.error || t('integrations.popup.testFailed') })
    setBusy(false)
  }
  return (
    <button type="button" onClick={run} disabled={busy} className={btnSecondary}>
      {busy ? t('integrations.shared.testing') : t('integrations.shared.testConnection')}
    </button>
  )
}

// One-time Merchant API registration of the connected account (also done on every Google sign-in),
// naming the admin who becomes its API developer.
function EnableMerchantApiButton({ setToast }: { setToast: SetToast }) {
  const t = useTranslations('admin.core')
  const [busy, setBusy] = useState(false)
  const [asking, setAsking] = useState(false)
  const [email, setEmail] = useState('')
  async function run() {
    setBusy(true)
    setToast(null)
    const { ok, data } = await postJson(t, '/api/admin/merchant/register', 'POST', { email })
    setToast({ ok: ok && !!data.ok, text: data.message || data.error || t('integrations.popup.enableSyncFailed') })
    setBusy(false)
    if (ok && data.ok) setAsking(false)
  }
  if (!asking)
    return (
      <button type="button" onClick={() => setAsking(true)} className={btnSecondary}>
        {t('integrations.popup.enableSync')}
      </button>
    )
  return (
    <div className="w-full flex flex-wrap items-center gap-2">
      <input
        type="email"
        value={email}
        onChange={e => setEmail(e.target.value)}
        placeholder={t('integrations.popup.adminEmailPlaceholder')}
        className="flex-1 min-w-[12rem] sm:min-w-[16rem] h-control rounded-lg border border-border-default bg-surface px-3 text-sm"
      />
      <button type="button" onClick={run} disabled={busy || !email.trim()} className={btnSecondary}>
        {busy ? t('integrations.popup.enabling') : t('integrations.popup.enable')}
      </button>
    </div>
  )
}

function DisconnectButton({
  url,
  body,
  onDone,
  setToast,
}: {
  url: string
  body?: unknown
  onDone: () => void
  setToast: SetToast
}) {
  const t = useTranslations('admin.core')
  const [busy, setBusy] = useState(false)
  const [confirm, setConfirm] = useState(false)
  async function disconnect() {
    setBusy(true)
    setToast(null)
    const { ok, data } = await postJson(t, url, 'DELETE', body)
    setToast(ok ? { ok: true, text: t('integrations.popup.disconnected') } : { ok: false, text: data.error || t('integrations.popup.disconnectFailed') })
    setBusy(false)
    setConfirm(false)
    if (ok) onDone()
  }
  return (
    <button
      type="button"
      onClick={() => (confirm ? disconnect() : setConfirm(true))}
      onBlur={() => setConfirm(false)}
      disabled={busy}
      className="px-4 h-control rounded-lg border border-red-300 dark:border-red-800 text-red-700 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-900/20 disabled:opacity-40 text-sm font-medium transition-colors"
    >
      {busy ? t('integrations.popup.removing') : confirm ? t('integrations.popup.confirmDisconnect') : t('integrations.popup.disconnect')}
    </button>
  )
}

function viaLabel(t: Translator, via: string | undefined, oauthName: string): string {
  return via === 'oauth' ? oauthName : t('integrations.popup.enteredManually')
}

function GoogleCard({
  row,
  oauth,
  canWrite,
  onDone,
  setToast,
}: {
  row?: IntegrationRow
  oauth?: OAuthInfo
  canWrite: boolean
  onDone: () => void
  setToast: SetToast
}) {
  const t = useTranslations('admin.core')
  const [manual, setManual] = useState(false)
  const [busy, setBusy] = useState(false)
  const [sa, setSa] = useState('')
  const [mode, setMode] = useState<'sa' | 'oauth'>('sa')
  const [own, setOwn] = useState({ client_id: '', client_secret: '', refresh_token: '' })
  const [merchantId, setMerchantId] = useState(row?.meta?.merchant_id ? String(row.meta.merchant_id) : '')
  const [dataSource, setDataSource] = useState('')
  const connected = !!row
  const validId = /^\d{5,20}$/.test(merchantId.trim())
  const ownReady = !!(own.client_id.trim() && own.client_secret.trim() && own.refresh_token.trim())

  async function save() {
    setBusy(true)
    setToast(null)
    const base = { merchant_id: merchantId.trim(), data_source: dataSource.trim() }
    const { ok, data } = await postJson(t, '/api/admin/integrations', 'POST', {
      provider: 'google_merchant',
      config: mode === 'oauth' ? { ...base, mode: 'oauth', ...own } : { ...base, service_account_json: sa },
    })
    setBusy(false)
    if (!ok) return setToast({ ok: false, text: data.error || t('integrations.popup.saveFailed') })
    setToast({ ok: true, text: t('integrations.popup.google.saved') })
    setManual(false)
    setSa('')
    setOwn({ client_id: '', client_secret: '', refresh_token: '' })
    onDone()
  }

  return (
    <CardShell title="Google Merchant Center" subtitle={t('integrations.popup.google.subtitle')} connected={connected}>
      {connected && (
        <div className="space-y-0.5">
          <Detail label={t('integrations.popup.google.merchantId')} value={row?.meta?.merchant_id} />
          <Detail
            label={t('integrations.popup.method')}
            value={
              row?.meta?.connected_via === 'oauth'
                ? t('integrations.popup.google.signIn')
                : row?.meta?.connected_via === 'own_oauth'
                  ? t('integrations.popup.google.ownClient')
                  : t('integrations.popup.google.serviceAccount')
            }
          />
          <Detail label={t('integrations.popup.google.serviceAccount')} value={row?.meta?.client_email} />
        </div>
      )}
      {!canWrite ? (
        <p className="text-xs text-foreground-muted">{t('integrations.popup.noPermission')}</p>
      ) : (
        <>
          <Field label={t('integrations.popup.google.centerId')} hint={t('integrations.popup.google.centerIdHint')}>
            <input
              dir="ltr"
              value={merchantId}
              onChange={e => setMerchantId(e.target.value)}
              inputMode="numeric"
              placeholder="123456789"
              className={inputCls}
            />
          </Field>
          {oauth?.enabled ? null : <OAuthUnavailable provider="Google" oauth={oauth} />}
          <div className="flex flex-wrap items-center gap-2">
            {oauth?.enabled && (
              <a
                href={validId ? `/api/admin/integrations/google/connect?merchant_id=${merchantId.trim()}` : undefined}
                aria-disabled={!validId}
                className={`${btnPrimary} ${validId ? '' : 'pointer-events-none opacity-40'}`}
              >
                {connected ? t('integrations.popup.google.reconnect') : t('integrations.popup.google.connect')}
              </a>
            )}
            <button type="button" onClick={() => setManual(o => !o)} className={btnSecondary}>
              {manual ? t('integrations.popup.hideManual') : t('integrations.popup.google.useOwn')}
            </button>
            {connected && <TestButton provider="google_merchant" setToast={setToast} />}
            {connected && row?.meta?.connected_via === 'oauth' && <EnableMerchantApiButton setToast={setToast} />}
            {connected && (
              <DisconnectButton
                url="/api/admin/integrations"
                body={{ provider: 'google_merchant' }}
                onDone={onDone}
                setToast={setToast}
              />
            )}
          </div>
          {manual && (
            <div className="space-y-3 rounded-xl border border-border-default bg-surface-elevated p-4">
              <div className="flex flex-wrap gap-2">
                {(['sa', 'oauth'] as const).map(m => (
                  <button
                    key={m}
                    type="button"
                    onClick={() => setMode(m)}
                    aria-pressed={mode === m}
                    className={mode === m ? btnPrimary : btnSecondary}
                  >
                    {m === 'sa' ? t('integrations.popup.google.serviceAccount') : t('integrations.popup.google.ownClient')}
                  </button>
                ))}
              </div>
              {mode === 'sa' ? (
                <Field
                  label={t('integrations.popup.google.keyLabel')}
                  hint={t('integrations.popup.google.keyHint')}
                >
                  <textarea
                    dir="ltr"
                    value={sa}
                    onChange={e => setSa(e.target.value)}
                    rows={5}
                    placeholder='{ "type": "service_account", ... }'
                    className="w-full text-xs font-mono rounded-lg border border-border-default bg-surface-secondary px-3 py-2 text-foreground"
                  />
                </Field>
              ) : (
                <>
                  <p className="text-[11px] text-foreground-muted">
                    {t('integrations.popup.google.ownClientHelp', {
                      playground: 'https://developers.google.com/oauthplayground',
                      scope: 'https://www.googleapis.com/auth/content',
                    })}
                  </p>
                  {(
                    [
                      ['client_id', t('integrations.popup.google.clientId'), false],
                      ['client_secret', t('integrations.popup.google.clientSecret'), true],
                      ['refresh_token', t('integrations.popup.refreshToken'), true],
                    ] as const
                  ).map(([k, label, secret]) => (
                    <Field key={k} label={label}>
                      <input
                        value={own[k]}
                        onChange={e => setOwn(o => ({ ...o, [k]: e.target.value }))}
                        type={secret ? 'password' : 'text'}
                        autoComplete="off"
                        className={inputCls}
                      />
                    </Field>
                  ))}
                </>
              )}
              <Field
                label={t('integrations.popup.google.dataSource')}
                hint={t('integrations.popup.google.dataSourceHint')}
              >
                <input value={dataSource} onChange={e => setDataSource(e.target.value)} className={inputCls} />
              </Field>
              <button onClick={save} disabled={busy || !validId || (mode === 'sa' ? !sa.trim() : !ownReady)} className={btnPrimary}>
                {busy ? t('integrations.shared.saving') : t('integrations.shared.saveCredentials')}
              </button>
            </div>
          )}
        </>
      )}
      <OwnAppPanel family="google" onChange={onDone} />
    </CardShell>
  )
}

const AMAZON_EMPTY = { client_id: '', client_secret: '', refresh_token: '', seller_id: '', marketplace_id: '', sp_api_host: '' }
const SP_API_HOST_OPTIONS = SP_API_HOSTS.map(h => ({ value: h.value, label: h.label }))

function AmazonCard({
  row,
  oauth,
  canWrite,
  onDone,
  setToast,
}: {
  row?: IntegrationRow
  oauth?: OAuthInfo
  canWrite: boolean
  onDone: () => void
  setToast: SetToast
}) {
  const t = useTranslations('admin.core')
  const [manual, setManual] = useState(false)
  const [busy, setBusy] = useState(false)
  const [f, setF] = useState(AMAZON_EMPTY)
  const connected = !!row
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement>) =>
    setF(p => ({ ...p, [k]: e.target.value }))

  async function save() {
    setBusy(true)
    setToast(null)
    const config: Record<string, string> = Object.fromEntries(Object.entries(f).map(([k, v]) => [k, v.trim()]))
    if (!config.marketplace_id) delete config.marketplace_id
    if (!config.sp_api_host) delete config.sp_api_host
    const { ok, data } = await postJson(t, '/api/admin/integrations', 'POST', { provider: 'amazon_seller', config })
    setBusy(false)
    if (!ok) return setToast({ ok: false, text: data.error || t('integrations.popup.saveFailed') })
    setToast({ ok: true, text: t('integrations.popup.amazon.saved') })
    setManual(false)
    setF(AMAZON_EMPTY)
    onDone()
  }

  const fields: Array<{ k: Exclude<keyof typeof f, 'sp_api_host'>; label: string; hint?: string; secret?: boolean }> = [
    {
      k: 'seller_id',
      label: t('integrations.popup.amazon.sellerIdToken'),
      hint: t('integrations.popup.amazon.sellerIdHint'),
    },
    { k: 'client_id', label: t('integrations.popup.amazon.clientId'), hint: t('integrations.popup.amazon.clientIdHint') },
    { k: 'client_secret', label: t('integrations.popup.amazon.clientSecret'), secret: true },
    {
      k: 'refresh_token',
      label: t('integrations.popup.refreshToken'),
      hint: t('integrations.popup.amazon.refreshTokenHint'),
      secret: true,
    },
    { k: 'marketplace_id', label: t('integrations.popup.amazon.marketplaceIdOptional'), hint: t('integrations.popup.amazon.marketplaceIdHint') },
  ]

  return (
    <CardShell title="Amazon Seller" subtitle={t('integrations.popup.amazon.subtitle')} connected={connected}>
      {connected && (
        <div className="space-y-0.5">
          <Detail label={t('integrations.popup.amazon.sellerId')} value={row?.meta?.seller_id} />
          <Detail label={t('integrations.popup.amazon.marketplace')} value={row?.meta?.marketplace_id} />
          <Detail label={t('integrations.popup.amazon.apiEndpoint')} value={SP_API_HOSTS.find(h => h.value === row?.meta?.sp_api_host)?.label} />
          <Detail label={t('integrations.popup.method')} value={viaLabel(t, row?.meta?.connected_via, t('integrations.popup.amazon.authorization'))} />
        </div>
      )}
      {!canWrite ? (
        <p className="text-xs text-foreground-muted">{t('integrations.popup.noPermission')}</p>
      ) : (
        <>
          {oauth?.enabled ? null : <OAuthUnavailable provider="Amazon" oauth={oauth} />}
          <div className="flex flex-wrap items-center gap-2">
            {oauth?.enabled && (
              <a href="/api/admin/integrations/amazon/connect" className={btnPrimary}>
                {connected ? t('integrations.popup.amazon.reconnect') : t('integrations.popup.amazon.connect')}
              </a>
            )}
            <button type="button" onClick={() => setManual(o => !o)} className={btnSecondary}>
              {manual ? t('integrations.popup.hideManual') : t('integrations.popup.amazon.enterCredentials')}
            </button>
            {connected && <TestButton provider="amazon_seller" setToast={setToast} />}
            {connected && (
              <DisconnectButton
                url="/api/admin/integrations"
                body={{ provider: 'amazon_seller' }}
                onDone={onDone}
                setToast={setToast}
              />
            )}
          </div>
          {manual && (
            <div className="space-y-3 rounded-xl border border-border-default bg-surface-elevated p-4">
              {fields.map(fl => (
                <Field key={fl.k} label={fl.label} hint={fl.hint}>
                  <input
                    value={f[fl.k]}
                    onChange={set(fl.k)}
                    type={fl.secret ? 'password' : 'text'}
                    autoComplete="off"
                    className={inputCls}
                  />
                </Field>
              ))}
              <Field label={t('integrations.popup.amazon.spApiEndpoint')} hint={t('integrations.popup.amazon.spApiEndpointHint')}>
                <AdminSelect
                  ariaLabel={t('integrations.popup.amazon.spApiEndpoint')}
                  value={f.sp_api_host}
                  options={[{ value: '', label: t('integrations.popup.amazon.platformDefault') }, ...SP_API_HOST_OPTIONS]}
                  onChange={v => setF(p => ({ ...p, sp_api_host: v }))}
                />
              </Field>
              <button
                onClick={save}
                disabled={busy || !f.client_id || !f.client_secret || !f.refresh_token || !f.seller_id}
                className={btnPrimary}
              >
                {busy ? t('integrations.shared.saving') : t('integrations.shared.saveCredentials')}
              </button>
            </div>
          )}
        </>
      )}
      <OwnAppPanel family="amazon_seller" onChange={onDone} />
    </CardShell>
  )
}

type PickPage = { id: string; name: string; instagram: boolean }

// After a Facebook sign-in that can reach several Pages: choose the one to post to.
function PagePicker({ onDone, setToast }: { onDone: () => void; setToast: SetToast }) {
  const t = useTranslations('admin.core')
  const [pages, setPages] = useState<PickPage[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  useEffect(() => {
    postJson(t, '/api/admin/social/meta', 'GET').then(({ ok, data }) => {
      if (!ok) return setError(data.error || t('integrations.popup.meta.listFailed'))
      setPages(data.pages ?? [])
      if (data.error) setError(data.error)
    })
  }, [t])

  async function pick(p: PickPage) {
    setBusy(p.id)
    setToast(null)
    const { ok, data } = await postJson(t, '/api/admin/social/meta', 'POST', { pageId: p.id })
    setBusy(null)
    if (!ok) return setToast({ ok: false, text: data.error || t('integrations.popup.meta.savePageFailed') })
    const name = data.page_name || p.name
    setToast({ ok: true, text: data.instagram ? t('integrations.popup.meta.connectedToInstagram', { name }) : t('integrations.popup.meta.connectedTo', { name }) })
    onDone()
  }

  async function startOver() {
    setBusy('cancel')
    await postJson(t, '/api/admin/social/meta', 'DELETE')
    setBusy(null)
    onDone()
  }

  if (!pages && !error) return <p className="text-xs text-foreground-muted">{t('integrations.popup.meta.loadingPages')}</p>
  return (
    <div className="space-y-2 rounded-xl border border-border-default bg-surface-elevated p-4">
      <p className="text-sm font-medium text-foreground">{t('integrations.popup.meta.choosePage')}</p>
      {error && <p className="text-xs text-red-600 dark:text-red-400 break-words">{error}</p>}
      {pages?.length === 0 && !error && <p className="text-xs text-foreground-muted">{t('integrations.popup.meta.noPages')}</p>}
      {pages?.map(p => (
        <button
          key={p.id}
          type="button"
          disabled={!!busy}
          onClick={() => pick(p)}
          className="flex w-full items-center justify-between gap-3 rounded-lg border border-border-default px-3 py-2 max-md:min-h-control text-start text-sm hover:bg-surface-secondary disabled:opacity-40"
        >
          <span className="min-w-0 truncate" title={p.name || p.id}>{busy === p.id ? t('integrations.shared.saving') : p.name || p.id}</span>
          <span className="shrink-0 text-xs text-foreground-muted">{p.instagram ? t('integrations.popup.meta.withInstagram') : t('integrations.popup.meta.noInstagram')}</span>
        </button>
      ))}
      <button type="button" className="text-xs underline" disabled={!!busy} onClick={startOver}>
        {t('integrations.popup.meta.startOver')}
      </button>
    </div>
  )
}

function MetaCard({
  fb,
  ig,
  oauth,
  status,
  canWrite,
  onDone,
  setToast,
}: {
  fb?: SocialRow
  ig?: SocialRow
  oauth?: OAuthInfo
  status: MetaStatus
  canWrite: boolean
  onDone: () => void
  setToast: SetToast
}) {
  const t = useTranslations('admin.core')
  const [manual, setManual] = useState(false)
  const [busy, setBusy] = useState(false)
  const [f, setF] = useState({ page_id: '', access_token: '', ig_user_id: '' })
  const connected = !!fb || !!ig
  const missing = connected ? (status.missingPermissions ?? []) : []
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement>) =>
    setF(p => ({ ...p, [k]: e.target.value }))

  async function save() {
    setBusy(true)
    setToast(null)
    const { ok, data } = await postJson(t, '/api/admin/social/accounts', 'POST', {
      page_id: f.page_id.trim(),
      access_token: f.access_token.trim(),
      ig_user_id: f.ig_user_id.trim(),
    })
    setBusy(false)
    if (!ok) return setToast({ ok: false, text: data.error || t('integrations.popup.saveFailed') })
    const name = data.page_name
    setToast({
      ok: true,
      text: !name
        ? data.instagram
          ? t('integrations.popup.meta.connectedPageInstagram')
          : t('integrations.popup.meta.connectedPage')
        : data.instagram
          ? t('integrations.popup.meta.connectedToInstagram', { name })
          : t('integrations.popup.meta.connectedTo', { name }),
    })
    setManual(false)
    setF({ page_id: '', access_token: '', ig_user_id: '' })
    onDone()
  }

  return (
    <CardShell
      title="Meta (Facebook & Instagram)"
      subtitle={t('integrations.popup.meta.subtitle')}
      connected={connected}
    >
      <div className="space-y-0.5">
        <Detail label={t('integrations.popup.meta.facebookPage')} value={fb ? fb.page_name || fb.page_id || t('integrations.popup.connected') : null} />
        <Detail label="Instagram" value={ig ? t('integrations.popup.meta.linkedVia', { page: ig.page_name || t('integrations.popup.meta.page') }) : null} />
      </div>
      {missing.length > 0 && (
        <p className="rounded-lg border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-900/20 px-3 py-2 text-xs text-amber-800 dark:text-amber-300 break-words">
          {t('integrations.popup.meta.missingPermissions', { permissions: missing.join(', ') })}
        </p>
      )}
      {!canWrite ? (
        <p className="text-xs text-foreground-muted">{t('integrations.popup.noPermission')}</p>
      ) : (
        <>
          {status.pickPending && <PagePicker onDone={onDone} setToast={setToast} />}
          {oauth?.enabled ? null : <OAuthUnavailable provider="Facebook" oauth={oauth} />}
          <div className="flex flex-wrap items-center gap-2">
            {oauth?.enabled && (
              <button
                type="button"
                onClick={() => {
                  window.location.href = '/api/admin/social/connect/facebook'
                }}
                className={btnPrimary}
              >
                {connected ? t('integrations.popup.meta.reconnect') : t('integrations.popup.meta.connect')}
              </button>
            )}
            <button type="button" onClick={() => setManual(o => !o)} className={btnSecondary}>
              {manual ? t('integrations.popup.hideManual') : t('integrations.popup.meta.enterToken')}
            </button>
            {connected && <TestButton provider="meta" setToast={setToast} />}
            {connected && <DisconnectButton url="/api/admin/social/accounts" onDone={onDone} setToast={setToast} />}
          </div>
          {manual && (
            <div className="space-y-3 rounded-xl border border-border-default bg-surface-elevated p-4">
              <Field label={t('integrations.popup.meta.pageId')} hint={t('integrations.popup.meta.pageIdHint')}>
                <input value={f.page_id} onChange={set('page_id')} inputMode="numeric" className={inputCls} />
              </Field>
              <Field
                label={t('integrations.popup.meta.token')}
                hint={t('integrations.popup.meta.tokenHint')}
              >
                <input
                  value={f.access_token}
                  onChange={set('access_token')}
                  type="password"
                  autoComplete="off"
                  className={inputCls}
                />
              </Field>
              <Field label={t('integrations.popup.meta.igId')} hint={t('integrations.popup.meta.igIdHint')}>
                <input value={f.ig_user_id} onChange={set('ig_user_id')} inputMode="numeric" className={inputCls} />
              </Field>
              <button
                onClick={save}
                disabled={busy || !f.page_id.trim() || !f.access_token.trim()}
                className={btnPrimary}
              >
                {busy ? t('integrations.shared.checking') : t('integrations.popup.meta.saveAndVerify')}
              </button>
            </div>
          )}
          {!oauth?.platformOwner && <MetaAppCard own={oauth?.ownApp} canWrite={canWrite} onChanged={onDone} />}
        </>
      )}
    </CardShell>
  )
}
