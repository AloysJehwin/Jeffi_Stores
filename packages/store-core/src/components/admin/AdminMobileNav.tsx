'use client'

import { useState, useEffect } from 'react'
import { usePathname } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { Lock } from 'lucide-react'
import { ap } from '@/lib/shared/admin-path'
import { useAdminHost } from '@/contexts/AdminHostContext'
import NavBadge from './NavBadge'

interface NavLink {
  href: string
  label: string
  group?: string
  exactMatch?: boolean
  matchPaths?: string[]
  bottom?: boolean
  locked?: boolean
  badge?: 'whatsapp'
  /** Shown group name; `group` stays the English identity. */
  groupLabel?: string
}

function LockedMark({ link }: { link: NavLink }) {
  return (
    <>
      {link.badge && <NavBadge kind={link.badge} className="ml-2 align-middle" />}
      {link.locked ? <Lock className="ml-auto h-3.5 w-3.5 shrink-0 opacity-70" aria-hidden /> : null}
    </>
  )
}

function isMobileNavActive(link: NavLink, currentPath: string | null, host: string): boolean {
  if (!currentPath) return false
  const href = ap(link.href, host)
  if (currentPath === href) return true
  if (link.matchPaths?.some(m => currentPath === ap(m, host) || currentPath.startsWith(ap(m, host) + '/'))) return true
  if (link.exactMatch || link.href === '/admin/dashboard' || link.href === '/admin/home') return false
  return currentPath.startsWith(href + '/')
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

  useEffect(() => {
    if (isOpen) {
      document.body.style.overflow = 'hidden'
    } else {
      document.body.style.overflow = ''
    }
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
        type="button"
        className="lg:hidden p-2.5 text-gray-300 hover:text-white transition-colors"
        onClick={() => setIsOpen(true)}
        aria-label={t('nav.open')}
      >
        <svg className="w-6 h-6" fill="none" viewBox="0 0 24 24" strokeWidth={2} stroke="currentColor">
          <path strokeLinecap="round" strokeLinejoin="round" d="M4 6h16M4 12h16M4 18h16" />
        </svg>
      </button>

      <div
        className={`lg:hidden fixed inset-0 z-50 bg-black/50 transition-opacity duration-300 ${isOpen ? 'opacity-100' : 'opacity-0 pointer-events-none'}`}
        onClick={() => setIsOpen(false)}
      />

      <div
        data-admin-drawer
        className={`lg:hidden fixed top-0 left-0 bottom-0 z-50 w-[80vw] max-w-[300px] bg-secondary-600 dark:bg-secondary-800 shadow-xl transition-transform duration-300 ease-in-out ${isOpen ? 'translate-x-0' : '-translate-x-full'}`}
      >
        <div className="flex flex-col h-full">
          <div className="flex items-center justify-between p-4 pt-[max(1rem,env(safe-area-inset-top))] border-b border-white/10">
            <h2 className="text-lg font-bold text-white">{t('nav.adminPanel')}</h2>
            <button type="button" onClick={() => setIsOpen(false)} aria-label={t('nav.close')} className="p-2.5 text-gray-300 hover:text-white">
              <svg className="w-6 h-6" fill="none" viewBox="0 0 24 24" strokeWidth={2} stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
              </svg>
            </button>
          </div>

          <div className="px-4 py-3 text-sm text-gray-300 border-b border-white/10 [overflow-wrap:anywhere]">
            {username} <span className="text-gray-400">({roleLabel})</span>
          </div>

          <nav className="flex flex-col p-3 gap-1 flex-1 overflow-y-auto">
            {ungrouped.map(link => (
              <a
                key={link.href}
                href={ap(link.href, host)}
                title={link.locked ? t('nav.notInPlan', { label: link.label }) : undefined}
                className={`${link.locked ? 'flex items-center opacity-60 ' : ''}px-4 py-3 rounded-lg font-medium transition-colors ${
                  isMobileNavActive(link, pathname, host)
                    ? 'bg-primary-500/20 text-primary-400'
                    : 'text-gray-300 hover:bg-white/10 hover:text-white'
                }`}
              >
                {link.label}
                <LockedMark link={link} />
              </a>
            ))}
            {Object.entries(groups).map(([groupName, links]) => (
              <MobileNavGroup key={groupName} groupName={groupName} links={links} pathname={pathname} />
            ))}
            {pinned.map(link => (
              <a
                key={link.href}
                href={ap(link.href, host)}
                className={`${link.locked ? 'flex items-center opacity-60 ' : ''}mt-2 border-t border-white/10 px-4 pt-4 pb-3 font-medium transition-colors ${
                  isMobileNavActive(link, pathname, host) ? 'text-primary-400' : 'text-gray-300 hover:text-white'
                }`}
              >
                {link.label}
                <LockedMark link={link} />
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
  const isAnyActive = links.some(l => isMobileNavActive(l, pathname, host))
  const [isOpen, setIsOpen] = useState(isAnyActive)

  return (
    <div>
      <button
        type="button"
        onClick={() => setIsOpen(o => !o)}
        className="w-full flex items-center justify-between px-4 py-3 rounded-lg font-medium text-gray-300 hover:bg-white/10 hover:text-white transition-colors"
      >
        <span className="min-w-0 text-left">{links[0].groupLabel ?? groupName}</span>
        <svg
          className={`w-4 h-4 shrink-0 transition-transform duration-200 ${isOpen ? 'rotate-180' : ''}`}
          fill="none"
          viewBox="0 0 24 24"
          stroke="currentColor"
          strokeWidth={2.5}
        >
          <path strokeLinecap="round" strokeLinejoin="round" d="M19 9l-7 7-7-7" />
        </svg>
      </button>
      {isOpen && (
        <div className="ml-4 flex flex-col gap-0.5 mt-0.5">
          {links.map(link => (
            <a
              key={link.href}
              href={ap(link.href, host)}
              title={link.locked ? t('nav.notInPlan', { label: link.label }) : undefined}
              className={`${link.locked ? 'flex items-center opacity-60 ' : ''}px-4 py-2.5 rounded-lg font-medium transition-colors ${
                isMobileNavActive(link, pathname, host)
                  ? 'bg-primary-500/20 text-primary-400'
                  : 'text-gray-400 hover:bg-white/10 hover:text-white'
              }`}
            >
              {link.label}
              <LockedMark link={link} />
            </a>
          ))}
        </div>
      )}
    </div>
  )
}
