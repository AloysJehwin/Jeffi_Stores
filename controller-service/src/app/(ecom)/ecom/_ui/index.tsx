import Link from '../EcomLink'
import type { ReactNode, ComponentProps } from 'react'

export function Eyebrow({ children, className = '' }: { children: ReactNode; className?: string }) {
  return <div className={`text-base font-medium text-foreground-muted ${className}`}>{children}</div>
}

/** The mark before a title and before the place you are at. Not read aloud. */
export function Slash() {
  return <span aria-hidden className="ecom-slash">/</span>
}

export function Display({ as: Tag = 'h2', slash = Tag !== 'h3', children, className = '' }: { as?: 'h1' | 'h2' | 'h3'; slash?: boolean; children: ReactNode; className?: string }) {
  return (
    <Tag className={`font-display font-black text-foreground leading-[1.05] break-words ${className}`}>
      {slash && <Slash />}
      {children}
    </Tag>
  )
}

type PillTone = 'solid' | 'mist' | 'ghost' | 'amber' | 'onBand'
const PILL: Record<PillTone, string> = {
  solid: 'ecom-accent-bg text-white',
  mist: 'org-mist org-mist-hover text-foreground',
  ghost: 'text-foreground underline decoration-1 underline-offset-4 hover:decoration-2 px-0',
  amber: 'bg-[var(--org-amber)] text-[var(--org-band)] hover:brightness-110',
  onBand: 'bg-[rgb(236_238_250/0.14)] text-[var(--org-band-text)] hover:bg-[rgb(236_238_250/0.24)]',
}
export function Pill({ tone = 'solid', href, className = '', children, ...rest }: { tone?: PillTone; href?: string; className?: string; children: ReactNode } & Omit<ComponentProps<'button'>, 'children'>) {
  const cls = `inline-flex items-center justify-center gap-2 rounded-full px-5 py-2.5 max-md:min-h-control max-md:py-1.5 text-center text-sm font-display font-bold transition-colors ${PILL[tone]} ${className}`
  if (href) return <Link href={href} className={cls}>{children}</Link>
  return <button className={cls} {...rest}>{children}</button>
}

export function SandCard({ children, className = '', tone = 'mist' }: { children: ReactNode; className?: string; tone?: 'mist' | 'blush' | 'accent' }) {
  const bg = tone === 'blush' ? 'org-blush' : tone === 'accent' ? 'ecom-accent-bg text-white' : 'org-mist'
  return <div className={`rounded-3xl p-7 ${bg} ${className}`}>{children}</div>
}

export function Dot({ tone = 'mint', className = '' }: { tone?: 'mint' | 'accent' | 'blush'; className?: string }) {
  if (tone === 'accent') return <span className={`inline-block w-3.5 h-3.5 rounded-full ecom-accent-bg ${className}`} />
  return (
    <span className={`inline-flex items-center justify-center w-10 h-10 rounded-full ${tone === 'blush' ? 'org-blush' : 'org-mint'} ${className}`}>
      <span className="w-3 h-3 rounded-full" style={{ background: tone === 'blush' ? 'var(--org-accent)' : 'var(--org-mint-deep)' }} />
    </span>
  )
}

export function NumberBadge({ n, tone = 'blush', className = '' }: { n: ReactNode; tone?: 'blush' | 'mint'; className?: string }) {
  return (
    <span className={`inline-flex items-center justify-center w-16 h-16 rounded-full font-display font-black text-xl text-foreground ${tone === 'mint' ? 'org-mint' : 'org-blush'} ${className}`}>
      {n}
    </span>
  )
}

export { Segmented, ChoiceChips, ChoiceCards, SelectedMark, focusRing, fieldCls, currentRowCls, choiceCardCls, type Choice } from './choice'
