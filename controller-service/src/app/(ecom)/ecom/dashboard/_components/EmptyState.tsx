import Link from 'next/link'
import { Sparkles, type LucideIcon } from 'lucide-react'
import type { ReactNode } from 'react'
import { primaryBtn } from '../../onboard/ui'
import { RISE, rise } from './rise'

const isLink = (a: unknown): a is { href: string; label: string } => !!a && typeof a === 'object' && 'href' in a && 'label' in a

/** The icon on a sandal disc with a gold orbit and two drifting beads. Decorative. */
function Art({ icon: Icon }: { icon: LucideIcon }) {
  return (
    <span aria-hidden className="relative mb-5 inline-flex h-24 w-24 items-center justify-center">
      <svg viewBox="0 0 96 96" className="absolute inset-0 h-full w-full">
        <circle cx="48" cy="48" r="34" fill="var(--org-sand)" />
        <circle cx="48" cy="48" r="45" fill="none" stroke="var(--org-gold)" strokeWidth="1" strokeDasharray="3 6" />
      </svg>
      <span className="ecom-float relative inline-flex">
        <span className="org-rose org-burgundy-text inline-flex h-12 w-12 items-center justify-center rounded-2xl shadow-sm">
          <Icon className="h-5 w-5" />
        </span>
      </span>
      <span className="ecom-float-slow absolute end-1 top-3 inline-flex">
        <span className="block h-2.5 w-2.5 rounded-full bg-[var(--org-gold)]" />
      </span>
      <span className="ecom-float absolute bottom-2 start-2 inline-flex" style={{ animationDelay: '-3s' }}>
        <span className="block h-2 w-2 rounded-full bg-[var(--org-burgundy)]" />
      </span>
    </span>
  )
}

/**
 * The console's one empty state: what is missing, why, and a link to the next step. Inside a Card by default;
 * `bare` drops the frame for one that is already inside a card or table.
 */
export function EmptyState({
  icon,
  title,
  children,
  action,
  bare = false,
}: {
  icon?: LucideIcon
  title: string
  children?: ReactNode
  action?: { href: string; label: string } | ReactNode
  bare?: boolean
}) {
  const link = isLink(action) ? action : null
  return (
    <div className={`flex flex-col items-center px-6 max-md:px-4 py-10 text-center ${bare ? '' : 'rounded-2xl border border-border-default bg-surface-elevated'}`}>
      <Art icon={icon ?? Sparkles} />
      <p className={`max-w-full break-words text-sm font-semibold text-foreground ${RISE}`} style={rise(60)}>{title}</p>
      {children && <div className={`mt-1.5 w-full max-w-md break-words text-sm text-foreground-secondary ${RISE}`} style={rise(120)}>{children}</div>}
      {action && (
        <div className={`mt-5 max-w-full ${RISE}`} style={rise(180)}>
          {link ? (
            <Link href={link.href} title={link.label} className={`${primaryBtn} ecom-sheen max-w-full max-md:min-h-control`}>
              <span className="min-w-0 truncate">{link.label}</span>
            </Link>
          ) : (
            (action as ReactNode)
          )}
        </div>
      )}
    </div>
  )
}
