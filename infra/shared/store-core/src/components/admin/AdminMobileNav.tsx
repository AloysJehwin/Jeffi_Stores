'use client'

import { useState, useEffect, useRef } from 'react'
import { usePathname } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { ChevronDown, Lock, Menu, X } from 'lucide-react'
import { ap } from '@/lib/shared/admin-path'
import { useAdminHost } from '@/contexts/AdminHostContext'
import NavBadge from './NavBadge'
import { NavIcon, isNavActive } from './AdminSidebarNav'

interface NavLink {
  href: string
  label: string
  group?: string
  exactMatch?: boolean
  matchPaths?: string[]
  bottom?: boolean
  locked?: boolean
  badge?: 'whatsapp'
  /** English label the icon is looked up by, when `label` is translated. */
  iconKey?: string
  /** Shown group name; `group` stays the English identity. */
  groupLabel?: string
}

const ROW = 'flex min-h-11 max-md:min-h-control items-center gap-3 rounded-lg px-3 py-2 font-medium transition-colors'
const rowTone = (active: boolean, sub?: boolean) =>
  active ? 'bg-primary-500/20 text-primary-400' : `${sub ? 'text-gray-400' : 'text-gray-300'} hover:bg-white/10 hover:text-white`

/** The sidebar's icon and label; a locked page is muted and ends in a lock. */
function LinkBody({ link }: { link: NavLink }) {
  const mute = link.locked ? ' opacity-60' : ''
  return (
    <>
      <span className={`shrink-0${mute}`}>
        <NavIcon label={link.iconKey ?? link.label} />
      </span>
      <span className={`min-w-0 flex-1 break-words${mute}`}>{link.label}</span>
      {link.badge && <NavBadge kind={link.badge} />}
      {link.locked && <Lock className="h-3.5 w-3.5 shrink-0 opacity-70" aria-hidden />}
    </>
  )
}

interface AdminMobileNavProps {
  navLinks: NavLink[]
  username: string
  /** The member's role name, as shown beside their name. */
  roleLabel: string
  /** Account rows under the links, shown below md where the top bar has no room for them. */
  footer?: React.ReactNode
}

