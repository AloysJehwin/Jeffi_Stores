'use client'

import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { useAuth } from '@/contexts/AuthContext'
import { useBusinessNavItems } from '@/components/business/AccountSidebar'
import { bp } from '@/lib/shared/business-path'

export function BusinessAccountMobileTabBar() {
  const pathname = usePathname()
  const items = useBusinessNavItems()
  return (
    <div className="lg:hidden mx-3 mt-3 mb-4">
      <div className="ui-card bg-surface-elevated rounded-xl shadow-md border border-border-default overflow-hidden">
        <div className="flex">
          {items.map(item => {
            const isActive = item.exact ? pathname === bp(item.href) : pathname.startsWith(bp(item.href))
            return (
              <Link
                key={item.href}
                href={bp(item.href)}
                className={`flex-1 flex flex-col items-center gap-1 py-3 text-xs font-medium transition-colors border-b-2 ${
                  isActive
                    ? 'text-accent-600 border-accent-500 dark:text-accent-400'
                    : 'text-foreground-muted border-transparent'
                }`}
              >
                <span className={isActive ? 'text-accent-500' : 'text-foreground-muted'}>{item.icon}</span>
                <span className="leading-tight text-center" style={{ fontSize: '10px' }}>
                  {item.label}
                </span>
              </Link>
            )
          })}
        </div>
      </div>
    </div>
  )
}

export default function BusinessAccountMobileHeader() {
  const t = useTranslations('ui.accountNav')
  const { user } = useAuth()
  const pathname = usePathname()
  const items = useBusinessNavItems()

  if (!user) return null

  const initials = `${user.firstName?.[0] || ''}${user.lastName?.[0] || ''}`.toUpperCase() || 'U'

  return (
    <>
      <div className="lg:hidden bg-accent-500 pt-8 pb-16 px-4">
        <h1 className="ui-heading text-lg font-semibold text-white/80 mb-4">{t('myAccount')}</h1>
        <div className="flex items-center gap-4">
          <Link
            href={bp('/business/account')}
            className="relative w-16 h-16 rounded-full overflow-hidden flex-shrink-0 block"
          >
            {user.avatarUrl ? (
              <img src={user.avatarUrl} alt={user.firstName} className="w-full h-full object-cover" />
            ) : (
              // theme-exempt: white tint over the accent header
              <div className="w-full h-full bg-white/20 flex items-center justify-center text-2xl font-bold text-white">
                {initials}
              </div>
            )}
          </Link>
          <div>
            <p className="text-xl font-bold text-white">
              {user.firstName} {user.lastName}
            </p>
            <p className="text-sm text-white/70 mt-0.5">{user.email}</p>
          </div>
        </div>
      </div>

      <div className="lg:hidden relative z-10 mx-4 -mt-8 mb-4">
        <div className="ui-card bg-surface-elevated rounded-xl shadow-md border border-border-default overflow-hidden">
          <div className="flex">
            {items.map(item => {
              const isActive = item.exact ? pathname === bp(item.href) : pathname.startsWith(bp(item.href))
              return (
                <Link
                  key={item.href}
                  href={bp(item.href)}
                  className={`flex-1 flex flex-col items-center gap-1 py-3 text-xs font-medium transition-colors border-b-2 ${
                    isActive
                      ? 'text-accent-600 border-accent-500 dark:text-accent-400'
                      : 'text-foreground-muted border-transparent'
                  }`}
                >
                  <span className={isActive ? 'text-accent-500' : 'text-foreground-muted'}>{item.icon}</span>
                  <span className="leading-tight text-center" style={{ fontSize: '10px' }}>
                    {item.label}
                  </span>
                </Link>
              )
            })}
          </div>
        </div>
      </div>
    </>
  )
}
