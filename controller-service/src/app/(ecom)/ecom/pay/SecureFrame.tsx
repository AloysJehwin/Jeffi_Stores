import type { ReactNode } from 'react'
import { useTranslations } from 'next-intl'
import { ShieldCheck } from 'lucide-react'
import { Zari } from '../_ui/motion'

/** The calm frame around a payment: a shield that breathes above the checkout. */
export default function SecureFrame({ children }: { children: ReactNode }) {
  const t = useTranslations('controller.ecom')
  return (
    <div className="flex min-h-[70vh] flex-col items-center justify-center gap-5 px-4 py-10">
      <div className="flex flex-col items-center text-center">
        <span aria-hidden className="relative flex h-14 w-14 items-center justify-center">
          <span className="absolute inset-0 rounded-full border-2 border-[var(--org-gold)] opacity-50 [animation-duration:3s] motion-safe:animate-ping" />
          <span className="org-gold-soft absolute inset-0 rounded-full" />
          <ShieldCheck className="org-burgundy-text relative h-6 w-6" />
        </span>
        <p className="mt-3 text-sm font-semibold text-foreground">{t('wallet.secure.title')}</p>
        <p className="mt-1 max-w-xs text-xs text-foreground-muted">{t('wallet.secure.note')}</p>
        <Zari className="mt-4 w-32" />
      </div>
      <div className="flex w-full justify-center [&>*]:min-w-0">{children}</div>
    </div>
  )
}
