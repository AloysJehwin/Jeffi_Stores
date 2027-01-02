'use client'

import { useState, useEffect } from 'react'
import Link from 'next/link'
import { useTranslations } from 'next-intl'
import AdminSidebarNav from '@/components/admin/AdminSidebarNav'
import AdminMobileNav from '@/components/admin/AdminMobileNav'
import { PageIconLinks } from '@/components/admin/kit/page-icon'
import ThemeToggle from '@/components/ThemeToggle'
import { AdminScopesProvider } from '@/contexts/AdminScopesContext'
import { ShareProvider } from '@/components/admin/share/ShareProvider'
import SlackButton from '@controller/components/slack/SlackButton'
import { AdminHostProvider } from '@/contexts/AdminHostContext'
import AnchorProvider from '@/components/admin/anchors/AnchorProvider'
import { AdminAgentProvider } from '@/contexts/AdminAgentContext'
import { SETTINGS_LINK, type ControllerNavLink } from '@controller/lib/controller-nav'
import ControllerSessionWatch from './ControllerSessionWatch'
import LiveRefresh from '@/components/admin/LiveRefresh'
import ControllerSearch from './search/ControllerSearch'
import { localizeLinks } from '@controller/lib/nav-text'
import type { AdminSearchEntry } from '@/lib/admin/search/types'

const COOKIE_NAME = 'controller_sidebar_collapsed'

// The controller assistant (Home's composer): its own API, no files, Drive or approvals, no page context.
const AGENT_FEATURES = { attachments: false, drive: false, approvals: false }
const noContext = () => null

export default function ControllerShell({
  children,
  navLinks,
  displayName,
  usernameInitial,
  role,
  roleLabel,
  scopes,
  host,
  logoutForm,
  initialCollapsed,
  searchEntries,
  userId,
}: {
  children: React.ReactNode
  navLinks: ControllerNavLink[]
  displayName: string
  usernameInitial: string
  /** Passed to the admin components' scope context; on the controller always the legacy 'administrator'. */
  role: string
  /** The member's controller role, as shown under their name. */
  roleLabel?: string
  scopes: string[]
  host: string
  logoutForm: React.ReactNode
  initialCollapsed: boolean
  /** The member's search index (pages, tabs, actions); the top-bar search is shown when it is given. */
  searchEntries?: AdminSearchEntry[]
  userId?: string
}) {
  const t = useTranslations('controller.console')
  const links = localizeLinks(t, [...navLinks, SETTINGS_LINK])
  const [collapsed, setCollapsed] = useState(initialCollapsed)
  useEffect(() => {
    const m = document.cookie.match(new RegExp(`(?:^|; )${COOKIE_NAME}=([^;]*)`))
    if (m) setCollapsed(m[1] === 'true')
  }, [])
  const toggle = () =>
    setCollapsed(c => {
      document.cookie = `${COOKIE_NAME}=${!c}; path=/; max-age=31536000; SameSite=Lax`
      return !c
    })

  return (
    <AdminHostProvider host={host}>
      <AnchorProvider endpoint="/api/controller/search/anchors">
      <AdminScopesProvider role={role} scopes={scopes}>
      <ShareProvider teamBase={null}>
        <AdminAgentProvider adminId={userId ?? 'me'} enabled showButton={false} apiBase="/api/controller/agent" features={AGENT_FEATURES} homePath="/" agentPath="/agent" contextOf={noContext}>
        <div className="admin-shell fixed inset-0 flex flex-col bg-surface-secondary">
          <div className="console-bar flex items-center px-4 h-12 bg-secondary-500 dark:bg-secondary-700 shrink-0 gap-3">
            <div className="lg:hidden flex min-w-0 items-center gap-2">
              <AdminMobileNav navLinks={links} username={displayName} roleLabel={roleLabel ?? role} />
              <span className="font-bold text-white text-sm truncate max-w-[9rem]">Jeffi Controller</span>
            </div>
            <div className="hidden lg:flex items-center gap-2">
              <button
                type="button"
                onClick={toggle}
                title={collapsed ? t('shell.expandSidebar') : t('shell.collapseSidebar')}
                aria-label={collapsed ? t('shell.expandSidebar') : t('shell.collapseSidebar')}
                className="flex items-center justify-center w-7 max-md:w-control h-7 max-md:h-control rounded-lg text-white/70 hover:bg-white/10 hover:text-white transition-colors"
              >
                <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                  <rect x="3" y="4" width="18" height="16" rx="2" strokeLinecap="round" strokeLinejoin="round" />
                  <path strokeLinecap="round" strokeLinejoin="round" d="M9 4v16" />
                  <path strokeLinecap="round" strokeLinejoin="round" d={collapsed ? 'M14 9l3 3-3 3' : 'M17 9l-3 3 3 3'} />
                </svg>
              </button>
              <span className="font-bold text-white text-sm select-none">Jeffi Controller</span>
            </div>
            {searchEntries && <ControllerSearch entries={searchEntries} userId={userId ?? 'me'} onToggleSidebar={toggle} />}
            {/* Phones, as in the admin: the 44 px buttons sit side by side and the initial waits for md */}
            <div className={`${searchEntries ? '' : 'ms-auto '}flex shrink-0 items-center gap-2 max-sm:gap-0 sm:gap-3`}>
              <div className="hidden md:flex items-center gap-2">
                <div className="w-7 h-7 rounded-full bg-white/20 flex items-center justify-center text-white text-xs font-bold shrink-0">{usernameInitial}</div>
                <Link href="/settings" title={t('nav.settings')} className="hidden sm:block max-w-[12rem] leading-tight hover:opacity-90">
                  <p className="truncate text-xs font-semibold text-white leading-none" title={displayName}>{displayName}</p>
                  <p className="truncate text-[10px] text-white/60 capitalize">{roleLabel ?? role}</p>
                </Link>
              </div>
              <SlackButton variant="bar" />
              <ThemeToggle variant="admin" />
              {logoutForm}
            </div>
          </div>
          <div className="flex flex-row flex-1 min-h-0">
            <AdminSidebarNav navLinks={links} collapsed={collapsed} />
            <main className="flex-1 min-w-0 bg-surface-secondary overflow-y-auto overflow-x-clip relative z-0">
              <PageIconLinks links={links}>{children}</PageIconLinks>
            </main>
          </div>
          <ControllerSessionWatch />
          <LiveRefresh app="controller" />
          <div id="dropdown-portal" style={{ position: 'fixed', top: 0, left: 0, zIndex: 9999, pointerEvents: 'none' }} />
        </div>
        </AdminAgentProvider>
      </ShareProvider>
      </AdminScopesProvider>
      </AnchorProvider>
    </AdminHostProvider>
  )
}
