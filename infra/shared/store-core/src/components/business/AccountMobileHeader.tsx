'use client'

import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { ChevronLeft } from 'lucide-react'
import { useAuth } from '@/contexts/AuthContext'
import { businessBackLink, useBusinessNavItems } from '@/components/business/AccountSidebar'
import { bp } from '@/lib/shared/business-path'
import Ltr from '@/components/ui/Ltr'

/** The account sections as phone tabs: two rows of three under sm (six in a row leaves ~56 px a label), one row above. */
function MobileTabs() {
  const pathname = usePathname()
  const items = useBusinessNavItems()
  return (
    <div className="ui-card bg-surface-elevated rounded-xl shadow-md border border-border-default overflow-hidden">
      <nav className="grid grid-cols-3 sm:flex">
        {items.map(item => {
          const isActive = item.exact ? pathname === bp(item.href) : pathname.startsWith(bp(item.href))
          return (
            <Link
              key={item.href}
              href={bp(item.href)}
              aria-current={isActive ? 'page' : undefined}
              className={`flex-1 min-w-0 min-h-14 flex flex-col items-center justify-center gap-1 px-0.5 py-2 max-md:min-h-control font-medium transition-colors border-b-2 ${
                isActive
                  ? 'text-accent-600 border-accent-500 dark:text-accent-400'
                  : 'text-foreground-muted border-transparent'
              }`}
            >
              <span className={isActive ? 'text-accent-500' : 'text-foreground-muted'}>{item.icon}</span>
              <span className="max-w-full text-xs leading-tight text-center [overflow-wrap:anywhere]">{item.label}</span>
            </Link>
          )
        })}
      </nav>
    </div>
  )
}

export function BusinessAccountMobileTabBar() {
  return (
    <div className="lg:hidden mx-3 max-md:mx-4 mt-3 mb-4">
      <MobileTabs />
    </div>
  )
}

export default function BusinessAccountMobileHeader() {
  const t = useTranslations('ui.accountNav')
  const { user } = useAuth()
  const pathname = usePathname()

  if (!user) return null

  // A detail page (one order, one quote) leads with its own content: a back link instead of the profile banner.
  const back = businessBackLink(pathname)
  if (back) {
    return (
      <div className="lg:hidden border-b border-border-default bg-surface-elevated">
        <div className="container mx-auto px-2 py-1">
          <Link
            href={bp(back.href)}
            className="inline-flex items-center gap-1 min-h-11 ps-1 pe-3 rounded-lg text-sm font-medium text-accent-600 dark:text-accent-400 hover:bg-surface-secondary"
          >
            <ChevronLeft className="w-5 h-5 shrink-0" aria-hidden />
            {t(back.labelKey)}
          </Link>
        </div>
      </div>
    )
  }

  const initials = `${user.firstName?.[0] || ''}${user.lastName?.[0] || ''}`.toUpperCase() || 'U'

  return (
    <>
      <div className="lg:hidden bg-accent-500 pt-6 pb-14 px-4">
        <h1 className="ui-heading text-lg font-semibold text-white/80 mb-3">{t('myAccount')}</h1>
        <div className="flex items-center gap-4">
          <Link
            href={bp('/business/account')}
            className="relative w-14 h-14 rounded-full overflow-hidden flex-shrink-0 block"
          >
            {user.avatarUrl ? (
              <img src={user.avatarUrl} alt={user.firstName} className="w-full h-full object-cover" />
            ) : (
              // theme-exempt: white tint over the accent header
              <div className="w-full h-full bg-white/20 flex items-center justify-center text-xl font-bold text-white">
                {initials}
              </div>
            )}
          </Link>
          <div className="min-w-0">
            <p className="text-xl font-bold text-white truncate">
              {user.firstName} {user.lastName}
            </p>
            <p className="text-sm text-white/70 mt-0.5 truncate"><Ltr>{user.email}</Ltr></p>
          </div>
        </div>
      </div>

      <div className="lg:hidden relative z-10 mx-4 -mt-8 mb-4 max-md:mb-0">
        <MobileTabs />
      </div>
    </>
  )
}
