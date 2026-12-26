import { TicketPercent } from 'lucide-react'
import { useTranslations } from 'next-intl'
import EcomLink from './EcomLink'

/** The code of a coupon's link, for a visitor without an account. What it gives is read once they are signed in (CouponLink). */
export default function CouponNote({ code, linked }: { code: string; linked: boolean }) {
  const t = useTranslations('controller.ecom')
  return (
    <p className="org-sand flex items-center justify-center gap-2 px-4 py-2.5 text-sm text-foreground">
      <TicketPercent className="h-4 w-4 shrink-0 org-sage-text" aria-hidden />
      <span className="min-w-0 break-words">
        {t.rich('coupons.link.waiting', {
          code,
          link: chunks => (linked ? <EcomLink href="/signup" className="ecom-focus rounded font-semibold ecom-accent-text underline underline-offset-4">{chunks}</EcomLink> : chunks),
        })}
      </span>
    </p>
  )
}
