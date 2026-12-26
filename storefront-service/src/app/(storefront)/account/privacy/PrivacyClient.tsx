'use client'

import { useEffect, useState, type ReactNode } from 'react'
import { useTranslations } from 'next-intl'
import { Download, Loader2 } from 'lucide-react'
import { useAuth } from '@/contexts/AuthContext'
import { useToast } from '@/contexts/ToastContext'
import LocaleLink from '@/components/i18n/LocaleLink'
import { useLocaleRouter } from '@/components/i18n/LocaleRouting'
import AccountMobileHeader from '@/components/visitor/AccountMobileHeader'

// "Your data": saves what the store holds about the shopper (/api/user/data-export) as a JSON file.

const CARD = 'ui-card bg-surface-elevated rounded-xl shadow-sm border border-border-default p-5 sm:p-6'
const FILE_NAME = 'my-data.json'

function save(blob: Blob) {
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = FILE_NAME
  document.body.appendChild(a)
  a.click()
  a.remove()
  URL.revokeObjectURL(url)
}

export default function PrivacyClient() {
  const t = useTranslations('account')
  const { user, isLoading } = useAuth()
  const router = useLocaleRouter()
  const { showToast } = useToast()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    if (!isLoading && !user) router.push('/login?redirect=/account/privacy')
  }, [user, isLoading, router])

  async function download() {
    setBusy(true)
    setError('')
    try {
      const res = await fetch('/api/user/data-export', { cache: 'no-store' })
      if (!res.ok) {
        setError(res.status === 429 ? t('privacy.tooMany') : t('privacy.failed'))
        return
      }
      save(await res.blob())
      showToast(t('privacy.done'), 'success')
    } catch {
      setError(t('privacy.failed'))
    } finally {
      setBusy(false)
    }
  }

  const link = (href: string) =>
    function PolicyLink(chunks: ReactNode) {
      return (
        <LocaleLink href={href} className="font-medium text-accent-600 hover:text-accent-700 underline">
          {chunks}
        </LocaleLink>
      )
    }

  return (
    <div className="bg-surface min-h-screen">
      <AccountMobileHeader />
      <div className="container mx-auto px-4 pt-4 pb-10">
        <section className={`${CARD} max-w-2xl`}>
          <h2 className="ui-heading text-lg font-semibold text-foreground">{t('privacy.title')}</h2>
          <p className="mt-2 text-sm text-foreground-secondary">{t('privacy.intro')}</p>
          <button
            type="button"
            onClick={download}
            disabled={busy || !user}
            className="ui-btn mt-4 inline-flex items-center gap-2 rounded-lg bg-accent-600 px-4 py-2 max-md:min-h-control text-sm font-semibold text-white hover:bg-accent-700 disabled:opacity-60"
          >
            {busy ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : <Download className="h-4 w-4" aria-hidden="true" />}
            {busy ? t('privacy.preparing') : t('privacy.download')}
          </button>
          {error && (
            <p role="alert" className="mt-3 text-sm text-red-600 dark:text-red-400">
              {error}
            </p>
          )}
          <div className="mt-5 space-y-1.5 border-t border-border-default pt-4 text-xs text-foreground-muted">
            <p>{t.rich('privacy.policy', { link: link('/legal/privacy-policy') })}</p>
            <p>{t.rich('privacy.delete', { link: link('/legal/account-deletion') })}</p>
          </div>
        </section>
      </div>
    </div>
  )
}
