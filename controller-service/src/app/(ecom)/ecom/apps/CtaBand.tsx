import type { ReactNode } from 'react'
import Link from '../EcomLink'
import { Reveal, Zari } from '@controller/app/(ecom)/ecom/_ui/motion'

const button = 'inline-flex min-h-12 max-md:min-h-control w-full sm:w-auto items-center justify-center rounded-full px-7 py-3 max-md:py-1 text-center text-base font-display font-bold focus-visible:outline-[var(--org-gold)]'

/** The burgundy closing band of the apps pages. */
export default function CtaBand({ title, body, note, primary, secondary, after }: {
  title: ReactNode
  body: ReactNode
  note: ReactNode
  primary: { href: string; label: string }
  secondary: { href: string; label: string }
  after?: ReactNode
}) {
  return (
    <section className="w-full px-4 sm:px-6 lg:px-12 py-10 sm:py-16">
      <Reveal className="org-band-burgundy relative overflow-hidden rounded-[2rem] sm:rounded-[2.5rem] px-5 py-12 sm:px-10 sm:py-20 text-center">
        <Zari className="absolute inset-x-8 top-0" />
        <span aria-hidden className="ecom-float-slow absolute -start-16 -top-16 h-44 w-44 rounded-full border border-[var(--org-gold)] opacity-30" />
        <span aria-hidden className="ecom-float absolute -end-10 -bottom-20 h-56 w-56 rounded-full border border-[var(--org-gold)] opacity-30" />
        <h2 className="relative mx-auto max-w-2xl font-display font-black text-3xl sm:text-5xl leading-[1.1] tracking-tight break-words">{title}</h2>
        <p className="relative mx-auto mt-4 max-w-xl break-words text-base sm:text-lg opacity-90">{body}</p>
        <p className="relative mt-2 break-words text-sm opacity-75">{note}</p>
        <div className="relative mt-8 flex flex-col items-stretch gap-3 sm:flex-row sm:justify-center">
          <Link href={primary.href} className={`${button} ecom-lift bg-surface-elevated org-burgundy-text`}>{primary.label}</Link>
          <Link href={secondary.href} className={`${button} border border-[var(--org-gold)] text-[var(--org-band-text)]`}>{secondary.label}</Link>
        </div>
        {after && <div className="relative mt-6">{after}</div>}
      </Reveal>
    </section>
  )
}
