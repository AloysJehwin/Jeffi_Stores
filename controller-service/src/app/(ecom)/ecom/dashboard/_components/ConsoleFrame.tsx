'use client'

import { useEffect, useState, type ReactNode } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { ChevronDown, Menu, X, LogOut } from 'lucide-react'
import { useTranslations } from 'next-intl'
import { AnimatePresence, motion, useReducedMotion } from 'motion/react'
import PreferredLanguageField from '@/components/i18n/PreferredLanguageField'
import { Zari } from '../../_ui/motion'
import Ltr from '@/components/ui/Ltr'

export function ConsoleBrand() {
  return (
    <div className="mb-5">
      <Link href="/" className="group flex min-w-0 items-center gap-2.5 px-2">
        <span className="org-burgundy-bg inline-flex shrink-0 items-center justify-center w-8 h-8 rounded-full font-display font-black text-sm ring-1 ring-[var(--org-gold)] ring-offset-2 ring-offset-[var(--color-surface)] transition-transform duration-300 group-hover:scale-105 motion-reduce:transform-none">
          J
        </span>
        <span className="min-w-0 truncate font-display font-black text-lg text-foreground leading-tight">Jeffi Commerce</span>
      </Link>
      <Zari className="mx-2 mt-4" />
    </div>
  )
}

/** `language`: for rails with no account page (onboarding); the dashboard has the field on its account page. */
export function ConsoleOwner({ owner, language = false }: { owner: { email: string; name: string | null }; language?: boolean }) {
  const t = useTranslations('controller.ecom')
  const router = useRouter()

  async function signOut() {
    await fetch('/api/ecom/auth/signout', { method: 'POST' }).catch(() => {})
    router.push('/')
    router.refresh()
  }

  return (
    <>
      {language && <PreferredLanguageField compact className="px-1" />}
      <div className="flex items-center justify-between gap-2 px-1 pt-1">
        <div className="min-w-0">
          <div className="text-sm font-medium text-foreground truncate" title={owner.name || owner.email}>{owner.name || owner.email}</div>
          {owner.name && <div className="text-xs text-foreground-muted truncate" title={owner.email}><Ltr>{owner.email}</Ltr></div>}
        </div>
        <button
          onClick={signOut}
          title={t('console.signOut')}
          aria-label={t('console.signOut')}
          className="shrink-0 p-2 max-lg:p-3.5 rounded-full text-foreground-muted transition-colors ecom-hover hover:text-foreground"
        >
          <LogOut className="w-4 h-4" />
        </button>
      </div>
    </>
  )
}

/** The console layout: a sticky rail on desktop, a top bar + drawer below lg. `rail` gets a close() for the drawer,
 *  and `drawer` when it is drawn inside it (so its items can arrive one after another). */
export default function ConsoleFrame({
  rail,
  title,
  opener,
  trailing = <span className="w-9" />,
  topBarExtra,
  calm = false,
  underBar = false,
  children,
}: {
  rail: (close: () => void, drawer?: boolean) => ReactNode
  title: ReactNode
  /** Under the site's own bar (`underBar`): what opens the rail, said in words, since that bar has the menu button. */
  opener?: string
  trailing?: ReactNode
  /** Rendered inside the mobile top bar, e.g. an absolutely positioned progress strip. */
  topBarExtra?: ReactNode
  /** The dashboard: rows and sections are there at first paint (see ecom.css). */
  calm?: boolean
  /** The site's own top bar stays above (onboarding): the rail starts below it, and leaves the brand to it. */
  underBar?: boolean
  children: ReactNode
}) {
  const t = useTranslations('controller.ecom')
  const reduce = useReducedMotion()
  const [open, setOpen] = useState(false)
  const close = () => setOpen(false)
  const slide = { duration: reduce ? 0 : 0.4, ease: [0.2, 0.7, 0.2, 1] as const }

  useEffect(() => {
    if (!open) return
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false) }
    window.addEventListener('keydown', esc)
    return () => window.removeEventListener('keydown', esc)
  }, [open])

  return (
    <div className={`ecom-console ${calm ? 'ecom-calm ' : ''}${underBar ? 'min-h-[calc(100dvh-3.5rem)]' : 'min-h-screen'} lg:grid lg:grid-cols-[264px_1fr]`}>
      <aside className={`hidden lg:block sticky ${underBar ? 'top-14 h-[calc(100dvh-3.5rem)]' : 'top-0 h-screen'} overflow-y-auto border-e border-border-default bg-surface p-5`}>{rail(close)}</aside>

      {/* Mobile top bar + drawer */}
      <div className="lg:hidden sticky top-0 z-30 flex items-center justify-between gap-2 h-14 px-4 border-b border-border-default bg-surface">
        {opener ? (
          <button onClick={() => setOpen(true)} aria-expanded={open} className="ecom-focus -ms-2 inline-flex min-h-11 max-md:min-h-control min-w-0 items-center gap-1.5 rounded-full px-2 text-sm font-semibold text-foreground ecom-hover">
            <span className="min-w-0 truncate">{opener}</span>
            <ChevronDown className="h-4 w-4 shrink-0 text-foreground-muted" aria-hidden />
          </button>
        ) : (
          <>
            <button onClick={() => setOpen(true)} className="shrink-0 p-3 -ms-3 rounded-full ecom-hover" aria-label={t('console.openMenu')} aria-expanded={open}>
              <Menu className="w-5 h-5" />
            </button>
            <span className="min-w-0 flex-1 truncate text-center font-display font-black text-foreground" title={typeof title === 'string' ? title : undefined}>{title}</span>
          </>
        )}
        <span className="flex shrink-0 justify-end">{trailing}</span>
        {topBarExtra}
      </div>
      <AnimatePresence>
        {open && (
          <motion.div key="drawer" className="lg:hidden fixed inset-0 z-40" role="dialog" aria-modal="true" aria-label={t('console.menuLabel')} exit={{ opacity: 1, transition: slide }}>
            <motion.div className="absolute inset-0" style={{ background: 'rgb(36 20 24 / 0.4)' }} onClick={close} initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={slide} />
            <motion.aside className="absolute inset-y-0 start-0 w-[280px] max-w-[85vw] bg-surface p-5 shadow-2xl overflow-y-auto" initial={{ x: '-100%' }} animate={{ x: 0 }} exit={{ x: '-100%' }} transition={slide}>
              <button
                onClick={close}
                className="absolute top-3 end-2 p-3 rounded-full ecom-hover"
                aria-label={t('console.closeMenu')}
              >
                <X className="w-5 h-5" />
              </button>
              {rail(close, true)}
            </motion.aside>
          </motion.div>
        )}
      </AnimatePresence>

      <main className="min-w-0 px-5 max-md:px-4 sm:px-8 lg:px-12 py-8 max-md:pb-20 lg:py-10">{children}</main>
    </div>
  )
}
