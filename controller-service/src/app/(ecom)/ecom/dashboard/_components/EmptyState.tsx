import Link from 'next/link'
import { Sparkles, type LucideIcon } from 'lucide-react'
import type { ReactNode } from 'react'
import { primaryBtn } from '../../onboard/ui'
import { cardCls } from './surface'

const isLink = (a: unknown): a is { href: string; label: string } => !!a && typeof a === 'object' && 'href' in a && 'label' in a

/** The page's icon on a sand disc. Decorative. */
function Art({ icon: Icon }: { icon: LucideIcon }) {
  return (
    <span aria-hidden className="org-sand org-burgundy-text mb-4 inline-flex h-12 w-12 items-center justify-center rounded-full">
      <Icon className="h-5 w-5" />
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
    <div className={`flex flex-col items-center text-center ${bare ? 'px-6 max-md:px-4 py-10' : `${cardCls} py-10`}`}>
      <Art icon={icon ?? Sparkles} />
      <p className="max-w-full break-words text-base font-semibold text-foreground">{title}</p>
      {children && <div className="mt-1.5 w-full max-w-md break-words text-sm text-foreground-secondary">{children}</div>}
      {action && (
        <div className="mt-5 max-w-full">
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
