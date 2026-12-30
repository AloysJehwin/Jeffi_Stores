'use client'

import { useState } from 'react'
import { useTranslations } from 'next-intl'
import { RequireWrite } from '@/contexts/AdminScopesContext'
import { Card } from '@/components/admin/kit/layout'

export default function ExtensionTokenCard() {
  const t = useTranslations('admin.core')
  const [copied, setCopied] = useState(false)
  const [error, setError] = useState('')
  // When the clipboard API is unavailable (non-secure origin) we still show the token
  // so it can be copied manually instead of silently losing it.
  const [token, setToken] = useState('')

  async function handleCopy() {
    setError('')
    setToken('')
    // 1) Mint the token — surface the real failure (auth/expired session) distinctly.
    let minted: string
    try {
      const res = await fetch('/api/admin/cli/tokens', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ kind: 'extension', scopes: ['products:write'], ttl: '24h', name: 'Gallery Uploader extension' }),
      })
      if (res.status === 401) throw new Error(t('account.extension.sessionExpired'))
      if (res.status === 400 || res.status === 403)
        throw new Error(t('account.extension.noPermission'))
      if (!res.ok) throw new Error(t('account.extension.failedHttp', { status: res.status }))
      const data = await res.json()
      if (!data?.token) throw new Error(t('account.extension.noToken'))
      minted = data.token
    } catch (e: any) {
      setError(e?.message || t('account.extension.failed'))
      return
    }
    // 2) Copy — if the clipboard API is unavailable (e.g. non-secure origin), fall back
    // to displaying the token for manual copy rather than reporting a failure.
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(minted)
        setCopied(true)
        setTimeout(() => setCopied(false), 2500)
      } else {
        setToken(minted)
      }
    } catch {
      setToken(minted) // clipboard blocked — show it so the user can select + copy
    }
  }

  return (
    <Card title={t('account.extension.title')} hint={t('account.extension.hint')}>
      <div className="space-y-3">
        <div className="flex items-center gap-3 p-3 bg-surface-secondary rounded-lg border border-border-default font-mono text-sm text-foreground-secondary">
          {token ? (
            <input
              readOnly
              dir="ltr"
              value={token}
              onFocus={e => e.currentTarget.select()}
              className="flex-1 min-w-0 bg-transparent outline-none"
            />
          ) : (
            <span dir="ltr" className="flex-1 min-w-0 overflow-hidden whitespace-nowrap">jfc_••••••••••••••••••••••••••••••</span>
          )}
        </div>
        {error && <p className="text-sm text-red-500 [overflow-wrap:anywhere]">{error}</p>}
        {token && (
          <p className="text-xs text-amber-600 dark:text-amber-400">
            {t('account.extension.manualCopy')}
          </p>
        )}
        <RequireWrite scope="settings:write">
          <button
            onClick={handleCopy}
            className={`w-full h-control rounded-lg text-sm font-semibold transition-colors ${copied ? 'bg-green-500 text-white' : 'bg-accent-500 hover:bg-accent-600 text-white'}`}
          >
            {copied ? t('account.extension.copied') : t('account.extension.copy')}
          </button>
        </RequireWrite>
        <p className="text-xs text-foreground-muted">
          {t('account.extension.note')}
        </p>
      </div>
    </Card>
  )
}
