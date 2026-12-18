'use client'

import { useEffect, useState } from 'react'
import { useTranslations } from 'next-intl'
import CopyLinkButton from '@/components/admin/CopyLinkButton'
import { Banner, api, btnGhost, btnPrimary, inputCls } from '@/components/admin/kit/core'
import { useHasScope } from '@/contexts/AdminScopesContext'

// "Use your own Meta app": Social Posts and Meta Ads sign in with the store's own Meta app instead of the
// platform's. Shared by the Social credentials popup and the Meta Ads connection gear.

type AppState = {
  own: boolean
  appId?: string
  loginConfigId?: string | null
  adsLoginConfigId?: string | null
  redirectUris: string[]
  deauthorizeUrl: string
  dataDeletionUrl: string
}

const ROUTE = '/api/admin/integrations/meta-app'
const EMPTY = { appId: '', appSecret: '', loginConfigId: '', adsLoginConfigId: '' }

function Field({ label, hint, children }: { label: string; hint?: string; children: React.ReactNode }) {
  return (
    <label className="block text-xs text-foreground-muted space-y-1">
      <span className="block font-medium">{label}</span>
      {children}
      {hint && <span className="block text-[11px]">{hint}</span>}
    </label>
  )
}

export default function MetaAppCard({ own, canWrite, onChanged }: { own?: boolean; canWrite: boolean; onChanged?: () => void }) {
  const t = useTranslations('admin.core')
  const tc = useTranslations('common')
  const [open, setOpen] = useState(false)
  const [app, setApp] = useState<AppState | null>(null)
  const [f, setF] = useState(EMPTY)
  const [busy, setBusy] = useState<'save' | 'remove' | null>(null)
  const [confirmRemove, setConfirmRemove] = useState(false)
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null)
  // The store's own app credentials are the owner's (credentials:read).
  const owner = useHasScope('credentials:read')

  useEffect(() => {
    if (!owner || !open || app) return
    api<AppState>(ROUTE).then(r => {
      if (!r.ok) return setMsg({ ok: false, text: r.data.error || t('integrations.metaApp.loadFailed') })
      setApp(r.data)
      setF({ ...EMPTY, appId: r.data.appId ?? '', loginConfigId: r.data.loginConfigId ?? '', adsLoginConfigId: r.data.adsLoginConfigId ?? '' })
    })
  }, [owner, open, app, t])

  const isOwn = app?.own ?? !!own
  const keepsSecret = isOwn && !!app?.appId && app.appId === f.appId
  const set = (k: keyof typeof EMPTY) => (e: React.ChangeEvent<HTMLInputElement>) => setF(p => ({ ...p, [k]: e.target.value.trim() }))

  async function save() {
    setBusy('save')
    setMsg(null)
    const r = await api(ROUTE, { method: 'POST', json: f })
    setBusy(null)
    if (!r.ok) return setMsg({ ok: false, text: r.data.error || t('integrations.metaApp.saveFailed') })
    setMsg({ ok: true, text: t('integrations.metaApp.saved') })
    setApp(null)
    onChanged?.()
  }

  async function remove() {
    setBusy('remove')
    setMsg(null)
    const r = await api(ROUTE, { method: 'DELETE' })
    setBusy(null)
    setConfirmRemove(false)
    if (!r.ok) return setMsg({ ok: false, text: r.data.error || t('integrations.metaApp.removeFailed') })
    setMsg({ ok: true, text: t('integrations.metaApp.removed') })
    setApp(null)
    setF(EMPTY)
    onChanged?.()
  }

  if (!owner) return null

  return (
    <div className="rounded-xl border border-border-default p-4 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="min-w-0 flex-1">
          <p className="text-sm font-medium text-foreground">{t('integrations.metaApp.title')}</p>
          <p className="text-xs text-foreground-muted">
            {isOwn
              ? app?.appId ? t('integrations.metaApp.usesYoursId', { id: app.appId }) : t('integrations.metaApp.usesYours')
              : t('integrations.metaApp.usesPlatform')}
          </p>
        </div>
        <button type="button" className={btnGhost} onClick={() => setOpen(o => !o)}>
          {open ? t('integrations.metaApp.hide') : isOwn ? t('integrations.metaApp.manage') : t('integrations.metaApp.useOwn')}
        </button>
      </div>

      {open && !app && !msg && <p className="text-sm text-foreground-muted">{tc('status.loading')}</p>}
      {open && app && (
        <div className="space-y-3">
          <ol className="list-decimal pl-4 space-y-1 text-xs text-foreground-muted">
            <li>{t('integrations.metaApp.createStep')}</li>
            <li>{t('integrations.metaApp.redirectStep')}</li>
          </ol>
          <div className="space-y-1.5">
            {app.redirectUris.map(u => (
              <CopyLinkButton key={u} url={u} />
            ))}
          </div>
          <p className="text-xs text-foreground-muted">{t('integrations.metaApp.callbackStep')}</p>
          <div className="space-y-1.5">
            <CopyLinkButton url={app.deauthorizeUrl} />
            <CopyLinkButton url={app.dataDeletionUrl} />
          </div>
          {canWrite ? (
            <>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <Field label={t('integrations.metaApp.appId')}>
                  <input className={inputCls} inputMode="numeric" value={f.appId} onChange={set('appId')} />
                </Field>
                <Field label={t('integrations.metaApp.appSecret')} hint={keepsSecret ? t('integrations.metaApp.secretSaved') : undefined}>
                  <input className={inputCls} type="password" autoComplete="off" value={f.appSecret} onChange={set('appSecret')} />
                </Field>
                <Field label={t('integrations.metaApp.postsConfigId')} hint={t('integrations.metaApp.configHint')}>
                  <input className={inputCls} inputMode="numeric" value={f.loginConfigId} onChange={set('loginConfigId')} />
                </Field>
                <Field label={t('integrations.metaApp.adsConfigId')} hint={t('integrations.metaApp.configHint')}>
                  <input className={inputCls} inputMode="numeric" value={f.adsLoginConfigId} onChange={set('adsLoginConfigId')} />
                </Field>
              </div>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  className={btnPrimary}
                  disabled={!!busy || !f.appId || (!f.appSecret && !keepsSecret)}
                  onClick={save}
                >
                  {busy === 'save' ? t('integrations.metaApp.checking') : t('integrations.metaApp.verifyAndSave')}
                </button>
                {isOwn && (
                  <button
                    type="button"
                    className={`${btnGhost} !text-red-600 dark:!text-red-400`}
                    disabled={!!busy}
                    onBlur={() => setConfirmRemove(false)}
                    onClick={() => (confirmRemove ? remove() : setConfirmRemove(true))}
                  >
                    {busy === 'remove' ? t('integrations.metaApp.removing') : confirmRemove ? t('integrations.metaApp.confirmAgain') : tc('actions.remove')}
                  </button>
                )}
              </div>
            </>
          ) : (
            <p className="text-xs text-foreground-muted">{t('integrations.metaApp.noPermission')}</p>
          )}
        </div>
      )}
      {msg && <Banner ok={msg.ok}>{msg.text}</Banner>}
    </div>
  )
}
