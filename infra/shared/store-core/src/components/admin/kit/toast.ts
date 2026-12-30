'use client'

import { useMemo } from 'react'
import { useTranslations } from 'next-intl'
import { useToastOptional, type ToastOptions } from '@/contexts/ToastContext'

// Action responses (save, sync, refresh, connect, delete, send, import) are toasts, never inline
// banners. Inline messages are only for persistent state (field errors, "needs reconnect", empty).

export type ToastKind = 'success' | 'error' | 'info' | 'warning'

/** Anything an action returns: `{ ok, text }` banners, api() results, or raw fetch JSON. */
export type ActionResult = {
  ok: boolean
  text?: string
  message?: string
  error?: string
  data?: { error?: string; message?: string } | null
}

/** Picks the message and tone for a result; exported for tests and non-hook callers. */
export function resultToast(
  res: ActionResult,
  opts: { success?: string; error?: string; warning?: boolean } = {},
  /** Used when neither the caller nor the result has words. */
  fallback: { done: string; failed: string } = { done: 'Done.', failed: 'Something went wrong.' }
): { kind: ToastKind; text: string } {
  if (res.ok) {
    const text = opts.success ?? res.text ?? res.message ?? res.data?.message ?? fallback.done
    return { kind: opts.warning ? 'warning' : 'success', text }
  }
  const text = res.text ?? res.error ?? res.data?.error ?? res.message ?? opts.error ?? fallback.failed
  return { kind: 'error', text }
}

export interface ActionToast {
  success: (text: string, opts?: ToastOptions) => void
  error: (text: string, opts?: ToastOptions) => void
  info: (text: string, opts?: ToastOptions) => void
  warning: (text: string, opts?: ToastOptions) => void
  /** Show a result: green when ok, red otherwise. `success`/`error` override the message. */
  result: (res: ActionResult, opts?: { success?: string; error?: string; warning?: boolean }) => void
}

/** Toasts for action responses. A no-op outside a ToastProvider (isolated component tests). */
export function useActionToast(): ActionToast {
  const ctx = useToastOptional()
  const show = ctx?.showToast
  const tk = useTranslations('admin.kit')
  const done = tk('actions.done')
  const failed = tk('actions.failed')
  return useMemo(() => {
    const say = (kind: ToastKind) => (text: string, opts?: ToastOptions) => (opts ? show?.(text, kind, opts) : show?.(text, kind))
    return {
      success: say('success'),
      error: say('error'),
      info: say('info'),
      warning: say('warning'),
      result: (res, opts) => {
        const t = resultToast(res, opts, { done, failed })
        show?.(t.text, t.kind)
      },
    }
  }, [show, done, failed])
}
