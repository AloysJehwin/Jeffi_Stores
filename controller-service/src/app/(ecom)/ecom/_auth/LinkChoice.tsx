'use client'

import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { useTranslations } from 'next-intl'
import Link from '../EcomLink'
import { PRIMARY, QUIET, Spinner } from './parts'
import { Slash } from '../_ui'

// A signed-in owner opened a sign-in link made for another number: they choose, nothing changes by itself.
// Only the number's last four digits reach the page.
export default function LinkChoice({ last4, stay }: { last4: string; stay: string }) {
  const t = useTranslations('controller.ecom')
  const router = useRouter()
  const [busy, setBusy] = useState(false)
  const [refreshing, startTransition] = useTransition()
  const waiting = busy || refreshing

  async function switchAccount() {
    setBusy(true)
    await fetch('/api/ecom/auth/signout', { method: 'POST' }).catch(() => {})
    setBusy(false)
    // Signed out, the same address shows the form with the link's number.
    startTransition(() => router.refresh())
  }

  return (
    <div className="w-full max-w-sm mx-auto">
      <h1 className="font-display font-black text-3xl sm:text-4xl text-foreground text-center sm:text-start"><Slash />{t('auth.welcomeBack')}</h1>
      <p role="status" className="mt-6 rounded-xl org-mist px-4 py-3 text-sm text-foreground">
        {t('auth.linkOtherNumber', { last4 })}
      </p>
      <div className="mt-6 space-y-4">
        <button type="button" onClick={switchAccount} disabled={waiting} className={PRIMARY}>
          {waiting && <Spinner />}
          {t('auth.linkUseNumber')}
        </button>
        <Link href={stay} className={`${QUIET} flex items-center justify-center`}>
          {t('auth.linkStay')}
        </Link>
      </div>
    </div>
  )
}
