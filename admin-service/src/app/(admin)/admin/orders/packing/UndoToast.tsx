'use client'

import { useEffect } from 'react'
import { Undo2, X } from 'lucide-react'
import { useTranslations } from 'next-intl'

export interface ToastState {
  id: number
  title: string
  sub?: string
  tone?: 'ok' | 'warn' | 'error'
  undo?: () => void
}

/** Dark bottom-right toast with an Undo, as on the bench reference. Clears itself. */
export default function UndoToast({ toast, onClose }: { toast: ToastState | null; onClose: () => void }) {
  const t = useTranslations('admin.packing')
  useEffect(() => {
    if (!toast) return
    const h = setTimeout(onClose, toast.undo ? 7000 : 4500)
    return () => clearTimeout(h)
  }, [toast, onClose])
  if (!toast) return null
  const dot = toast.tone === 'error' ? 'bg-red-500' : toast.tone === 'warn' ? 'bg-amber-500' : 'bg-green-500'
  return (
    <div role="status" aria-live="polite" className="fixed bottom-4 right-4 z-50 flex w-80 max-w-[calc(100vw-2rem)] items-start gap-3 rounded-xl bg-zinc-900 p-3 text-white shadow-xl">
      <span className={`mt-1.5 h-2.5 w-2.5 shrink-0 rounded-full ${dot}`} />
      <div className="min-w-0 flex-1">
        <p className="text-sm font-medium break-words">{toast.title}</p>
        {toast.sub && <p className="mt-0.5 text-xs text-zinc-400 break-words">{toast.sub}</p>}
        {toast.undo && (
          <button type="button" onClick={() => { toast.undo?.(); onClose() }} className="mt-1.5 inline-flex items-center gap-1 text-xs font-medium text-white hover:underline">
            <Undo2 className="h-3 w-3" />
            {t('toast.undo')}
          </button>
        )}
      </div>
      <button type="button" onClick={onClose} aria-label={t('toast.close')} className="text-zinc-400 hover:text-white">
        <X className="h-4 w-4" />
      </button>
    </div>
  )
}
