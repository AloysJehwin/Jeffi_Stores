'use client'

import { useState } from 'react'
import { useTranslations } from 'next-intl'
import LocaleLink from '@/components/i18n/LocaleLink'
import { useLocaleRouter } from '@/components/i18n/LocaleRouting'
import { useAuth } from '@/contexts/AuthContext'
import { useToast } from '@/contexts/ToastContext'
import { usePrompt } from '@/contexts/ConfirmContext'

// Web self-service deletion (Google Play wants it in the app and on the web). It lives only at the bottom of
// /legal/account-deletion, an unlisted page, so it isn't a click away on My Account. lib/account/delete-account.ts.
export default function AccountDeletionPanel() {
  const t = useTranslations('account')
  const { user, isLoading, unsure, logout } = useAuth()
  const { showToast } = useToast()
  const prompt = usePrompt()
  const router = useLocaleRouter()
  const [busy, setBusy] = useState(false)
  const [blocked, setBlocked] = useState<string[]>([])

  if (isLoading && !unsure) return null

  if (!user) {
    return (
      <p className="px-1 text-xs text-foreground-muted">
        {t.rich('deletion.signedOut', {
          link: chunks => (
            <LocaleLink
              href="/login?redirect=%2Flegal%2Faccount-deletion"
              className="relative hit-44 text-accent-600 hover:text-accent-700 dark:text-accent-400"
            >
              {chunks}
            </LocaleLink>
          ),
        })}
      </p>
    )
  }

  async function start() {
    setBusy(true)
    try {
      const check = await fetch('/api/account/delete').then(r => r.json())
      const reasons: string[] = (check.blockers || []).map((b: { message: string }) => b.message)
      setBlocked(reasons)
      if (reasons.length) return
      const typed = await prompt({
        title: t('deletion.title'),
        message: check.retainedOrders
          ? t('deletion.messageWithOrders', { count: Number(check.retainedOrders) })
          : t('deletion.message'),
        placeholder: 'DELETE',
        confirmLabel: t('deletion.confirm'),
      })
      if (typed !== 'DELETE') {
        if (typed) showToast(t('deletion.typeCapitals'), 'error')
        return
      }
      const res = await fetch('/api/account/delete', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ confirm: 'DELETE' }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) {
        if (data.blockers) setBlocked(data.blockers.map((b: { message: string }) => b.message))
        showToast(data.error || t('deletion.failed'), 'error')
        return
      }
      showToast(t('deletion.done'), 'success')
      await logout()
      router.replace('/')
    } catch {
      showToast(t('deletion.network'), 'error')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="px-1 text-xs text-foreground-muted [overflow-wrap:anywhere]">
      {blocked.length > 0 && (
        <ul className="mb-3 space-y-1 rounded-lg border border-amber-500/40 bg-amber-500/5 px-3 py-2 text-amber-700 dark:text-amber-400">
          {blocked.map(m => (
            <li key={m}>{m}</li>
          ))}
        </ul>
      )}
      {t('deletion.signedInAs', { email: user.email })}{' '}
      <button
        type="button"
        onClick={start}
        disabled={busy}
        className="relative hit-44 font-medium text-red-600 underline-offset-2 hover:underline disabled:opacity-50 dark:text-red-400"
      >
        {busy ? t('deletion.checking') : t('deletion.button')}
      </button>
    </div>
  )
}
