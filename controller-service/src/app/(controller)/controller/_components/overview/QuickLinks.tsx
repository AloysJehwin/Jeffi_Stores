import Link from 'next/link'
import { useTranslations } from 'next-intl'
import { Activity, BadgeCheck, CreditCard, LifeBuoy, Store, Tags, type LucideIcon } from 'lucide-react'

/** `nav` is the page's name under controller.console.nav. */
export const QUICK_LINKS: { label: string; nav: string; href: string; Icon: LucideIcon; primary?: boolean }[] = [
  { label: 'Stores', nav: 'tenants', href: '/tenants?tab=list', Icon: Store, primary: true },
  { label: 'Approvals', nav: 'approvals', href: '/approvals', Icon: BadgeCheck },
  { label: 'Billing', nav: 'billing', href: '/billing', Icon: CreditCard },
  { label: 'Pricing', nav: 'pricing', href: '/pricing', Icon: Tags },
  { label: 'Support', nav: 'support', href: '/support', Icon: LifeBuoy },
  { label: 'Store status', nav: 'storeStatus', href: '/store-status', Icon: Activity },
]

/** The admin dashboard's quick-action bar, pointed at the controller's main pages. */
export function QuickLinks() {
  const t = useTranslations('controller.console')
  return (
    <nav aria-label={t('overview.quickLinks')} className="rounded-xl border border-border-default bg-surface-elevated p-2 max-md:p-4">
      <ul className="grid grid-cols-3 gap-1 sm:grid-cols-6">
        {/* i18n-keys: controller.console.nav.* */}
        {QUICK_LINKS.map(({ nav, href, Icon, primary }) => (
          <li key={href}>
            <Link
              href={href}
              className="group flex min-h-[76px] flex-col items-center justify-center gap-1.5 rounded-lg py-2.5 max-md:min-h-control text-xs font-medium text-foreground-secondary transition-colors duration-200 hover:bg-surface-secondary hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-500"
            >
              <span
                className={`flex h-9 w-9 items-center justify-center rounded-lg transition-colors ${primary ? 'bg-accent-500/10 text-accent-600 group-hover:bg-accent-500 group-hover:text-white' : 'bg-surface-secondary text-foreground-secondary group-hover:text-foreground'}`}
              >
                <Icon className="h-5 w-5" />
              </span>
              <span className="max-w-full text-center leading-tight break-words">{t(`nav.${nav}`)}</span>
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  )
}
