import Link from 'next/link'
import { Activity, BadgeCheck, CreditCard, LifeBuoy, Store, Tags, type LucideIcon } from 'lucide-react'

export const QUICK_LINKS: { label: string; href: string; Icon: LucideIcon; primary?: boolean }[] = [
  { label: 'Stores', href: '/tenants?tab=list', Icon: Store, primary: true },
  { label: 'Approvals', href: '/approvals', Icon: BadgeCheck },
  { label: 'Billing', href: '/billing', Icon: CreditCard },
  { label: 'Pricing', href: '/pricing', Icon: Tags },
  { label: 'Support', href: '/support', Icon: LifeBuoy },
  { label: 'Store status', href: '/store-status', Icon: Activity },
]

/** The admin dashboard's quick-action bar, pointed at the controller's main pages. */
export function QuickLinks() {
  return (
    <nav aria-label="Quick links" className="rounded-xl border border-border-default bg-surface-elevated p-2">
      <ul className="grid grid-cols-3 gap-1 sm:grid-cols-6">
        {QUICK_LINKS.map(({ label, href, Icon, primary }) => (
          <li key={href}>
            <Link
              href={href}
              className="group flex min-h-[76px] flex-col items-center justify-center gap-1.5 rounded-lg py-2.5 text-xs font-medium text-foreground-secondary transition-colors duration-200 hover:bg-surface-secondary hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-500"
            >
              <span
                className={`flex h-9 w-9 items-center justify-center rounded-lg transition-colors ${primary ? 'bg-accent-500/10 text-accent-600 group-hover:bg-accent-500 group-hover:text-white' : 'bg-surface-secondary text-foreground-secondary group-hover:text-foreground'}`}
              >
                <Icon className="h-5 w-5" />
              </span>
              <span className="text-center leading-tight">{label}</span>
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  )
}
