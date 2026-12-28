import Link from 'next/link'
import type { ReactNode } from 'react'
import { ArrowRight, ExternalLink } from 'lucide-react'

export interface HeroAction {
  href: string
  label: string
  /** Opens in a new tab. */
  external?: boolean
}

const BTN = 'inline-flex min-h-11 max-md:min-h-control max-w-full items-center justify-center gap-2 rounded-full px-5 text-sm font-semibold transition-colors focus-visible:[outline-color:var(--org-gold)]'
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
    <header className="org-band-burgundy relative isolate mb-6 max-md:mb-4 overflow-hidden rounded-2xl max-md:rounded-xl px-5 max-md:px-4 py-7 sm:px-9 sm:py-10">
      <p className="break-words text-xs font-semibold text-[var(--org-gold)]">
        {eyebrow}
      </p>
      <p className="mt-4 text-sm text-[var(--org-sand)] [overflow-wrap:anywhere] sm:text-base">
        {greeting}
      </p>
      <h1 className="mt-1 break-words font-display text-3xl font-black tracking-tight text-[var(--org-band-text)] sm:text-4xl">
        {title}
      </h1>
      <div aria-hidden className="ecom-zari mt-4 w-32" />
      <p className="mt-4 flex max-w-2xl items-start gap-2.5 text-sm text-[var(--org-sand)] [overflow-wrap:anywhere] sm:text-base">
        {live && (
          <span aria-hidden className="mt-1 grid h-4 w-4 shrink-0 place-items-center rounded-full bg-[var(--org-band-text)]">
            <span className="ecom-live-dot" />
          </span>
        )}
        <span className="min-w-0">{line}</span>
      </p>
      <div className="mt-4 flex flex-wrap items-center gap-2">
        {badges}
      </div>
      {actions.length > 0 && (
        <div className="mt-6 flex flex-wrap gap-3">
          {actions.map((a, i) => {
            const cls = i === 0 ? PRIMARY : SECONDARY // phone-controls: keep (BTN has the size)
            return a.external ? (
              <a key={a.href} href={a.href} target="_blank" rel="noreferrer" title={a.label} className={cls}>
                <span className="min-w-0 truncate">{a.label}</span>
                <ExternalLink className="h-4 w-4 shrink-0" aria-hidden />
              </a>
            ) : (
              // phone-controls: keep (BTN has the size)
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
