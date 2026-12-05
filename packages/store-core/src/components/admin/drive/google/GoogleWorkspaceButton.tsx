'use client'

import { useEffect, useState } from 'react'
import { CheckCircle2, Cloud } from 'lucide-react'
import { useTranslations } from 'next-intl'
import { Dialog, useActionToast } from '@/components/admin/kit'
import { useConfirm } from '@/contexts/ConfirmContext'
import { useCanWrite } from '@/contexts/AdminScopesContext'
import { connectGoogle, googleApi, useWorkspaceStatus, workspaceChanged } from './api'
import { FEATURES } from './dialogs'

// Sign-in error code to its message under drive.google.errors.
// i18n-keys: admin.kit.drive.google.errors.*
const CONNECT_ERRORS: Record<string, string> = {
  access_denied: 'accessDenied',
  scope_denied: 'scopeDenied',
  exchange_failed: 'exchangeFailed',
  not_configured: 'notConfigured',
}
// i18n-keys: admin.kit.drive.google.features.*

/** Drive page header: which Google account is linked, what it may do, connect and disconnect. */
export default function GoogleWorkspaceButton() {
  const t = useTranslations('admin.kit')
  const tc = useTranslations('common')
  const canWrite = useCanWrite('drive')
  const status = useWorkspaceStatus()
  const toast = useActionToast()
  const confirm = useConfirm()
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState(false)

  // Google returns here with a one-time ticket (or an error) in the fragment.
  useEffect(() => {
    const hash = new URLSearchParams(window.location.hash.slice(1))
    const ticket = hash.get('google')
    const error = hash.get('google_error')
    if (!ticket && !error) return
    window.history.replaceState(window.history.state, '', window.location.pathname + window.location.search)
    if (error) {
      toast.error(t('drive.google.connectFailed', { reason: t(`drive.google.errors.${CONNECT_ERRORS[error] ?? 'other'}`) }))
      return
    }
    googleApi.finish(ticket!).then(
      () => {
        toast.success(t('drive.google.connected'))
        workspaceChanged()
        setOpen(true)
      },
      e => toast.error(e.message)
    )
  }, []) // eslint-disable-line react-hooks/exhaustive-deps

  if (!status) return null

  const disconnect = async () => {
    const ok = await confirm({
      title: t('drive.google.disconnectTitle'),
      message: t('drive.google.disconnectMessage'),
      confirmLabel: t('drive.google.disconnect'),
      variant: 'danger',
    })
    if (!ok) return
    setBusy(true)
    try {
      const { revoked } = await googleApi.disconnect()
      if (revoked) toast.success(t('drive.google.disconnected'))
      else toast.warning(t('drive.google.removedHere'))
      workspaceChanged()
      setOpen(false)
    } catch (e: any) {
      toast.error(e.message)
    } finally {
      setBusy(false)
    }
  }

  const manage = canWrite && status.canManage && status.configured

  return (
    <>
      <button type="button" onClick={() => setOpen(true)} className="control-md inline-flex items-center gap-1.5 border border-border-default text-foreground-secondary hover:bg-surface-secondary">
        <Cloud className="h-4 w-4" /> Google Workspace
        {status.connected && <span className="h-2 w-2 rounded-full bg-green-500" aria-label={t('drive.google.on.connected')} />}
      </button>
      {open && (
        <Dialog
          open
          onClose={() => setOpen(false)}
          size="md"
          title="Google Workspace"
          description={status.connected ? (status.email ? t('drive.google.on.connectedAs', { email: status.email }) : t('drive.google.on.connected')) : t('drive.google.on.notConnected')}
          footer={
            <>
              {manage && status.connected && (
                <button type="button" disabled={busy} onClick={disconnect} className="control-md mr-auto border border-red-300 text-red-600 hover:bg-red-50 disabled:opacity-50 dark:hover:bg-red-900/20">
                  {t('drive.google.disconnect')}
                </button>
              )}
              <button type="button" onClick={() => setOpen(false)} className="control-md border border-border-default text-foreground-secondary hover:bg-surface-secondary">
                {tc('actions.close')}
              </button>
              {manage && !status.connected && (
                <button type="button" onClick={() => connectGoogle('base')} className="control-md bg-accent-500 font-semibold text-white hover:bg-accent-600">
                  {t('drive.google.connectWorkspace')}
                </button>
              )}
            </>
          }
        >
          {!status.configured && <p className="mb-3 text-sm text-foreground-secondary">{t('drive.google.notSetUp')}</p>}
          <ul className="divide-y divide-border-default rounded-lg border border-border-default">
            {FEATURES.map(f => (
              <li key={f.id} className="flex flex-wrap items-center gap-3 px-3 py-3">
                <div className="min-w-[12rem] flex-1">
                  <p className="text-sm font-semibold text-foreground">{f.id === 'base' ? t('drive.google.features.base.name') : f.name}</p>
                  <p className="text-xs text-foreground-secondary">{t(`drive.google.features.${f.id}.what`)}</p>
                </div>
                {status.features[f.key] ? (
                  <span className="inline-flex items-center gap-1 text-xs font-semibold text-green-600">
                    <CheckCircle2 className="h-4 w-4" /> {t('drive.google.feature.on')}
                  </span>
                ) : manage && status.connected ? (
                  <button type="button" onClick={() => connectGoogle(f.id)} className="control-sm border border-border-default text-foreground-secondary hover:bg-surface-secondary">
                    {t('drive.google.feature.allow')}
                  </button>
                ) : (
                  <span className="text-xs text-foreground-muted">{t('drive.google.feature.off')}</span>
                )}
              </li>
            ))}
          </ul>
          <p className="mt-3 text-xs text-foreground-muted">{t('drive.google.feature.note')}</p>
        </Dialog>
      )}
    </>
  )
}
