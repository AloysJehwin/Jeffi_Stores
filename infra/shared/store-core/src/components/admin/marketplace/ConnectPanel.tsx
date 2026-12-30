'use client'

import { useState } from 'react'
import { useTranslations } from 'next-intl'
import { KeyRound, LogIn, PackagePlus, RefreshCw, Unplug } from 'lucide-react'
import AdminSelect from '@/components/admin/AdminSelect'
import IconButton from '@/components/ui/IconButton'
import { CopyValue } from '@/components/admin/kit/actions'
import { Badge, api, btnGhost, btnPrimary, when, type Tone } from '@/components/admin/channels/ui'
import { fieldInputCls } from '@/components/admin/kit'
import { useActionToast } from '@/components/admin/kit/toast'
import OwnAppPanel from '@/components/admin/integrations/OwnAppPanel'
import EbaySetup from './EbaySetup'
import type { MarketplaceConnectionStatus } from '@/lib/marketplace/connection-route'
import { CHANNEL_LABEL } from '@/lib/marketplace/types'
import { consoleApiBase } from '@/lib/marketplace/channels'

type Channel = MarketplaceConnectionStatus['channel']
type Mode = 'mock' | 'sandbox' | 'live'

const LABEL: Record<Channel, string> = CHANNEL_LABEL
const MODES: Mode[] = ['mock', 'sandbox', 'live']
// AJIO has no seller API: live means its real reports and files, with nothing sent to AJIO.
const FILE_MODES: Mode[] = ['mock', 'live']
const MODE_TONE: Record<Mode, Tone> = { mock: 'muted', sandbox: 'amber', live: 'green' }

function ModeBadge({ mode }: { mode: Mode }) {
  const t = useTranslations('admin.marketing')
  // i18n-keys: admin.marketing.marketplace.mode.*
  return <Badge tone={MODE_TONE[mode]}>{t(`marketplace.mode.${mode}`)}</Badge>
}

export const modeBadge = (mode: Mode | null) => (mode ? <ModeBadge mode={mode} /> : null)

// The server sends MARKETPLACE_FIELDS in English: our words by field key, else as sent.
// i18n-keys: admin.marketing.marketplace.fields.connect.*
function localizedField(t: ReturnType<typeof useTranslations>, ch: Channel, f: MarketplaceConnectionStatus['fields'][number]) {
  const base = `marketplace.fields.connect.${ch}.${f.key}`
  const own = (key: string, fallback: string) => (t.has(key) ? t(key) : fallback)
  return {
    ...f,
    label: own(`${base}.label`, f.label),
    placeholder: f.placeholder && own(`${base}.placeholder`, f.placeholder),
    options: f.options?.map(o => ({ ...o, label: own(`${base}.options.${o.value}`, o.label) })),
    askWhenLive: f.askWhenLive && own(`${base}.live`, f.askWhenLive),
  }
}

/** Konnect's webhook takes no header of ours: the token rides in the address. */
const noticeUrl = (pushUrl: string, token: string) => `${pushUrl}${pushUrl.includes('?') ? '&' : '?'}key=${encodeURIComponent(token)}`

/** Credentials, mode, push URL and token for a marketplace (for AJIO, the file steps instead of a push).
 * Field list comes from the status (MARKETPLACE_FIELDS on the server), so secret values never reach the browser. */
