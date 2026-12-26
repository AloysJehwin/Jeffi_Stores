'use client'

import { useTranslations } from 'next-intl'
import LocaleLink from '@/components/i18n/LocaleLink'
import { useBarePathname } from '@/components/i18n/LocaleRouting'
import { useAuth } from '@/contexts/AuthContext'
import { useAccountNavItems } from '@/components/visitor/AccountSidebar'

export function AccountMobileTabBar() {
  const t = useTranslations('account')
  const pathname = useBarePathname()
  const { user } = useAuth()
  const baseItems = useAccountNavItems()
  const items =
    user?.isBusiness && user.approvalStatus === 'approved'
      ? [
          ...baseItems,
          {
            href: '/account/quotes',
            labelKey: 'sidebar.quotes',
            exact: false,
            icon: (
              <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" aria-hidden="true">
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeWidth={2}
                  d="M8 7v8a2 2 0 002 2h6M8 7V5a2 2 0 012-2h4.586a1 1 0 01.707.293l4.414 4.414a1 1 0 01.293.707V15a2 2 0 01-2 2h-2M8 7H6a2 2 0 00-2 2v10a2 2 0 002 2h8a2 2 0 002-2v-2"
                />
              </svg>
            ),
          },
        ]
      : baseItems
  // i18n-keys: account.sidebar.*
  return (
    <div className="lg:hidden mx-3 max-md:mx-4 mt-3 mb-4">
      <div className="ui-card bg-surface-elevated rounded-xl shadow-md border border-border-default overflow-hidden">
        <div className="flex">
          {items.map(item => {
            const isActive = item.exact ? pathname === item.href : pathname.startsWith(item.href)
            return (
              <LocaleLink
                key={item.href}
                href={item.href}
                aria-label={t(item.labelKey)}
                title={t(item.labelKey)}
                className={`flex-1 flex items-center justify-center py-3.5 max-md:h-control max-md:py-0 transition-colors border-b-2 [&_svg]:w-5 [&_svg]:h-5 ${
                  isActive
                    ? 'text-accent-600 border-accent-500 dark:text-accent-400'
                    : 'text-foreground-muted border-transparent'
                }`}
              >
                <span className={isActive ? 'text-accent-500' : 'text-foreground-muted'}>{item.icon}</span>
              </LocaleLink>
            )
          })}
        </div>
      </div>
    </div>
  )
}

export default function AccountMobileHeader() {
  const t = useTranslations('account')
  const { user } = useAuth()
  const pathname = useBarePathname()
  const items = useAccountNavItems()

  if (!user) return null

  const initials = `${user.firstName?.[0] || ''}${user.lastName?.[0] || ''}`.toUpperCase() || 'U'

  return (
    <>
      <div className="lg:hidden bg-accent-500 pt-8 pb-16 px-4">
        <h1 className="ui-heading text-lg font-semibold text-white/80 mb-4">{t('mobileHeader.title')}</h1>
        <div className="flex items-center gap-4">
          <LocaleLink href="/account" className="relative w-16 h-16 rounded-full overflow-hidden flex-shrink-0 block">
            {user.avatarUrl ? (
              <img src={user.avatarUrl} alt={user.firstName} className="w-full h-full object-cover" />
            ) : (
              // theme-exempt: white tint over the accent header
              <div className="w-full h-full bg-white/20 flex items-center justify-center text-2xl font-bold text-white">
                {initials}
              </div>
            )}
          </LocaleLink>
          <div className="min-w-0">
            <p className="text-xl font-bold text-white truncate">
              {user.firstName} {user.lastName}
            </p>
            <p className="text-sm text-white/70 mt-0.5 truncate">{user.email}</p>
          </div>
        </div>
      </div>

      <div className="lg:hidden relative z-10 mx-4 -mt-8 mb-4 max-md:mb-0">
        <div className="ui-card bg-surface-elevated rounded-xl shadow-md border border-border-default overflow-hidden">
          <div className="flex">
            {items.map(item => {
              const isActive = item.exact ? pathname === item.href : pathname.startsWith(item.href)
              return (
                <LocaleLink
                  key={item.href}
                  href={item.href}
                  aria-label={t(item.labelKey)}
                  title={t(item.labelKey)}
                  className={`flex-1 flex items-center justify-center py-3.5 max-md:h-control max-md:py-0 transition-colors border-b-2 [&_svg]:w-5 [&_svg]:h-5 ${
                    isActive
                      ? 'text-accent-600 border-accent-500 dark:text-accent-400'
                      : 'text-foreground-muted border-transparent'
                  }`}
                >
                  <span className={isActive ? 'text-accent-500' : 'text-foreground-muted'}>{item.icon}</span>
                </LocaleLink>
              )
            })}
          </div>
        </div>
      </div>
    </>
  )
}
