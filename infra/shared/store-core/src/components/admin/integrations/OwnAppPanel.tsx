'use client'

import { useCallback, useEffect, useState } from 'react'
import { useTranslations } from 'next-intl'
import CopyLinkButton from '@/components/admin/CopyLinkButton'
import { Banner, api, btnGhost, btnPrimary, inputCls } from '@/components/admin/kit/core'
import { useCanWrite, useHasScope } from '@/contexts/AdminScopesContext'

// "Your own <app>": an integration signs in with the store's own OAuth app instead of the platform's.
// Same look as MetaAppCard.

export type OwnAppFamily = 'google' | 'amazon_seller' | 'amazon_ads' | 'flipkart' | 'pinterest' | 'linkedin' | 'x'

type AppState = {
  family: OwnAppFamily
  label: string
  own: boolean
  clientId: string | null
  applicationId: string | null
  platformReady: boolean
  /** The platform owner: its apps come from the secret stores, so there is nothing to enter. */
  isPlatform?: boolean
  redirectUris: string[]
  loginUri?: string | null
}

// Any one of these lets the admin change the family's app (mirrors the route).
const WRITE_SCOPES: Record<OwnAppFamily, string[]> = {
  google: ['merchant_sync:write', 'google_ads:write', 'social:write'],
  amazon_seller: ['amazon:write'],
  amazon_ads: ['amazon_ads:write'],
  flipkart: ['flipkart:write'],
  pinterest: ['social:write'],
  linkedin: ['social:write'],
  x: ['social:write'],
}

/** Message ids under integrations.ownApp.help, one per setup step. */
const HELP: Record<OwnAppFamily, string[]> = {
  google: ['google'],
  amazon_seller: ['amazonSeller', 'amazonSellerRoles'],
  amazon_ads: ['amazonAds'],
  flipkart: ['flipkart'],
  pinterest: ['pinterest'],
  linkedin: ['linkedin'],
  x: ['x'],
}

const EMPTY = { clientId: '', clientSecret: '', applicationId: '' }
const WRITE_HEADERS = { 'x-requested-with': 'jeffi-admin' }

function Field({ label, hint, children }: { label: string; hint?: string; children: React.ReactNode }) {
  return (
    <label className="block text-xs text-foreground-muted space-y-1">
      <span className="block font-medium">{label}</span>
      {children}
      {hint && <span className="block text-[11px]">{hint}</span>}
    </label>
  )
}

