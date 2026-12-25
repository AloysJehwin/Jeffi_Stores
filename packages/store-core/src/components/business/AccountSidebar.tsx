'use client'

import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { bp } from '@/lib/shared/business-path'
import { useStoreConfig } from '@/contexts/StoreConfigContext'

export const navItems = [
  {
    href: '/business/account',
    labelKey: 'profile',
    exact: true,
    icon: (
      <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
        <path
          strokeLinecap="round"
          strokeLinejoin="round"
          strokeWidth={2}
          d="M16 7a4 4 0 11-8 0 4 4 0 018 0zM12 14a7 7 0 00-7 7h14a7 7 0 00-7-7z"
        />
      </svg>
    ),
  },
  {
    href: '/business/account/orders',
    labelKey: 'myOrders',
    exact: false,
    icon: (
      <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
        <path
          strokeLinecap="round"
          strokeLinejoin="round"
          strokeWidth={2}
          d="M16 11V7a4 4 0 00-8 0v4M5 9h14l1 12H4L5 9z"
        />
      </svg>
    ),
  },
  {
    href: '/business/quotes',
    labelKey: 'myQuotes',
    exact: false,
    icon: (
      <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
        <path
          strokeLinecap="round"
          strokeLinejoin="round"
          strokeWidth={2}
          d="M8 7v8a2 2 0 002 2h6M8 7V5a2 2 0 012-2h4.586a1 1 0 01.707.293l4.414 4.414a1 1 0 01.293.707V15a2 2 0 01-2 2h-2M8 7H6a2 2 0 00-2 2v10a2 2 0 002 2h8a2 2 0 002-2v-2"
        />
      </svg>
    ),
  },
  {
    href: '/business/account/transactions',
    labelKey: 'transactions',
    exact: false,
    icon: (
      <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
        <path
          strokeLinecap="round"
          strokeLinejoin="round"
          strokeWidth={2}
          d="M9 14l6-6m-5.5.5h.01m4.99 5h.01M19 21V5a2 2 0 00-2-2H7a2 2 0 00-2 2v16l3.5-2 3.5 2 3.5-2 3.5 2z"
        />
      </svg>
    ),
  },
  {
    href: '/business/account/addresses',
    labelKey: 'myAddresses',
    exact: false,
    icon: (
      <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
        <path
          strokeLinecap="round"
          strokeLinejoin="round"
          strokeWidth={2}
          d="M17.657 16.657L13.414 20.9a1.998 1.998 0 01-2.827 0l-4.244-4.243a8 8 0 1111.314 0z"
        />
        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 11a3 3 0 11-6 0 3 3 0 016 0z" />
      </svg>
    ),
  },
]

const subscriptionsNavItem = {
  href: '/business/account/subscriptions',
  labelKey: 'subscriptions',
  exact: false,
  icon: (
    <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
      <path
        strokeLinecap="round"
        strokeLinejoin="round"
        strokeWidth={2}
        d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15"
      />
    </svg>
  ),
}

export function useBusinessNavItems() {
  const t = useTranslations('ui.accountNav')
  const subscriptionsEnabled = useStoreConfig().flags.subscriptionsEnabled
  const items = subscriptionsEnabled ? [...navItems.slice(0, 2), subscriptionsNavItem, ...navItems.slice(2)] : navItems
  // i18n-keys: ui.accountNav.*
  return items.map(item => ({ ...item, label: t(item.labelKey) }))
}

// On the business subdomain paths have no /business prefix.
const backLinkMap: Array<{ pattern: RegExp; labelKey: string; href: string }> = [
  { pattern: /^(?:\/business)?\/account\/orders\/.+/, labelKey: 'myOrders', href: '/business/account/orders' },
  { pattern: /^(?:\/business)?\/quotes\/.+/, labelKey: 'myQuotes', href: '/business/quotes' },
]

/** The list a detail page belongs to (one order, one quote), for its back link. */
export function businessBackLink(pathname: string) {
  return backLinkMap.find(b => b.pattern.test(pathname)) ?? null
}

export function BusinessAccountNavBar() {
  const t = useTranslations('ui.accountNav')
  const pathname = usePathname()
  const items = useBusinessNavItems()

  const activeLabel = (() => {
    const match = items
      .slice()
      .reverse()
      .find(item => (item.exact ? pathname === bp(item.href) : pathname.startsWith(bp(item.href))))
    return match?.label ?? t('myAccount')
  })()

  const backLink = businessBackLink(pathname)

  return (
    <div className="hidden lg:block sticky top-0 z-20 bg-surface shadow-sm pt-4">
      <div className="container mx-auto px-4 py-2">
        <div className="ui-card bg-surface-elevated rounded-xl border border-border-default px-3 py-1.5 flex items-center gap-3">
          <span className="text-sm font-semibold text-foreground whitespace-nowrap ps-1 hidden sm:block">
            {activeLabel}
          </span>
          <div className="hidden sm:block w-px h-5 bg-border-default flex-shrink-0" />
          <nav className="flex items-center gap-1 overflow-x-auto scrollbar-none flex-1">
            {items.map(item => {
              const isActive = item.exact ? pathname === bp(item.href) : pathname.startsWith(bp(item.href))
              return (
                <Link
                  key={item.href}
                  href={bp(item.href)}
                  className={`ui-btn flex items-center gap-2 px-3 py-2 max-md:min-h-control rounded-lg text-sm font-medium whitespace-nowrap transition-colors flex-shrink-0 ${
                    isActive
                      ? 'bg-accent-50 text-accent-700 dark:bg-accent-900/30 dark:text-accent-400'
                      : 'text-foreground-secondary hover:bg-surface-secondary hover:text-foreground'
                  }`}
                >
                  {item.icon}
                  {item.label}
                </Link>
              )
            })}
          </nav>
          {backLink && (
            <Link
              href={bp(backLink.href)}
              className="ui-btn flex-shrink-0 flex items-center gap-1.5 px-3 py-2 max-md:min-h-control rounded-lg text-sm font-medium text-accent-600 hover:text-accent-700 dark:text-accent-400 dark:hover:text-accent-300 hover:bg-accent-50 dark:hover:bg-accent-900/20 transition-colors whitespace-nowrap"
            >
              <svg className="w-4 h-4 rtl:-scale-x-100" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 19l-7-7 7-7" />
              </svg>
              {t(backLink.labelKey)}
            </Link>
          )}
        </div>
      </div>
    </div>
  )
}

export default function BusinessAccountSidebar() {
  const pathname = usePathname()
  const items = useBusinessNavItems()

  return (
    <div className="ui-card bg-surface-elevated rounded-lg shadow-sm border border-border-default p-4">
      <nav className="space-y-2">
        {items.map(item => {
          const isActive = item.exact ? pathname === bp(item.href) : pathname.startsWith(bp(item.href))

          return (
            <Link
              key={item.href}
              href={bp(item.href)}
              className={`ui-btn flex items-center gap-3 px-4 py-3 rounded-lg transition-colors ${
                isActive
                  ? 'bg-accent-50 text-accent-700 font-medium dark:bg-accent-900/30 dark:text-accent-400'
                  : 'text-foreground-secondary hover:bg-surface-secondary'
              }`}
            >
              {item.icon}
              {item.label}
            </Link>
          )
        })}
      </nav>
    </div>
  )
}
