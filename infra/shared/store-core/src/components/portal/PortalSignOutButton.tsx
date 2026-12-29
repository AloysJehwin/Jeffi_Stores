'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { useTranslations } from 'next-intl'

export default function PortalSignOutButton({
  endpoint,
  homeHref = '/',
  label,
}: {
  endpoint: string
  homeHref?: string
  label?: string
}) {
  const t = useTranslations('ui.portal.signOut')
  const router = useRouter()
  const [busy, setBusy] = useState(false)
  async function signOut() {
    setBusy(true)
    try {
      await fetch(endpoint, { method: 'POST' })
    } finally {
      router.push(homeHref)
      router.refresh()
    }
  }
  return (
    <button
      type="button"
      onClick={signOut}
      disabled={busy}
      className="text-sm text-white/80 hover:text-white transition-colors disabled:opacity-50"
    >
      {busy ? t('busy') : (label ?? t('label'))}
    </button>
  )
}