export default function OwnAppPanel({
  family,
  title,
  help,
  onChange,
}: {
  family: OwnAppFamily
  title?: string
  help?: string[]
  onChange?: () => void
}) {
  const t = useTranslations('admin.core')
  const tc = useTranslations('common')
  const scopes = WRITE_SCOPES[family]
  const w0 = useCanWrite(scopes[0])
  const w1 = useCanWrite(scopes[1] ?? scopes[0])
  const w2 = useCanWrite(scopes[2] ?? scopes[0])
  const canWrite = w0 || w1 || w2
  // The store's own app credentials are the owner's (credentials:read).
  const owner = useHasScope('credentials:read')
  const route = `/api/admin/integrations/oauth-app/${family}`

  const [open, setOpen] = useState(false)
  const [app, setApp] = useState<AppState | null>(null)
  const [hidden, setHidden] = useState(false)
  const [f, setF] = useState(EMPTY)
  const [busy, setBusy] = useState<'save' | 'remove' | null>(null)
  const [confirmRemove, setConfirmRemove] = useState(false)
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null)

  const load = useCallback(async () => {
    const r = await api<AppState>(route).catch(() => null)
    if (!r?.data) return setMsg({ ok: false, text: t('integrations.ownApp.loadFailed') })
    if (r.ok) {
      setApp(r.data)
      setF({ clientId: r.data.clientId ?? '', clientSecret: '', applicationId: r.data.applicationId ?? '' })
    } else if (r.data && (r.data as any).error === 'Insufficient permissions') setHidden(true)
    else setMsg({ ok: false, text: r.data.error || t('integrations.ownApp.loadFailed') })
  }, [route, t])

  useEffect(() => {
    if (owner) load()
  }, [load, owner])

  if (!owner || hidden || app?.isPlatform) return null

  // i18n-keys: admin.core.integrations.ownApp.labels.*
  const label = t(`integrations.ownApp.labels.${family.replace(/_(\w)/g, (_, c) => c.toUpperCase())}`)
  const heading = title ?? t('integrations.ownApp.heading', { app: label })
  // i18n-keys: admin.core.integrations.ownApp.help.*
  const steps = help ?? HELP[family].map(id => t(`integrations.ownApp.help.${id}`))
  const isOwn = !!app?.own
  const keepsSecret = isOwn && !!app?.clientId && app.clientId === f.clientId
  const needsAppId = family === 'amazon_seller'
  const set = (k: keyof typeof EMPTY) => (e: React.ChangeEvent<HTMLInputElement>) => setF(p => ({ ...p, [k]: e.target.value.trim() }))

  async function save() {
    setBusy('save')
    setMsg(null)
    const json: Record<string, string> = { clientId: f.clientId, clientSecret: f.clientSecret }
    if (needsAppId) json.applicationId = f.applicationId
    const r = await api(route, { method: 'POST', json, headers: WRITE_HEADERS })
    setBusy(null)
    if (!r.ok) return setMsg({ ok: false, text: r.data.error || t('integrations.ownApp.saveFailed') })
    setMsg({ ok: true, text: t('integrations.ownApp.saved') })
    await load()
    onChange?.()
  }

  async function remove() {
    setBusy('remove')
    setMsg(null)
    const r = await api(route, { method: 'DELETE', headers: WRITE_HEADERS })
    setBusy(null)
    setConfirmRemove(false)
    if (!r.ok) return setMsg({ ok: false, text: r.data.error || t('integrations.ownApp.removeFailed') })
    setMsg({
      ok: true,
      text: app?.platformReady ? t('integrations.ownApp.removedToPlatform') : t('integrations.ownApp.removed'),
    })
    await load()
    onChange?.()
  }

  const status = !app
    ? tc('status.loading')
    : isOwn
      ? app.clientId ? t('integrations.ownApp.usesYoursId', { id: app.clientId }) : t('integrations.ownApp.usesYours')
      : app.platformReady
        ? t('integrations.ownApp.usesPlatform')
        : t('integrations.ownApp.needsOwn')

  return (
    <div data-card="" className="rounded-xl border border-border-default p-4 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="min-w-0 flex-1">
          <p className="text-sm font-medium text-foreground">{heading}</p>
          <p className="text-xs text-foreground-muted [overflow-wrap:anywhere]">{status}</p>
        </div>
        <button type="button" className={btnGhost} disabled={!app} onClick={() => setOpen(o => !o)}>
          {open ? t('integrations.ownApp.hide') : isOwn ? t('integrations.ownApp.manage') : t('integrations.ownApp.useOwn')}
        </button>
      </div>

      {open && app && (
        <div className="space-y-3">
          <ol className="list-decimal ps-4 space-y-1 text-xs text-foreground-muted">
            {steps.map(h => (
              <li key={h}>{h}</li>
            ))}
            <li>{app.redirectUris.length > 1 ? t('integrations.ownApp.redirectMany') : t('integrations.ownApp.redirectOne')}</li>
          </ol>
          <div className="space-y-1.5">
            {app.redirectUris.map(u => (
              <CopyLinkButton key={u} url={u} />
            ))}
          </div>
          {app.loginUri && (
            <div className="space-y-1.5">
              <p className="text-xs text-foreground-muted">{t('integrations.ownApp.loginUri')}</p>
              <CopyLinkButton url={app.loginUri} />
            </div>
          )}
          {canWrite ? (
            <>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <Field label={t('integrations.ownApp.clientId')}>
                  <input className={inputCls} dir="ltr" autoComplete="off" value={f.clientId} onChange={set('clientId')} />
                </Field>
                <Field label={t('integrations.ownApp.clientSecret')}>
                  <input
                    className={inputCls}
                    type="password"
                    autoComplete="off"
                    placeholder={isOwn ? t('integrations.ownApp.keepSecret') : undefined}
                    value={f.clientSecret}
                    onChange={set('clientSecret')}
                  />
                </Field>
                {needsAppId && (
                  <Field label={t('integrations.ownApp.applicationId')} hint={t('integrations.ownApp.applicationIdHint')}>
                    <input
                      className={inputCls}
                      dir="ltr"
                      autoComplete="off"
                      placeholder="amzn1.sp.solution…"
                      value={f.applicationId}
                      onChange={set('applicationId')}
                    />
                  </Field>
                )}
              </div>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  className={btnPrimary}
                  disabled={!!busy || !f.clientId || (!f.clientSecret && !keepsSecret) || (needsAppId && !f.applicationId)}
                  onClick={save}
                >
                  {busy === 'save' ? tc('status.saving') : tc('actions.save')}
                </button>
                {isOwn && (
                  <button
                    type="button"
                    className={`${btnGhost} text-red-600`}
                    disabled={!!busy}
                    onBlur={() => setConfirmRemove(false)}
                    onClick={() => (confirmRemove ? remove() : setConfirmRemove(true))}
                  >
                    {busy === 'remove'
                      ? t('integrations.ownApp.removing')
                      : confirmRemove
                        ? t('integrations.ownApp.confirmAgain')
                        : app.platformReady
                          ? t('integrations.ownApp.usePlatform')
                          : tc('actions.remove')}
                  </button>
                )}
              </div>
            </>
          ) : (
            <p className="text-xs text-foreground-muted">{t('integrations.ownApp.noPermission')}</p>
          )}
        </div>
      )}
      {msg && <Banner ok={msg.ok}>{msg.text}</Banner>}
    </div>
  )
}
