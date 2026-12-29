'use client'

import { useEffect } from 'react'
import { createPortal } from 'react-dom'
import { useTranslations } from 'next-intl'
import { Settings, X } from 'lucide-react'
import { useCanWrite } from '@/contexts/AdminScopesContext'
import { portalRoot } from '@/lib/shared/portal-root'

export type ConnectionState = 'connected' | 'pending' | 'none'

const DOT: Record<ConnectionState, string> = {
  connected: 'bg-green-500',
  pending: 'bg-amber-500',
  none: 'bg-gray-400',
}

/** Header gear for an integration page: a status dot, and a dialog holding the page's connection panel.
 * Same look and placement as AdminIntegrationsPopup; the flagship and stores use it identically. */
export default function ConnectionsGear({
  title,
  scope,
  state,
  open,
  onOpenChange,
  children,
}: {
  title: string
  /** Write area that may change the connection, e.g. 'amazon_ads'. */
  scope: string
  state: ConnectionState
  open: boolean
  onOpenChange: (open: boolean) => void
  children: React.ReactNode
}) {
  const t = useTranslations('admin.core')
  const tc = useTranslations('common')
  const canWrite = useCanWrite(scope)
  // i18n-keys: admin.core.shell.connections.state.*
  const stateText = t(`shell.connections.state.${state}`)

  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onOpenChange(false)
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open, onOpenChange])

  return (
    <>
      <button
        type="button"
        onClick={() => onOpenChange(true)}
        title={t('shell.connections.tooltip', { title, state: stateText })}
        aria-label={t('shell.connections.label', { title, state: stateText })}
        className="relative inline-flex items-center justify-center w-control h-control-sm rounded-lg border border-border-default text-foreground-secondary hover:bg-surface-secondary transition-colors"
      >
        <Settings className="w-4 h-4" />
        <span
          className={`absolute -top-1 -end-1 w-2.5 h-2.5 rounded-full ring-2 ring-surface ${DOT[state]}`}
          aria-hidden
        />
      </button>

      {/* At the page's root: on phones the gear waits in the closed "…" menu, where nothing shows. */}
      {open && createPortal(
        <div
          className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-black/40 p-4 sm:p-8"
          onClick={() => onOpenChange(false)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label={title}
            className="w-full max-w-2xl rounded-2xl border border-border-default bg-surface-elevated shadow-xl"
            onClick={e => e.stopPropagation()}
          >
            <div className="flex items-center justify-between gap-2 border-b border-border-default px-4 py-4 sm:px-6">
              <div className="flex flex-wrap items-center gap-2 min-w-0">
                <span className={`w-2.5 h-2.5 rounded-full ${DOT[state]}`} aria-hidden />
                <h2 className="min-w-0 break-words text-base font-bold text-foreground">{title}</h2>
                <span className="text-xs text-foreground-muted">{stateText}</span>
              </div>
              <button
                type="button"
                onClick={() => onOpenChange(false)}
                aria-label={tc('actions.close')}
                className="shrink-0 p-1 rounded-lg text-foreground-muted hover:bg-surface-secondary max-md:relative max-md:hit-44"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="space-y-4 p-4 sm:p-6">
              {!canWrite && (
                <p className="text-xs text-foreground-muted">
                  {t('shell.connections.viewOnly')}
                </p>
              )}
              {children}
            </div>
          </div>
        </div>,
        portalRoot()
      )}
    </>
  )
}

/** Body shown on an integration page while it is not connected; the button opens the same gear dialog. */
export function NotConnectedState({ provider, onOpen }: { provider: string; onOpen: () => void }) {
  const t = useTranslations('admin.core')
  return (
    <div className="rounded-xl border border-dashed border-border-default bg-surface-elevated px-6 max-md:px-4 py-10 text-center space-y-3">
      <p className="text-sm text-foreground-secondary">
        {t('shell.connections.notConnected', { provider })}
      </p>
      <button
        type="button"
        onClick={onOpen}
        className="inline-flex items-center gap-1.5 px-3 h-control-sm whitespace-nowrap rounded-lg border border-border-default text-foreground-secondary hover:bg-surface-secondary text-sm font-medium transition-colors"
      >
        <Settings className="w-4 h-4" /> {t('shell.connections.connect')}
      </button>
    </div>
  )
}
