import { useTranslations } from 'next-intl'
import { SHOWCASE_TRIAL_DAYS } from '@/lib/showcase/types'
import Link from '../EcomLink'

/** Sign-up that continues to the Showcase builder (AuthSplit → /onboard → /onboard/showcase). */
export const SHOWCASE_SIGNUP = '/signup?service=showcase'

/** The free way in for a visitor not ready for a store: "Not ready for a store? Free business website, 7 days free". */
export function ShowcaseOffer({ href = SHOWCASE_SIGNUP, onBand = false, className = '' }: { href?: string; onBand?: boolean; className?: string }) {
  const t = useTranslations('controller.ecom')
  return (
    <p className={`text-sm break-words ${onBand ? 'opacity-90' : 'text-foreground-secondary'} ${className}`}>
      {t('site.showcaseOffer.lead')}{' '}
      <Link href={href} className={`font-display font-bold underline underline-offset-4 ecom-focus ${onBand ? 'text-[var(--org-amber)]' : 'ecom-accent-text'}`}>
        {t('site.showcaseOffer.cta', { days: SHOWCASE_TRIAL_DAYS })}
      </Link>
    </p>
  )
}
