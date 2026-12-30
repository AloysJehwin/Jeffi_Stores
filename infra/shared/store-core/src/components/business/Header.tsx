'use client'

import { useState, useEffect, useRef } from 'react'
import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { Menu, ShoppingCart, X } from 'lucide-react'
import SearchBar from '@/components/visitor/SearchBar'
import Popover from '@/components/ui/Popover'
import ThemeToggle from '@/components/ThemeToggle'
import { useCart } from '@/contexts/CartContext'
import { useAuth } from '@/contexts/AuthContext'
import { useStoreConfig } from '@/contexts/StoreConfigContext'
import { bp } from '@/lib/shared/business-path'
import Ltr from '@/components/ui/Ltr'

export default function BusinessHeader() {
  const t = useTranslations('business.nav')
  const tc = useTranslations('common')
  const { cartCount } = useCart()
  const { user, logout } = useAuth()
  const { identity } = useStoreConfig()
  const pathname = usePathname()
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false)
  const [searchOpen, setSearchOpen] = useState(false)
  const [pulseBadge, setPulseBadge] = useState(false)
  const [userMenuOpen, setUserMenuOpen] = useState(false)
  const prevCount = useRef(cartCount)
  const userMenuRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (cartCount > prevCount.current) {
      setPulseBadge(true)
      const timer = setTimeout(() => setPulseBadge(false), 500)
      prevCount.current = cartCount
      return () => clearTimeout(timer)
    }
    prevCount.current = cartCount
  }, [cartCount])

  useEffect(() => {
    setMobileMenuOpen(false)
    setUserMenuOpen(false)
  }, [pathname])

  useEffect(() => {
    if (!mobileMenuOpen) return
    const prev = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setMobileMenuOpen(false)
    window.addEventListener('keydown', onKey)
    return () => {
      document.body.style.overflow = prev
      window.removeEventListener('keydown', onKey)
    }
  }, [mobileMenuOpen])

  const NAV = [
    { href: '/business', label: t('home') },
    { href: '/business/products', label: t('products') },
    { href: '/business/categories', label: t('categories') },
    { href: '/business/about', label: t('about'), wide: true },
    { href: '/business/support', label: t('support'), wide: true },
  ]
  // Home is a prefix of every portal path, so it only lights up on itself.
  const isActive = (href: string) => (href === '/business' ? pathname === bp(href) : pathname.startsWith(bp(href)))

  return (
    <>
      <header className="bg-surface-elevated shadow-sm dark:shadow-none dark:border-b dark:border-border-default fixed top-0 start-0 end-0 z-40 w-full">
        <div className="container mx-auto px-3 sm:px-4 relative">
          <div className="flex items-center justify-between h-16 sm:h-16 lg:h-20 gap-3">
            {/* Logo */}
            <Link href={bp('/business')} className="flex items-center min-w-0 max-md:min-h-control lg:shrink-0">
              <div className="flex items-center gap-2 sm:gap-3 min-w-0">
                {identity.logoUrl && (
                  <img src={identity.logoUrl} alt={t('logoAlt', { name: identity.name })} className="h-8 sm:h-10 lg:h-12 w-auto shrink-0" />
                )}
                <div className="min-w-0">
                  <div className="text-base sm:text-lg lg:text-xl font-bold text-secondary-500 dark:text-primary-400 leading-tight truncate">
                    {identity.name}
                  </div>
                  <div className="text-[10px] sm:text-xs text-accent-500 font-semibold leading-tight">{t('portal')}</div>
                </div>
              </div>
            </Link>

            {/* Desktop Nav: `wide` links drop out below xl so no label wraps */}
            <nav
              className={`hidden lg:flex items-center gap-5 xl:gap-8 whitespace-nowrap transition-all duration-300 ${
                searchOpen
                  ? 'opacity-0 pointer-events-none -translate-y-1 invisible'
                  : 'opacity-100 translate-y-0 visible'
              }`}
              aria-hidden={searchOpen}
            >
              {NAV.map(({ href, label, wide }) => (
                <Link
                  key={href}
                  href={bp(href)}
                  className={`font-medium transition-colors ${wide ? 'hidden xl:inline' : ''} ${
                    isActive(href)
                      ? 'text-accent-500'
                      : 'text-foreground-secondary hover:text-accent-500'
                  }`}
                >
                  {label}
                </Link>
              ))}
            </nav>

            {/* Right Actions */}
            <div className="flex items-center gap-1 sm:gap-4 shrink-0">
              <SearchBar
                isOpen={searchOpen}
                onOpen={() => setSearchOpen(true)}
                onClose={() => setSearchOpen(false)}
                basePath={bp('/business/products')}
              />

              {/* Cart */}
              <Link
                href={bp('/business/cart')}
                aria-label={t('cart')}
                className="p-2.5 min-w-[44px] min-h-[44px] flex items-center justify-center text-foreground-secondary hover:text-accent-500 transition-all active:scale-95 relative group"
              >
                <ShoppingCart className="w-6 h-6 transition-transform group-hover:scale-110" aria-hidden />
                {cartCount > 0 && (
                  <span
                    className={`ui-badge absolute top-0.5 end-0.5 bg-accent-500 text-white text-xs font-bold rounded-full w-5 h-5 flex items-center justify-center transition-transform duration-300 ${pulseBadge ? 'animate-cart-pulse' : ''}`}
                  >
                    {cartCount}
                  </span>
                )}
              </Link>

              {/* User menu */}
              <div className="hidden sm:block relative" ref={userMenuRef}>
                <button
                  type="button"
                  onClick={() => setUserMenuOpen(o => !o)}
                  aria-label={t('account')}
                  aria-haspopup="menu"
                  aria-expanded={userMenuOpen}
                  className="ui-btn flex items-center gap-2 p-1.5 min-h-[44px] max-md:min-h-control rounded-lg hover:bg-surface-secondary transition-colors"
                >
                  <div className="w-8 h-8 rounded-full bg-accent-500 flex items-center justify-center text-white text-sm font-bold">
                    {user?.firstName?.[0]?.toUpperCase() || 'B'}
                  </div>
                  <span className="hidden lg:block text-sm font-medium text-foreground max-w-[120px] truncate">
                    {user?.firstName || t('account')}
                  </span>
                </button>
                <Popover open={userMenuOpen} anchor={userMenuRef} placement="bottom-end" onDismiss={() => setUserMenuOpen(false)} className="ui-raised w-48 bg-surface-elevated border border-border-default rounded-xl shadow-lg py-1">
                    <Link
                      href={bp('/business/account')}
                      className="flex items-center min-h-11 lg:min-h-0 px-4 py-2.5 text-sm text-foreground hover:bg-surface-secondary transition-colors"
                    >
                      {t('profile')}
                    </Link>
                    <Link
                      href={bp('/business/account/orders')}
                      className="flex items-center min-h-11 lg:min-h-0 px-4 py-2.5 text-sm text-foreground hover:bg-surface-secondary transition-colors"
                    >
                      {t('orders')}
                    </Link>
                    <Link
                      href={bp('/business/quotes')}
                      className="flex items-center min-h-11 lg:min-h-0 px-4 py-2.5 text-sm text-foreground hover:bg-surface-secondary transition-colors"
                    >
                      {t('quotes')}
                    </Link>
                    <div className="border-t border-border-default my-1" />
                    <button
                      type="button"
                      onClick={logout}
                      className="flex items-center w-full min-h-11 lg:min-h-0 text-start px-4 py-2.5 text-sm text-red-500 hover:bg-surface-secondary transition-colors"
                    >
                      {t('signOut')}
                    </button>
                </Popover>
              </div>

              <div className="hidden lg:block">
                <ThemeToggle variant="header" />
              </div>

              {/* Mobile menu button */}
              <button
                type="button"
                className="lg:hidden p-2.5 min-w-[44px] min-h-[44px] flex items-center justify-center text-foreground-secondary hover:text-accent-500 transition-all active:scale-90"
                onClick={() => setMobileMenuOpen(true)}
                aria-label={t('openMenu')}
                aria-expanded={mobileMenuOpen}
              >
                <Menu className="w-6 h-6" aria-hidden />
              </button>
            </div>
          </div>
        </div>
      </header>

      {/* Mobile drawer */}
      {mobileMenuOpen && (
        <>
          <div
            className={`fixed inset-0 z-50 bg-black/50 transition-opacity duration-300 ${mobileMenuOpen ? 'opacity-100' : 'opacity-0 pointer-events-none'}`}
            onClick={() => setMobileMenuOpen(false)}
          />
          <div
            role="dialog"
            aria-modal="true"
            aria-label={t('menu')}
            className={`ui-raised fixed top-0 start-0 bottom-0 z-50 w-4/5 max-w-xs bg-surface-elevated shadow-xl flex flex-col overflow-y-auto transition-transform duration-300 ease-in-out ${mobileMenuOpen ? 'translate-x-0' : '-translate-x-full rtl:translate-x-full'}`}
          >
            <div className="flex items-center justify-between p-4 border-b border-border-default">
              <Link href={bp('/business')} className="flex items-center gap-2 min-w-0" onClick={() => setMobileMenuOpen(false)}>
                {identity.logoUrl && <img src={identity.logoUrl} alt={identity.name} className="h-10 w-auto shrink-0" />}
                <div className="min-w-0">
                  <span className="block truncate font-bold text-secondary-500 dark:text-primary-400">{identity.name}</span>
                  <p className="text-xs text-accent-500 font-semibold">{t('portal')}</p>
                </div>
              </Link>
              <button
                type="button"
                onClick={() => setMobileMenuOpen(false)}
                aria-label={t('closeMenu')}
                className="ui-btn shrink-0 w-11 max-md:w-control h-11 max-md:h-control flex items-center justify-center text-foreground-muted hover:text-foreground rounded-lg"
              >
                <X className="w-6 h-6" aria-hidden />
              </button>
            </div>

            {/* Main nav */}
            <nav className="flex flex-col p-4 gap-1">
              {NAV.map(({ href, label }) => (
                <Link
                  key={href}
                  href={bp(href)}
                  className={`ui-btn px-4 py-3 rounded-lg text-sm font-medium transition-colors ${
                    isActive(href)
                      ? 'bg-accent-50 text-accent-700 dark:bg-accent-900/30 dark:text-accent-400'
                      : 'text-foreground-secondary hover:bg-surface-secondary'
                  }`}
                >
                  {label}
                </Link>
              ))}
            </nav>

            <div className="border-t border-border-default mx-4" />

            {/* Cart */}
            <div className="flex flex-col p-4 gap-1">
              <Link
                href={bp('/business/cart')}
                className="ui-btn flex items-center justify-between px-4 py-3 rounded-lg text-foreground-secondary hover:bg-surface-secondary transition-colors"
                onClick={() => setMobileMenuOpen(false)}
              >
                <span className="font-medium">{t('cart')}</span>
                {cartCount > 0 && (
                  <span className="ui-badge bg-accent-500 text-white text-xs font-bold rounded-full px-2 py-0.5">
                    {cartCount}
                  </span>
                )}
              </Link>
            </div>

            <div className="border-t border-border-default mx-4" />

            {/* Account section */}
            <div className="flex flex-col p-4 gap-1">
              {user && (
                <div className="flex items-center gap-3 px-4 py-2">
                  <div className="w-10 h-10 rounded-full overflow-hidden flex-shrink-0">
                    {user.avatarUrl ? (
                      <img src={user.avatarUrl} alt={user.firstName} className="w-full h-full object-cover" />
                    ) : (
                      <div className="w-full h-full bg-accent-500 text-white flex items-center justify-center font-semibold">
                        {`${user.firstName.charAt(0)}${user.lastName?.charAt(0) || ''}`.toUpperCase()}
                      </div>
                    )}
                  </div>
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-foreground truncate">
                      {user.firstName} {user.lastName}
                    </p>
                    <p className="text-xs text-foreground-muted truncate"><Ltr>{user.email}</Ltr></p>
                  </div>
                </div>
              )}
              <Link
                href={bp('/business/account')}
                className="ui-btn px-4 py-3 rounded-lg text-foreground-secondary hover:bg-surface-secondary font-medium transition-colors text-sm"
              >
                {t('profile')}
              </Link>
              <Link
                href={bp('/business/account/orders')}
                className="ui-btn px-4 py-3 rounded-lg text-foreground-secondary hover:bg-surface-secondary font-medium transition-colors text-sm"
              >
                {t('orders')}
              </Link>
              <Link
                href={bp('/business/quotes')}
                className="ui-btn px-4 py-3 rounded-lg text-foreground-secondary hover:bg-surface-secondary font-medium transition-colors text-sm"
              >
                {t('quotes')}
              </Link>
              <button
                type="button"
                onClick={() => {
                  logout()
                  setMobileMenuOpen(false)
                }}
                className="ui-btn px-4 py-3 rounded-lg text-start text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-900/20 font-medium transition-colors text-sm"
              >
                {t('signOut')}
              </button>
            </div>

            <div className="mt-auto p-4 border-t border-border-default">
              <div className="flex items-center justify-between px-4">
                <span className="text-sm text-foreground-muted">{tc('theme.label')}</span>
                <ThemeToggle variant="header" />
              </div>
            </div>
          </div>
        </>
      )}
    </>
  )
}
