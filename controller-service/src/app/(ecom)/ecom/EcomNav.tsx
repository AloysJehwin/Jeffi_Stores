'use client'

import { useEffect, useState } from 'react'
import Link from './EcomLink'
import { useTranslations } from 'next-intl'
import { useRouter, usePathname } from 'next/navigation'
import { Menu, X } from 'lucide-react'
import { AnimatePresence, motion, useReducedMotion } from 'motion/react'
import { splitLocalePrefix } from '@jeffi/i18n'
import EcomLanguage from './EcomLanguage'

// Custom top nav for the ecom control-plane surface (ecom.jeffistores.in).
// Distinct from the storefront + admin nav. Shows Sign in/Get started when
// logged out; Dashboard + Sign out when an owner is signed in.
// Self-hides on full-page auth routes (client-reactive so it updates instantly
// on in-app navigation, not just on hard reload).
const HIDE_ON = ['/signin', '/signup']

const menuRow = 'flex min-h-12 w-full items-center rounded-2xl px-4 text-start text-base font-semibold text-foreground ecom-hover'

export default function EcomNav({ owner }: { owner: { email: string; name: string | null } | null }) {
  const t = useTranslations('controller.ecom')
  const router = useRouter()
  const pathname = usePathname()
  const [menuOpen, setMenuOpen] = useState(false)
  const [scrolled, setScrolled] = useState(false)
  const [hover, setHover] = useState<string | null>(null)
  const reduce = useReducedMotion()

  useEffect(() => {
    const on = () => setScrolled(window.scrollY > 8)
    on()
    window.addEventListener('scroll', on, { passive: true })
    return () => window.removeEventListener('scroll', on)
  }, [])

  useEffect(() => { setMenuOpen(false) }, [pathname])
  useEffect(() => {
    if (!menuOpen) return
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setMenuOpen(false) }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [menuOpen])

  // The page's own path: no /ecom, no language prefix.
  const bare = splitLocalePrefix(pathname.replace(/^\/ecom(?=\/|$)/, '') || '/').pathname
  if (HIDE_ON.includes(bare) || bare.startsWith('/dashboard')) return null
  // On phones the wizard's step bar is the one that stays at the top, so this header scrolls away there.
  const wizard = bare.startsWith('/onboard')

  const close = () => setMenuOpen(false)

  async function signOut() {
    setMenuOpen(false)
    await fetch('/api/ecom/auth/signout', { method: 'POST' }).catch(() => {})
    router.push('/')
    router.refresh()
  }

  const links = [
    { href: '/#apis', label: t('site.nav.apis'), active: false },
    { href: '/apps', label: t('site.footer.apps'), active: bare.startsWith('/apps') },
    { href: '/tools', label: t('site.nav.tools'), active: bare.startsWith('/tools'), lgOnly: true },
    { href: '/pricing', label: t('site.nav.pricing'), active: bare.startsWith('/pricing') },
  ]
  const underlineOn = hover ?? links.find(l => l.active)?.href ?? null

  return (
    <header
      className={`fixed top-0 inset-x-0 z-40 backdrop-blur-md transition-[background-color,box-shadow] duration-300 ${wizard ? 'max-md:absolute' : ''} ${scrolled ? 'shadow-[0_1px_0_0_var(--org-sand-deep)]' : ''}`}
      style={{ backgroundColor: scrolled ? 'rgb(236 220 191 / 0.82)' : 'rgb(246 238 224 / 0.6)' }}
    >
      <div className="w-full px-4 sm:px-6 lg:px-10 h-14 flex items-center justify-between gap-2 sm:gap-0">
        <Link href="/" className="flex min-w-0 items-center gap-2 font-bold text-foreground max-md:min-h-control">
          <span className="ecom-accent-bg inline-flex shrink-0 items-center justify-center w-8 h-8 rounded-full text-white text-sm font-display font-black">
            J
          </span>
          <span className="font-display font-black text-xl tracking-tight max-sm:truncate max-sm:text-lg">Jeffi Commerce</span>
        </Link>

        <nav className="flex shrink-0 items-center gap-2 sm:gap-4 text-sm">
          <div className="hidden sm:flex items-center" onMouseLeave={() => setHover(null)}>
            {links.map(l => (
              <Link
                key={l.href}
                href={l.href}
                onMouseEnter={() => setHover(l.href)}
                onFocus={() => setHover(l.href)}
                onBlur={() => setHover(null)}
                aria-current={l.active ? 'page' : undefined}
                className={`relative px-3 py-2 max-md:hit-44 ${l.lgOnly ? 'max-lg:hidden' : ''} ${l.active || hover === l.href ? 'text-foreground' : 'text-foreground-secondary'}`}
              >
                {l.label}
                {underlineOn === l.href && (
                  <motion.span
                    layoutId="ecom-nav-underline"
                    aria-hidden
                    className="absolute inset-x-3 -bottom-0.5 h-0.5 rounded-full bg-[var(--org-burgundy)]"
                    transition={reduce ? { duration: 0 } : { type: 'spring', stiffness: 500, damping: 40 }}
                  />
                )}
              </Link>
            ))}
          </div>
          <EcomLanguage className="hidden sm:block" />
          {owner ? (
            <>
              <Link href="/dashboard" className="text-foreground-secondary hover:text-foreground px-2 max-md:inline-flex max-md:h-11 max-md:items-center">
                {t('site.nav.dashboard')}
              </Link>
              <span className="hidden sm:inline text-foreground-muted text-xs">{owner.name || owner.email}</span>
              <button
                onClick={signOut}
                className="hidden sm:inline-block org-sand org-sand-hover px-4 py-1.5 rounded-full text-foreground transition-colors"
              >
                {t('site.nav.signOut')}
              </button>
            </>
          ) : (
            <>
              <Link href="/signin" className="hidden sm:inline text-foreground-secondary hover:text-foreground px-2">
                {t('site.nav.signIn')}
              </Link>
              <Link
                href="/signup"
                className="ecom-accent-bg ecom-sheen px-5 py-2 rounded-full text-white font-display font-bold transition-colors max-sm:inline-flex max-sm:h-11 max-sm:items-center max-sm:px-4 max-sm:py-0 max-md:inline-flex max-md:h-control max-md:items-center max-md:py-0"
              >
                {t('site.nav.getStarted')}
              </Link>
            </>
          )}
          <button
            type="button"
            onClick={() => setMenuOpen(o => !o)}
            aria-expanded={menuOpen}
            aria-controls="ecom-mobile-menu"
            aria-label={menuOpen ? t('site.nav.closeMenu') : t('site.nav.openMenu')}
            className="sm:hidden -me-2 inline-flex h-11 w-11 items-center justify-center rounded-full text-foreground ecom-hover"
          >
            {menuOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
          </button>
        </nav>
      </div>

      <AnimatePresence>
        {menuOpen && (
          <motion.nav
            id="ecom-mobile-menu"
            aria-label={t('site.nav.menu')}
            className="sm:hidden overflow-hidden border-t border-border-default bg-surface px-3 shadow-lg shadow-black/[0.06]"
            initial={reduce ? false : { height: 0, opacity: 0 }}
            animate={{ height: 'auto', opacity: 1 }}
            exit={reduce ? { opacity: 0 } : { height: 0, opacity: 0 }}
            transition={{ duration: reduce ? 0 : 0.3, ease: [0.2, 0.7, 0.2, 1] }}
          >
            <div className="pt-2 pb-4">
              {[
                ...links.map(l => (
                  <Link key={l.href} href={l.href} onClick={close} className={menuRow}>{l.label}</Link>
                )),
                ...(owner
                  ? [
                      <div key="who" className="mx-4 mt-2 border-t border-border-default pt-3 pb-1 text-xs text-foreground-muted truncate">{owner.name || owner.email}</div>,
                      <button key="out" type="button" onClick={signOut} className={menuRow}>{t('site.nav.signOut')}</button>,
                    ]
                  : [<Link key="in" href="/signin" onClick={close} className={menuRow}>{t('site.nav.signIn')}</Link>]),
                <EcomLanguage key="lang" inline className="px-3 pt-1" />,
              ].map((el, i) => (
                <motion.div
                  key={el.key}
                  initial={reduce ? false : { opacity: 0, x: -14 }}
                  animate={{ opacity: 1, x: 0 }}
                  transition={{ duration: 0.35, delay: 0.05 + i * 0.06, ease: [0.2, 0.7, 0.2, 1] }}
                >
                  {el}
                </motion.div>
              ))}
            </div>
          </motion.nav>
        )}
      </AnimatePresence>
    </header>
  )
}
