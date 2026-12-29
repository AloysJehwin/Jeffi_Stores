'use client'
import { useSearchParams } from 'next/navigation'
import { Monitor } from 'lucide-react'
import { useTranslations } from 'next-intl'
import ClosableNote from '@/components/ui/ClosableNote'

// `null` as the state: with the router's own state in it, useSearchParams would not follow the new address.
function dropParam() {
  const url = new URL(window.location.href)
  url.searchParams.delete('desktop_required')
  window.history.replaceState(null, '', url)
}

/** Says why a phone was brought back from a form that needs a computer. */
export default function DesktopRequiredBanner() {
  const t = useTranslations('admin.core')
  const params = useSearchParams()
  if (!params.get('desktop_required')) return null
  return (
    <ClosableNote id="desktop-required" icon={<Monitor />} title={t('shell.desktopRequired.title')} onClose={dropParam} className="mx-4 mt-4 md:hidden">
      {t('shell.desktopRequired.body')}
    </ClosableNote>
  )
}