export default function ConnectPanel({
  status,
  canWrite,
  onChanged,
  token: tokenProp,
  onToken,
}: {
  status: MarketplaceConnectionStatus
  canWrite: boolean
  onChanged: (msg?: string) => void
  /** A just-generated push token, held by the parent so it survives this panel remounting. */
  token?: string | null
  onToken?: (token: string) => void
}) {
  const ch = status.channel
  const name = LABEL[ch]
  const url = `${consoleApiBase(ch)}/connection`
  // JioMart connected with files works like AJIO: no push, the portal's files instead.
  const jioFiles = ch === 'jiomart' && (status.fields.find(f => f.key === 'connect_via')?.value ?? 'konnect') === 'files'
  const byFile = ch === 'ajio'
  const t = useTranslations('admin.marketing')
  const tc = useTranslations('common')
  const [mode, setMode] = useState<Mode>(byFile && status.mode === 'sandbox' ? 'live' : status.mode ?? 'mock')
  const [values, setValues] = useState<Record<string, string>>(() =>
    Object.fromEntries(status.fields.map(f => [f.key, f.secret ? '' : f.value ?? '']))
  )
  const [busy, setBusy] = useState<string | null>(null)
  const toast = useActionToast()
  const [localToken, setLocalToken] = useState<string | null>(null)
  const token = tokenProp !== undefined ? tokenProp : localToken
  const setToken = onToken ?? setLocalToken

  const call = async (key: string, path: string, init: RequestInit & { json?: unknown }) => {
    setBusy(key)
    const r = await api(path, init)
    setBusy(null)
    if (!r.ok) toast.error(r.data.error || t('marketplace.common.requestFailed'))
    return r
  }
  const body = { mode, fields: values }

  const test = async () => {
    const r = await call('test', `${url}?action=test`, { method: 'POST', json: body })
    if (r.ok) toast.result({ ok: !!r.data.ok, text: r.data.ok ? t('marketplace.connect.accepted', { channel: name }) : r.data.message || t('marketplace.connect.rejected', { channel: name }) })
  }
  const save = async () => {
    const r = await call('save', url, { method: 'POST', json: body })
    if (!r.ok) return
    setValues(v => Object.fromEntries(Object.entries(v).map(([k, x]) => [k, status.fields.find(f => f.key === k)?.secret ? '' : x])))
    if (r.data.pushToken && !byFile) setToken(r.data.pushToken)
    onChanged(status.connected ? t('marketplace.connect.updated', { channel: name }) : t('marketplace.console.connected', { channel: name }))
  }
  const rotate = async () => {
    const r = await call('rotate', `${url}?action=rotate-token`, { method: 'POST' })
    if (!r.ok) return
    setToken(r.data.pushToken)
    onChanged(t('marketplace.connect.tokenGenerated'))
  }
  const testOrder = async () => {
    const r = await call('order', `${url}?action=test-order`, { method: 'POST' })
    if (r.ok) onChanged(r.data.orderNumber ? t('marketplace.connect.testOrderNumber', { number: String(r.data.orderNumber) }) : t('marketplace.connect.testOrderReceived'))
  }
  const disconnect = async () => {
    const r = await call('disconnect', url, { method: 'DELETE' })
    if (r.ok) onChanged(t('marketplace.connect.disconnected', { channel: name }))
  }

  // i18n-keys: admin.marketing.marketplace.modeHint.*
  // i18n-keys: admin.marketing.marketplace.fileModeHint.*
  const modes = (byFile ? FILE_MODES : MODES).map(value => ({
    value,
    label: t(`marketplace.mode.${value}`),
    hint: ch === 'myntra' && value === 'sandbox' ? t('marketplace.connect.myntraSandbox') : t(`marketplace.${byFile ? 'fileModeHint' : 'modeHint'}.${value}`),
  }))
  const changed = status.fields.some(f => (f.secret ? !!values[f.key] : (values[f.key] ?? '') !== (f.value ?? ''))) || mode !== status.mode
  const testMode = status.connected && status.mode !== 'live'
  // Flipkart signs in on its own site; app keys are only for a seller's self-access app.
  const flipkart = ch === 'flipkart'
  const signedIn = !!status.signedIn
  const signInReady = status.signInReady !== false
  // A field of the other way of connecting (JioMart: by API or with files) is not asked for.
  const valueOf = (key: string) => values[key] || status.fields.find(f => f.key === key)?.options?.[0]?.value || ''
  const shown = status.fields.filter(f => !f.showWhen || valueOf(f.showWhen.key) === f.showWhen.value)
  const mainFields = flipkart ? shown.filter(f => f.key === 'location_id') : shown
  const keyFields = flipkart ? status.fields.filter(f => f.key !== 'location_id') : []
  const signIn = () => {
    const location = (values.location_id ?? '').trim()
    if (!location) return toast.error(t('marketplace.console.signIn.locationRequired'))
    window.location.assign(`/api/admin/flipkart/oauth/connect?${new URLSearchParams({ location, mode: mode === 'sandbox' ? 'sandbox' : 'live' }).toString()}`)
  }
  const field = (raw: MarketplaceConnectionStatus['fields'][number]) => {
    const f = localizedField(t, ch, raw)
    const ask = mode === 'live' ? f.askWhenLive : undefined
    return f.options ? (
      <div key={f.key} className="min-w-0 text-xs text-foreground-muted">
        {f.label}
        <AdminSelect
          className="mt-1"
          ariaLabel={f.label}
          value={values[f.key] || f.options[0].value}
          onChange={v => setValues(x => ({ ...x, [f.key]: v }))}
          options={f.options}
          disabled={!canWrite}
        />
      </div>
    ) : (
      <label key={f.key} className="block min-w-0 text-xs text-foreground-muted">
        <span className="block">{f.label}</span>
        <input
          className={`${fieldInputCls} mt-1`}
          type={f.secret ? 'password' : 'text'}
          autoComplete="off"
          aria-label={f.label}
          disabled={!canWrite}
          placeholder={ask ? 'https://' : f.secret && f.set ? t('marketplace.connect.savedSecret') : f.placeholder ?? undefined}
          value={values[f.key] ?? ''}
          onChange={e => setValues(v => ({ ...v, [f.key]: e.target.value }))}
        />
        {ask && !values[f.key]?.trim() && <span className="mt-1 block text-amber-700 dark:text-amber-400">{ask}</span>}
      </label>
    )
  }
  const lastEvent = (
    <div className="flex flex-wrap items-center justify-between gap-2">
      <p className="text-xs text-foreground-muted">
        {t('marketplace.connect.lastEventAt', { time: status.lastEventAt ? when(status.lastEventAt) : t('marketplace.common.noneYet') })}
      </p>
      <div className="flex flex-wrap gap-2">
        <IconButton icon={RefreshCw} label={t('marketplace.connect.refreshStatus')} onClick={() => onChanged()} />
        {canWrite && testMode && (
          <button type="button" className={btnGhost} disabled={!!busy} onClick={testOrder}>
            <PackagePlus className="w-4 h-4" /> {busy === 'order' ? t('marketplace.connect.sending') : t('marketplace.connect.sendTestOrder')}
          </button>
        )}
      </div>
    </div>
  )

  return (
    <div className="space-y-5 max-md:space-y-4">
      <div className="space-y-3">
        {ch === 'myntra' && (
          <p className="text-xs text-foreground-secondary">
            {t.rich('marketplace.connect.myntraIssues', {
              link: chunks => (
                <a className="underline" href="https://mmip.myntrainfo.com/registration" target="_blank" rel="noreferrer">
                  {chunks}
                </a>
              ),
            })}
          </p>
        )}
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
          {mainFields.map(field)}
          <div className="min-w-0 text-xs text-foreground-muted">
            {t('marketplace.common.mode')}
            <AdminSelect
              className="mt-1"
              value={mode}
              onChange={v => setMode(v as Mode)}
              options={modes}
              disabled={!canWrite}
              hint={modes.find(o => o.value === mode)?.hint}
            />
          </div>
        </div>
        {flipkart && (
          <div className="space-y-3">
            <div className="flex flex-wrap items-center gap-2">
              {canWrite && (signedIn || signInReady) && (
                <button type="button" className={signedIn ? btnGhost : btnPrimary} disabled={!!busy} onClick={signIn}>
                  <LogIn className="w-4 h-4" /> {signedIn ? t('marketplace.connect.signInAgain') : t('marketplace.connect.signInFlipkart')}
                </button>
              )}
              <p className="min-w-0 flex-1 text-xs text-foreground-muted">
                {signedIn ? t('marketplace.connect.signedIn') : signInReady ? t('marketplace.connect.signInHint') : t('marketplace.connect.signInUnavailable')}
              </p>
            </div>
            {!signedIn && (
              <details data-card="" open={!signInReady} className="rounded-xl border border-border-default p-3">
                <summary className="cursor-pointer text-xs text-foreground-secondary max-md:py-3.5">{t('marketplace.connect.selfAccess')}</summary>
                <p className="mt-2 text-xs text-foreground-muted">{t('marketplace.connect.selfAccessNote')}</p>
                <div className="mt-2 grid grid-cols-1 gap-3 md:grid-cols-2">{keyFields.map(field)}</div>
              </details>
            )}
            <OwnAppPanel family="flipkart" />
          </div>
        )}
        {canWrite && (
          <div className="flex flex-wrap gap-2">
            {!byFile && (
              <button type="button" className={btnGhost} disabled={!!busy} onClick={test}>
                {busy === 'test' ? t('marketplace.connect.testing') : t('marketplace.connect.test')}
              </button>
            )}
            <button type="button" className={flipkart && !signedIn ? btnGhost : btnPrimary} disabled={!!busy || (status.connected && !changed)} onClick={save}>
              {busy === 'save' ? tc('status.saving') : status.connected ? tc('actions.save') : t('marketplace.connect.saveAndConnect')}
            </button>
            {status.connected && (
              <button type="button" className={`${btnGhost} text-red-600`} disabled={!!busy} onClick={disconnect}>
                <Unplug className="w-4 h-4" /> {t('marketplace.connect.disconnect')}
              </button>
            )}
          </div>
        )}
      </div>

      {ch === 'ebay' && <EbaySetup status={status} canWrite={canWrite} />}

      {status.connected && byFile && (
        <div data-card="" className="space-y-3 rounded-xl border border-border-default p-4">
          <div className="flex flex-wrap items-center gap-2">
            <p className="text-sm font-medium text-foreground">{t('marketplace.connect.ajio.title')}</p>
            {modeBadge(status.mode)}
          </div>
          <p className="text-xs text-foreground-secondary">{t('marketplace.connect.ajio.intro')}</p>
          <ol className="list-decimal space-y-1 ps-5 text-xs text-foreground-secondary">
            <li>{t('marketplace.connect.ajio.reports')}</li>
            <li>{t('marketplace.connect.ajio.dispatch')}</li>
            <li>{t('marketplace.connect.ajio.inventory')}</li>
            <li>{t('marketplace.connect.ajio.settlements')}</li>
          </ol>
          {lastEvent}
        </div>
      )}

      {status.connected && jioFiles && (
        <div data-card="" className="space-y-3 rounded-xl border border-border-default p-4">
          <div className="flex flex-wrap items-center gap-2">
            <p className="text-sm font-medium text-foreground">{t('marketplace.connect.jiomart.filesTitle')}</p>
            {modeBadge(status.mode)}
          </div>
          <ol className="list-decimal space-y-1 ps-5 text-xs text-foreground-secondary">
            <li>{t('marketplace.connect.jiomart.report')}</li>
            <li>{t('marketplace.connect.jiomart.stock')}</li>
            <li>{t('marketplace.connect.jiomart.payouts')}</li>
          </ol>
          {lastEvent}
        </div>
      )}

      {/* eBay pushes no orders with a token: its deletion address stands in its own steps. */}
      {status.connected && !byFile && !jioFiles && ch !== 'ebay' && (
        <div data-card="" className="space-y-3 rounded-xl border border-border-default p-4">
          <div className="flex flex-wrap items-center gap-2">
            <p className="text-sm font-medium text-foreground">{flipkart ? t('marketplace.connect.notifications') : t('marketplace.connect.orderPush')}</p>
            {modeBadge(status.mode)}
          </div>
          <div className="space-y-1">
            <p className="text-xs text-foreground-muted">{ch === 'myntra' ? t('marketplace.connect.myntraBaseUrl') : t('marketplace.common.pushUrl')}</p>
            <div className="flex min-w-0 items-center gap-2">
              <code className="min-w-0 break-all text-xs text-foreground">{status.pushUrl}</code>
              <CopyValue value={status.pushUrl} label={t('marketplace.common.copyPushUrl')} />
            </div>
          </div>
          {!flipkart && (
          <div className="space-y-1">
            <p className="text-xs text-foreground-muted">{t('marketplace.connect.pushToken')}</p>
            {token ? (
              <div className="space-y-1 rounded-lg border border-amber-500/40 bg-amber-500/5 p-3">
                <div className="flex min-w-0 items-center gap-2">
                  <code className="min-w-0 break-all text-xs text-foreground">{token}</code>
                  <CopyValue value={token} label={t('marketplace.connect.copyPushToken')} />
                </div>
                {ch === 'jiomart' && (
                  <div className="space-y-1">
                    <p className="text-xs text-foreground-muted">{t('marketplace.connect.jiomart.noticeAddress')}</p>
                    <div className="flex min-w-0 items-center gap-2">
                      <code className="min-w-0 break-all text-xs text-foreground">{noticeUrl(status.pushUrl, token)}</code>
                      <CopyValue value={noticeUrl(status.pushUrl, token)} label={t('marketplace.connect.jiomart.copyNoticeAddress')} />
                    </div>
                  </div>
                )}
                <p className="text-xs text-foreground-muted">{t('marketplace.connect.copyOnce')}</p>
              </div>
            ) : (
              <p className="text-xs text-foreground-secondary">
                {status.hasPushToken
                  ? status.pushTokenRotatedAt
                    ? t('marketplace.connect.tokenSetOn', { time: when(status.pushTokenRotatedAt) })
                    : t('marketplace.connect.tokenSet')
                  : t('marketplace.connect.tokenNotSet')}
              </p>
            )}
            {status.previousTokenValidUntil && (
              <p className="text-xs text-foreground-muted">{t('marketplace.connect.previousToken', { time: when(status.previousTokenValidUntil) })}</p>
            )}
            {canWrite && (
              <button type="button" className={`${btnGhost} mt-1`} disabled={!!busy} onClick={rotate}>
                <KeyRound className="w-4 h-4" /> {busy === 'rotate' ? t('marketplace.connect.rotating') : status.hasPushToken ? t('marketplace.connect.rotate') : t('marketplace.connect.generate')}
              </button>
            )}
          </div>
          )}
          {flipkart ? (
            <p className="text-xs text-foreground-secondary">{t('marketplace.connect.flipkartPolling')}</p>
          ) : (
          <ol className="list-decimal space-y-1 ps-5 text-xs text-foreground-secondary">
            <li>{t('marketplace.connect.steps.copy')}</li>
            {ch === 'myntra' ? (
              <li>{t.rich('marketplace.connect.steps.myntra', { code: chunks => <code>{chunks}</code> })}</li>
            ) : ch === 'jiomart' ? (
              <li>{t('marketplace.connect.jiomart.steps')}</li>
            ) : (
              <li>{t('marketplace.connect.steps.send', { channel: name })}</li>
            )}
            <li>{status.mode === 'live' ? t('marketplace.connect.steps.live', { channel: name }) : t('marketplace.connect.steps.tryTest')}</li>
            <li>{t('marketplace.connect.steps.switchLive')}</li>
          </ol>
          )}
          {lastEvent}
        </div>
      )}
    </div>
  )
}
