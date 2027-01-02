import type { ReactNode } from 'react'
import Link from './EcomLink'
import { CheckMark } from './Shapes'
import { Reveal, Stagger, StaggerItem } from './_ui/motion'
import { Slash } from './_ui'
import { ByVisitor } from './_visitor/Visitor'

// i18n-keys: controller.ecom.auth.split.*
/** What a store gets, in the words of the visitor's country. */
export const authPoints = (t: (key: string) => string): ReactNode[] => [
  t('auth.split.storefront'),
  <ByVisitor key="payments" india={t('auth.split.payments')} abroad={t('auth.split.paymentsAbroad')} />,
  <ByVisitor key="delivery" india={t('auth.split.delivery')} abroad={t('auth.split.deliveryAbroad')} />,
  t('auth.split.live'),
]

/** The sign-in and sign-up art panel: the value points beside the form, with the glow under them. */
export default function AuthArt({ title, points, footnote, link = true }: { title: string; points: ReactNode[]; footnote: string; link?: boolean }) {
  return (
    <div className="org-glow relative hidden lg:flex flex-col justify-between overflow-hidden p-12">
      {link ? (
        <Link href="/" className="relative flex items-center gap-2 font-display font-black text-2xl">Jeffi Commerce</Link>
      ) : (
        <span className="relative flex items-center gap-2 font-display font-black text-2xl">Jeffi Commerce</span>
      )}
      <div className="relative">
        <Reveal>
          <h2 className="font-display font-black text-5xl xl:text-6xl leading-[1.03] break-words"><Slash />{title}</h2>
        </Reveal>
        <Stagger as="ul" className="mt-8 space-y-3">
          {points.map((p, i) => (
            <StaggerItem as="li" key={i} className="flex min-w-0 items-center gap-3 text-lg">
              <span className="inline-flex shrink-0 items-center justify-center w-6 h-6 rounded-full org-accent-bg">
                <CheckMark className="w-3.5 h-3.5" />
              </span>
              <span className="min-w-0 break-words">{p}</span>
            </StaggerItem>
          ))}
        </Stagger>
      </div>
      <p className="relative min-w-0 break-words text-sm text-foreground-muted">{footnote}</p>
    </div>
  )
}
