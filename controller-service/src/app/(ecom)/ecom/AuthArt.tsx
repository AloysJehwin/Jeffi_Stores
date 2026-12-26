import type { ReactNode } from 'react'
import Link from './EcomLink'
import { CheckMark } from './Shapes'
import { Reveal, Stagger, StaggerItem, Zari } from './_ui/motion'
import { ByVisitor } from './_visitor/Visitor'

// i18n-keys: controller.ecom.auth.split.*
/** What a store gets, in the words of the visitor's country. */
export const authPoints = (t: (key: string) => string): ReactNode[] => [
  t('auth.split.storefront'),
  <ByVisitor key="payments" india={t('auth.split.payments')} abroad={t('auth.split.paymentsAbroad')} />,
  <ByVisitor key="delivery" india={t('auth.split.delivery')} abroad={t('auth.split.deliveryAbroad')} />,
  t('auth.split.live'),
]

/** The sign-in and sign-up art panel: a burgundy band with slow gold rings, rose and sandal shapes and the value points. */
export default function AuthArt({ title, points, footnote, link = true }: { title: string; points: ReactNode[]; footnote: string; link?: boolean }) {
  const brand = (
    <>
      <span className="inline-flex items-center justify-center w-8 h-8 rounded-full bg-[var(--org-gold)] text-[var(--org-band)]">J</span>
      Jeffi Commerce
    </>
  )
  return (
    <div className="org-band-burgundy relative hidden lg:flex flex-col justify-between overflow-hidden p-12">
      <div aria-hidden className="ecom-float-slow absolute -bottom-32 -end-32 h-[420px] w-[420px] rounded-full border border-[var(--org-gold)] opacity-50" />
      <div aria-hidden className="ecom-float absolute -bottom-10 -end-10 h-[240px] w-[240px] rounded-full border border-[var(--org-gold)] opacity-30" />
      <div aria-hidden className="ecom-float-slow absolute top-24 -start-16 h-44 w-44 rounded-[46%_54%_60%_40%/55%_45%_55%_45%] bg-[var(--org-burgundy-bright)] opacity-40" />
      <div aria-hidden className="ecom-float org-rose absolute top-1/2 end-16 h-16 w-40 rounded-full opacity-20" />
      <div aria-hidden className="ecom-float-slow absolute top-16 end-24 h-5 w-5 rounded-full bg-[var(--org-gold)] opacity-70" />
      {link ? (
        <Link href="/" className="relative flex items-center gap-2 font-display font-black text-xl">{brand}</Link>
      ) : (
        <span className="relative flex items-center gap-2 font-display font-black text-xl">{brand}</span>
      )}
      <div className="relative">
        <Reveal>
          <h2 className="font-display font-black text-4xl xl:text-5xl leading-[1.05] break-words">{title}</h2>
          <Zari className="mt-6 max-w-xs" />
        </Reveal>
        <Stagger as="ul" className="mt-8 space-y-3">
          {points.map((p, i) => (
            <StaggerItem as="li" key={i} className="flex min-w-0 items-center gap-3 opacity-90">
              <span className="inline-flex shrink-0 items-center justify-center w-5 h-5 rounded-full bg-[var(--org-gold)]">
                <CheckMark className="w-3 h-3 text-[var(--org-band)]" />
              </span>
              <span className="min-w-0 break-words">{p}</span>
            </StaggerItem>
          ))}
        </Stagger>
      </div>
      <p className="relative min-w-0 break-words text-sm opacity-70">{footnote}</p>
    </div>
  )
}
