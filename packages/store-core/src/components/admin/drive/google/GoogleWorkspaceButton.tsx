'use client'

import { useEffect, useState } from 'react'
import { CheckCircle2, Cloud } from 'lucide-react'
import { Dialog, useActionToast } from '@/components/admin/kit'
import { useConfirm } from '@/contexts/ConfirmContext'
import { useCanWrite } from '@/contexts/AdminScopesContext'
import { connectGoogle, googleApi, useWorkspaceStatus, workspaceChanged } from './api'
import { FEATURES } from './dialogs'

const CONNECT_ERRORS: Record<string, string> = {
  access_denied: 'Google sign-in was cancelled',
  scope_denied: 'The permission was not allowed, so nothing changed',
  exchange_failed: 'Google did not complete the sign-in. Try again.',
  not_configured: 'Google sign-in is not set up on this platform yet',
}

/** Drive page header: which Google account is linked, what it may do, connect and disconnect. */
export default function GoogleWorkspaceButton() {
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
      toast.error(`Could not connect Google Workspace. ${CONNECT_ERRORS[error] ?? 'Google sign-in did not complete'}`)
      return
    }
    googleApi.finish(ticket!).then(
      () => {
        toast.success('Google Workspace connected')
        workspaceChanged()
        setOpen(true)
      },
      e => toast.error(e.message)
    )
  }, []) // eslint-disable-line react-hooks/exhaustive-deps

  if (!status) return null

  const disconnect = async () => {
    const ok = await confirm({
      title: 'Disconnect Google Workspace?',
      message:
        'Google removes this app’s access to the account. That includes anything else connected with the same Google account, such as Merchant Center, Ads, YouTube or sheet sync. Files already imported stay here and nothing is deleted in Google.',
      confirmLabel: 'Disconnect',
      variant: 'danger',
    })
    if (!ok) return
    setBusy(true)
    try {
      const { revoked } = await googleApi.disconnect()
      if (revoked) toast.success('Disconnected')
      else toast.warning('Removed here. Google did not confirm, so also remove the app at myaccount.google.com/permissions.')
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
        {status.connected && <span className="h-2 w-2 rounded-full bg-green-500" aria-label="Connected" />}
      </button>
      {open && (
        <Dialog
          open
          onClose={() => setOpen(false)}
          size="md"
          title="Google Workspace"
          description={status.connected ? (status.email ? `Connected as ${status.email}` : 'Connected') : 'Not connected'}
          footer={
            <>
              {manage && status.connected && (
                <button type="button" disabled={busy} onClick={disconnect} className="control-md mr-auto border border-red-300 text-red-600 hover:bg-red-50 disabled:opacity-50 dark:hover:bg-red-900/20">
                  Disconnect
                </button>
              )}
              <button type="button" onClick={() => setOpen(false)} className="control-md border border-border-default text-foreground-secondary hover:bg-surface-secondary">
                Close
              </button>
              {manage && !status.connected && (
                <button type="button" onClick={() => connectGoogle('base')} className="control-md bg-accent-500 font-semibold text-white hover:bg-accent-600">
                  Connect Google Workspace
                </button>
              )}
            </>
          }
        >
          {!status.configured && <p className="mb-3 text-sm text-foreground-secondary">Google sign-in is not set up on this platform yet.</p>}
          <ul className="divide-y divide-border-default rounded-lg border border-border-default">
            {FEATURES.map(f => (
              <li key={f.id} className="flex flex-wrap items-center gap-3 px-3 py-3">
                <div className="min-w-[12rem] flex-1">
                  <p className="text-sm font-semibold text-foreground">{f.name}</p>
                  <p className="text-xs text-foreground-secondary">{f.what}</p>
                </div>
                {status.features[f.key] ? (
                  <span className="inline-flex items-center gap-1 text-xs font-semibold text-green-600">
                    <CheckCircle2 className="h-4 w-4" /> On
                  </span>
                ) : manage && status.connected ? (
                  <button type="button" onClick={() => connectGoogle(f.id)} className="control-sm border border-border-default text-foreground-secondary hover:bg-surface-secondary">
                    Allow
                  </button>
                ) : (
                  <span className="text-xs text-foreground-muted">Off</span>
                )}
              </li>
            ))}
          </ul>
          <p className="mt-3 text-xs text-foreground-muted">Each feature asks Google for its own permission the first time. Files move only when someone clicks.</p>
        </Dialog>
      )}
    </>
  )
}
