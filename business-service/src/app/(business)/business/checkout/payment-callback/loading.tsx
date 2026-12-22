import { useTranslations } from 'next-intl'
import { Loader2 } from 'lucide-react'

// The page itself is this spinner while it hands the payment back to checkout.
export default function Loading() {
  const t = useTranslations('business.checkout')
  return (
    <div className="min-h-screen bg-surface flex items-center justify-center px-4" role="status" aria-busy="true">
      <div className="text-center space-y-3">
        <Loader2 className="w-8 h-8 text-accent-500 animate-spin mx-auto" />
        <p className="text-sm text-foreground-secondary">{t('confirming.title')}</p>
      </div>
    </div>
  )
}
