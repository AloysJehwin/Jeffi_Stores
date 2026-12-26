'use client'

import { useEffect, useState } from 'react'
import { useTranslations } from 'next-intl'
import { LogIn } from 'lucide-react'
import { CopyValue } from '@/components/admin/kit/actions'
import { btnGhost, btnPrimary, when } from '@/components/admin/channels/ui'
import type { MarketplaceConnectionStatus } from '@/lib/marketplace/connection-route'
import { EBAY_CALLBACK_PATH, EBAY_CONNECT_PATH } from '@/lib/marketplace/ebay/paths'
import EbayCategories from './EbayCategories'
import { EbaySitePricing } from './EbayPanels'

/** eBay's numbered steps under its keys: the store's own developer app, the deletion address and its token, the
 *  accepted URL of the RuName (this admin's own host), then signing in at eBay. */
export default function EbaySetup({ status, canWrite }: { status: MarketplaceConnectionStatus; canWrite: boolean }) {
  const t = useTranslations('admin.marketing')
  const [origin, setOrigin] = useState('')
  useEffect(() => setOrigin(window.location.origin), [])
  const token = status.shown?.verification_token
  const until = status.shown?.signed_in_until
  const signedIn = !!status.signedIn
  const value = (label: string, v: string, copy: string) => (
    <div className="mt-2 space-y-1">
      <p className="text-xs text-foreground-muted">{label}</p>
      <div className="flex min-w-0 items-center gap-2">
        <code className="min-w-0 break-all text-xs text-foreground">{v}</code>
        <CopyValue value={v} label={copy} />
      </div>
    </div>
  )

  return (
    <div data-card="" className="space-y-3 rounded-xl border border-border-default p-4">
      <p className="text-sm font-medium text-foreground">{t('marketplace.connect.ebay.title')}</p>
      <ol className="list-decimal space-y-4 ps-5 text-xs text-foreground-secondary">
        <li>
          {t.rich('marketplace.connect.ebay.keys', {
            link: chunks => (
              <a className="underline" href="https://developer.ebay.com/my/keys" target="_blank" rel="noreferrer">
                {chunks}
              </a>
            ),
          })}
        </li>
        <li>
          {t('marketplace.connect.ebay.deletion')}
          {value(t('marketplace.connect.ebay.deletionAddress'), status.pushUrl, t('marketplace.connect.ebay.copyDeletionAddress'))}
          {token ? value(t('marketplace.connect.ebay.token'), token, t('marketplace.connect.ebay.copyToken')) : <p className="mt-2 text-xs text-foreground-muted">{t('marketplace.connect.ebay.tokenAfterSave')}</p>}
        </li>
        <li>
          {t('marketplace.connect.ebay.ruName')}
          {origin && value(t('marketplace.connect.ebay.callback'), `${origin}${EBAY_CALLBACK_PATH}`, t('marketplace.connect.ebay.copyCallback'))}
        </li>
        <li>
          {t('marketplace.connect.ebay.signIn')}
          {canWrite && (
            <div className="mt-2 flex flex-wrap items-center gap-2">
              <button type="button" className={signedIn ? btnGhost : btnPrimary} disabled={!status.connected} onClick={() => window.location.assign(EBAY_CONNECT_PATH)}>
                <LogIn className="w-4 h-4" /> {signedIn ? t('marketplace.connect.ebay.signInAgain') : t('marketplace.connect.ebay.signInButton')}
              </button>
              {!status.connected && <span className="text-xs text-foreground-muted">{t('marketplace.connect.ebay.saveFirst')}</span>}
            </div>
          )}
        </li>
        <li>{t('marketplace.connect.ebay.choose')}</li>
      </ol>
      {signedIn && <p className="text-xs text-foreground-secondary">{until ? t('marketplace.connect.ebay.signedInUntil', { date: when(until) }) : t('marketplace.connect.ebay.signedIn')}</p>}
      {signedIn && <EbayCategories canWrite={canWrite} />}
      {status.connected && <EbaySitePricing />}
    </div>
  )
}
