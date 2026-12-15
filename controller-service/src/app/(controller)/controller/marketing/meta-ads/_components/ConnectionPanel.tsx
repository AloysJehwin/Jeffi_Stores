'use client'

import { useEffect, useState } from 'react'
import { useTranslations } from 'next-intl'
import { LogIn, Loader2 } from 'lucide-react'
import { api, btnPrimary } from '@/components/admin/kit/core'
import { FormButton } from '@/components/admin/kit/form'
import { Card } from '@/components/admin/kit/layout'
import type { EcomMetaAdsStatus } from '@controller/lib/marketing/meta-ads/account'

export const API = '/api/controller/marketing/meta-ads'

interface Listing extends EcomMetaAdsStatus {
  accounts?: { id: string; name: string; currency: string }[]
  accountError?: string
}

// Connecting ecom's ad account, inline on the page: Facebook sign-in with the platform Meta app, then the ad account pick.
export default function ConnectionPanel({
  status,
  canWrite,
  onStatus,
  error,
}: {
  status: EcomMetaAdsStatus
  canWrite: boolean
  onStatus: (s: EcomMetaAdsStatus) => void
  error?: string | null
}) {
  const t = useTranslations('controller.marketing')
  const [listing, setListing] = useState<Listing | null>(null)
  const [loading, setLoading] = useState(false)
  const [busy, setBusy] = useState<string | null>(null)
  const [message, setMessage] = useState<string | null>(null)

  useEffect(() => {
    if (!status.needsAccount || !canWrite) return
    setLoading(true)
    api<Listing>(`${API}/connection`).then(r => {
      setLoading(false)
      if (r.ok) setListing(r.data)
      else setMessage(r.data.error ?? null)
    })
  }, [status.needsAccount, canWrite])

  const pick = async (adAccountId: string) => {
    setBusy(adAccountId)
    setMessage(null)
    const r = await api<EcomMetaAdsStatus>(`${API}/connection`, { method: 'POST', json: { adAccountId } })
    setBusy(null)
    if (r.ok) onStatus(r.data)
    else setMessage(r.data.error ?? null)
  }

  if (!status.env.ready) {
    return (
      <Card title={t('metaAds.connect.notConfigured')}>
        {status.env.invalidAppId && <p className="text-xs text-foreground-muted">{t('metaAds.connect.invalidAppId')}</p>}
      </Card>
    )
  }

  return (
    <Card title={t('metaAds.connect.title')} hint={t('metaAds.connect.intro')}>
      <div className="space-y-4">
        {(error || message || listing?.accountError) && <p role="alert" className="text-xs text-red-600">{error || message || listing?.accountError}</p>}

        {status.needsAccount ? (
          <div className="space-y-2">
            <p className="text-sm font-medium text-foreground">{t('metaAds.connect.pick')}</p>
            <p className="text-xs text-foreground-muted">{t('metaAds.connect.pickHint')}</p>
            {loading && (
              <p className="flex items-center gap-2 text-xs text-foreground-muted">
                <Loader2 className="h-3.5 w-3.5 animate-spin" /> {t('metaAds.connect.loadingAccounts')}
              </p>
            )}
            {listing?.accounts && !listing.accounts.length && <p className="text-xs text-foreground-muted">{t('metaAds.connect.noAccounts')}</p>}
            <ul className="divide-y divide-border-default rounded-lg border border-border-default">
              {listing?.accounts?.map(a => (
                <li key={a.id} className="flex items-center justify-between gap-3 px-3 py-2">
                  <span className="min-w-0 text-sm text-foreground">
                    <span className="font-medium">{a.name}</span> <span className="text-xs text-foreground-muted">{a.id} · {a.currency}</span>
                  </span>
                  <FormButton type="button" variant="secondary" pending={busy === a.id} disabled={!canWrite} onClick={() => pick(a.id)}>
                    {t('metaAds.connect.use')}
                  </FormButton>
                </li>
              ))}
            </ul>
          </div>
        ) : (
          <div className="space-y-1">
            <a href={`${API}/connect`} aria-disabled={!canWrite} className={`${btnPrimary} ${canWrite ? '' : 'pointer-events-none opacity-50'}`}>
              <LogIn className="h-4 w-4" /> {t('metaAds.connect.facebook')}
            </a>
            <p className="text-xs text-foreground-muted">{t('metaAds.connect.facebookHint')}</p>
            <p className="text-xs text-foreground-muted break-all">{t('metaAds.connect.redirectHint', { uri: status.redirectUri })}</p>
          </div>
        )}
      </div>
    </Card>
  )
}