export default function AdminMobileNav({ navLinks, username, roleLabel, footer }: AdminMobileNavProps) {
  const host = useAdminHost()
  const t = useTranslations('admin.kit')
  const [isOpen, setIsOpen] = useState(false)
  const drawer = useRef<HTMLDivElement>(null)
  const opener = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    if (typeof window === 'undefined') return
    const mq = window.matchMedia('(min-width: 1024px)')
    const close = (e: MediaQueryListEvent | MediaQueryList) => { if (e.matches) setIsOpen(false) }
    close(mq)
    mq.addEventListener('change', close)
    return () => mq.removeEventListener('change', close)
  }, [])
  const pathname = usePathname()

  useEffect(() => {
    setIsOpen(false)
  }, [pathname])

  // Closed, the off-screen drawer is inert (no Tab stops); open, it takes focus and Esc closes it.
  const wasOpen = useRef(false)
  useEffect(() => {
    const el = drawer.current
    el?.toggleAttribute('inert', !isOpen)
    if (isOpen) {
      document.body.style.overflow = 'hidden'
      el?.focus()
    } else {
      document.body.style.overflow = ''
      if (wasOpen.current) opener.current?.focus()
    }
    wasOpen.current = isOpen
    return () => {
      document.body.style.overflow = ''
    }
  }, [isOpen])

  const pinned = navLinks.filter(l => l.bottom)
  const ungrouped = navLinks.filter(l => !l.group && !l.bottom)
  const groups = navLinks.reduce<Record<string, NavLink[]>>((acc, l) => {
    if (l.group) {
      acc[l.group] = acc[l.group] || []
      acc[l.group].push(l)
    }
    return acc
  }, {})

  return (
    <>
      <button
        ref={opener}
        type="button"
        className="lg:hidden p-2.5 text-gray-300 hover:text-white transition-colors"
        onClick={() => setIsOpen(true)}
        aria-label={t('nav.open')}
        aria-expanded={isOpen}
      >
        <Menu className="h-6 w-6" aria-hidden />
      </button>

      <div
        className={`lg:hidden fixed inset-0 z-50 bg-black/50 transition-opacity duration-300 ${isOpen ? 'opacity-100' : 'opacity-0 pointer-events-none'}`}
        onClick={() => setIsOpen(false)}
      />

      <div
        ref={drawer}
        data-admin-drawer
        role="dialog"
        aria-modal={isOpen || undefined}
        aria-label={t('nav.adminPanel')}
        tabIndex={-1}
        onKeyDown={e => {
          if (e.key === 'Escape') setIsOpen(false)
        }}
        className={`lg:hidden fixed top-0 start-0 bottom-0 z-50 w-[80vw] max-w-[300px] bg-secondary-600 dark:bg-secondary-800 shadow-xl outline-none transition-transform duration-300 ease-in-out ${isOpen ? 'translate-x-0' : '-translate-x-full rtl:translate-x-full'}`}
      >
        <div className="flex flex-col h-full">
          <div className="flex items-center justify-between gap-3 p-4 pt-[max(1rem,env(safe-area-inset-top))] border-b border-white/10">
            <h2 className="min-w-0 truncate text-lg font-bold text-white">{t('nav.adminPanel')}</h2>
            <button type="button" onClick={() => setIsOpen(false)} aria-label={t('nav.close')} className="-me-2 shrink-0 p-2.5 text-gray-300 hover:text-white">
              <X className="h-6 w-6" aria-hidden />
            </button>
          </div>

          <div className="px-4 py-3 text-sm text-gray-300 border-b border-white/10 [overflow-wrap:anywhere]">
            {username} <span className="text-gray-400">({roleLabel})</span>
          </div>

          <nav className="flex flex-col p-3 gap-1 flex-1 overflow-y-auto overscroll-contain">
            {ungrouped.map(link => (
              <a
                key={link.href}
                href={ap(link.href, host)}
                title={link.locked ? t('nav.notInPlan', { label: link.label }) : undefined}
                aria-current={isNavActive(link, pathname, host, navLinks) ? 'page' : undefined}
                className={`${ROW} ${rowTone(isNavActive(link, pathname, host, navLinks))}`}
              >
                <LinkBody link={link} />
              </a>
            ))}
            {Object.entries(groups).map(([groupName, links]) => (
              <MobileNavGroup key={groupName} groupName={groupName} links={links} pathname={pathname} />
            ))}
            {pinned.map(link => (
              <a
                key={link.href}
                href={ap(link.href, host)}
                title={link.locked ? t('nav.notInPlan', { label: link.label }) : undefined}
                aria-current={isNavActive(link, pathname, host, navLinks) ? 'page' : undefined}
                className={`${ROW} mt-2 rounded-none border-t border-white/10 pt-3 ${isNavActive(link, pathname, host, navLinks) ? 'text-primary-400' : 'text-gray-300 hover:text-white'}`}
              >
                <LinkBody link={link} />
              </a>
            ))}
          </nav>

          {footer && (
            <div className="shrink-0 border-t border-white/10 px-3 pt-2 pb-[max(0.5rem,env(safe-area-inset-bottom))] md:hidden">
              {footer}
            </div>
          )}
        </div>
      </div>
    </>
  )
}

function MobileNavGroup({
  groupName,
  links,
  pathname,
}: {
  groupName: string
  links: NavLink[]
  pathname: string | null
}) {
  const host = useAdminHost()
  const t = useTranslations('admin.kit')
  const isAnyActive = links.some(l => isNavActive(l, pathname, host, links))
  const [isOpen, setIsOpen] = useState(isAnyActive)

  return (
    <div>
      <button
        type="button"
        onClick={() => setIsOpen(o => !o)}
        aria-expanded={isOpen}
        className={`${ROW} w-full justify-between text-gray-300 hover:bg-white/10 hover:text-white`}
      >
        <span className="min-w-0 break-words text-start">{links[0].groupLabel ?? groupName}</span>
        <ChevronDown className={`h-4 w-4 shrink-0 transition-transform duration-200 ${isOpen ? 'rotate-180' : ''}`} aria-hidden />
      </button>
      {isOpen && (
        <div className="ms-3 mt-0.5 flex flex-col gap-0.5">
          {links.map(link => (
            <a
              key={link.href}
              href={ap(link.href, host)}
              title={link.locked ? t('nav.notInPlan', { label: link.label }) : undefined}
              aria-current={isNavActive(link, pathname, host, links) ? 'page' : undefined}
              className={`${ROW} ${rowTone(isNavActive(link, pathname, host, links), true)}`}
            >
              <LinkBody link={link} />
            </a>
          ))}
        </div>
      )}
    </div>
  )
}
