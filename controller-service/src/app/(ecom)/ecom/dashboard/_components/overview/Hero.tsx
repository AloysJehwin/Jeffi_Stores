import Link from 'next/link'
import type { ReactNode } from 'react'
import { ArrowRight, ExternalLink } from 'lucide-react'
import { RISE, rise } from '../rise'

export interface HeroAction {
  href: string
  label: string
  /** Opens in a new tab. */
  external?: boolean
}

const BTN = 'inline-flex min-h-11 max-w-full items-center justify-center gap-2 rounded-full px-5 text-sm font-semibold transition-colors focus-visible:[outline-color:var(--org-gold)]'
const PRIMARY = `${BTN} ecom-sheen bg-[var(--org-band-text)] text-[var(--org-band)]`
const SECONDARY = `${BTN} border border-[var(--org-gold)] text-[var(--org-band-text)] hover:bg-[var(--org-burgundy-deep)]`

/** The Overview's greeting band: whose store this is, where it stands and what to do next (the first action leads). */
export default function Hero({
  eyebrow,
  greeting,
  title,
  line,
  live = false,
  badges,
  actions,
}: {
  eyebrow: string
  greeting: string
  title: string
  line: ReactNode
  live?: boolean
  badges: ReactNode
  actions: HeroAction[]
}) {
  return (
    <header className="org-band-burgundy relative isolate mb-6 max-md:mb-4 overflow-hidden rounded-[2rem] px-5 max-md:px-4 py-7 sm:px-9 sm:py-10">
      <span aria-hidden className="ecom-float-slow absolute -end-16 -top-20 -z-10 h-64 w-64 rounded-full border border-dashed border-[var(--org-gold)] opacity-30" />
      <span aria-hidden className="ecom-float absolute -bottom-10 end-8 -z-10 hidden h-32 w-32 rounded-full bg-[var(--org-burgundy)] opacity-40 sm:block" />
      <span aria-hidden className="ecom-float absolute end-40 top-10 -z-10 hidden h-3 w-3 rounded-full bg-[var(--org-gold)] md:block" />

      <p className={`${RISE} break-words text-xs font-semibold uppercase tracking-widest text-[var(--org-gold)]`} style={rise()}>
        {eyebrow}
      </p>
      <p className={`${RISE} mt-4 text-sm text-[var(--org-sand)] [overflow-wrap:anywhere] sm:text-base`} style={rise(70)}>
        {greeting}
      </p>
      <h1 className={`${RISE} mt-1 break-words font-display text-3xl font-black tracking-tight text-[var(--org-band-text)] sm:text-4xl lg:text-5xl`} style={rise(140)}>
        {title}
      </h1>
      <div aria-hidden className="ecom-zari mt-4 w-32" />
      <p className={`${RISE} mt-4 flex max-w-2xl items-start gap-2.5 text-sm text-[var(--org-sand)] [overflow-wrap:anywhere] sm:text-base`} style={rise(210)}>
        {live && (
          <span aria-hidden className="mt-1 grid h-4 w-4 shrink-0 place-items-center rounded-full bg-[var(--org-band-text)]">
            <span className="ecom-live-dot" />
          </span>
        )}
        <span className="min-w-0">{line}</span>
      </p>
      <div className={`${RISE} mt-4 flex flex-wrap items-center gap-2`} style={rise(280)}>
        {badges}
      </div>
      {actions.length > 0 && (
        <div className={`${RISE} mt-6 flex flex-wrap gap-3`} style={rise(350)}>
          {actions.map((a, i) => {
            const cls = i === 0 ? PRIMARY : SECONDARY // phone-controls: keep (BTN is min-h-11: 44 at every size)
            return a.external ? (
              <a key={a.href} href={a.href} target="_blank" rel="noreferrer" title={a.label} className={cls}>
                <span className="min-w-0 truncate">{a.label}</span>
                <ExternalLink className="h-4 w-4 shrink-0" aria-hidden />
              </a>
            ) : (
              // phone-controls: keep (BTN is min-h-11: 44 at every size)
              <Link key={a.href} href={a.href} title={a.label} className={cls}>
                <span className="min-w-0 truncate">{a.label}</span>
                {i === 0 && <ArrowRight className="h-4 w-4 shrink-0" aria-hidden />}
              </Link>
            )
          })}
        </div>
      )}
    </header>
  )
}
