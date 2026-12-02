'use client'

import { useState, useEffect } from 'react'
import AdminSidebarNav from './AdminSidebarNav'
import AdminMobileNav from './AdminMobileNav'
import AdminAgentTrigger from './AdminAgentTrigger'
import AgentDock from './agent/AgentDock'
import NotificationBell from './NotificationBell'
import WalletBadge from './WalletBadge'
import ScanActionPopup from './ScanActionPopup'
import ThemeToggle from '@/components/ThemeToggle'
import AdminSessionController from './AdminSessionController'
import AdminSearch from './search/AdminSearch'
import type { AdminSearchEntry } from '@/lib/admin/search/types'
import { AdminScopesProvider } from '@/contexts/AdminScopesContext'
import { AdminHostProvider } from '@/contexts/AdminHostContext'
import { ProductPreviewProvider } from '@/components/admin/product-preview/ProductPreview'
import { AdminAgentProvider } from '@/contexts/AdminAgentContext'
import StepUpGuard from '@/components/admin/security/StepUpGuard'

const COOKIE_NAME = 'sidebar_collapsed'

interface NavLink {
  href: string
  label: string
  group?: string
  exactMatch?: boolean
  matchPaths?: string[]
  bottom?: boolean
  locked?: boolean
  badge?: 'whatsapp'
}

interface Props {
  children: React.ReactNode
  brandName: string
  desktopNavLinks: NavLink[]
  allNavLinks: NavLink[]
  displayName: string
  usernameInitial: string
  role: string
  scopes: string[]
  host: string
  canUseAgent: boolean
  adminId: string
  agentDockButton: boolean
  logoutForm: React.ReactNode
  initialCollapsed: boolean
  wallet?: { balance: number; minBalance: number; unlimited?: boolean } | null
  /** Global search index, already filtered to what this admin can open. */
  searchEntries?: AdminSearchEntry[]
}

export default function AdminShell({
  children,
  brandName,
  desktopNavLinks,
  allNavLinks,
  displayName,
  usernameInitial,
  role,
  scopes,
  host,
  canUseAgent,
  adminId,
  agentDockButton,
  logoutForm,
  initialCollapsed,
  wallet,
  searchEntries,
}: Props) {
  const [collapsed, setCollapsed] = useState(initialCollapsed)

  useEffect(() => {
    const m = document.cookie.match(/(?:^|; )sidebar_collapsed=([^;]*)/)
    if (m) setCollapsed(m[1] === 'true')
  }, [])

  function toggle() {
    setCollapsed(c => {
      const next = !c
      document.cookie = `${COOKIE_NAME}=${next}; path=/; max-age=31536000; SameSite=Lax`
      return next
    })
  }

  return (
    <AdminHostProvider host={host}>
      <AdminScopesProvider role={role} scopes={scopes}>
      <AdminAgentProvider adminId={adminId} enabled={canUseAgent} showButton={agentDockButton}>
      <ProductPreviewProvider>
      <div className="admin-shell fixed inset-0 flex flex-col bg-surface-secondary">
        {/* Top bar — full width, spans above sidebar + content */}
        <div className="console-bar flex items-center px-4 h-12 bg-secondary-500 dark:bg-secondary-700 shrink-0 gap-3">
          {/* Mobile hamburger */}
          <div className="lg:hidden flex min-w-0 items-center gap-2">
            <AdminMobileNav navLinks={allNavLinks} username={displayName} role={role} />
            <span className="font-bold text-white text-sm truncate max-w-[9rem]">{brandName}</span>
          </div>

          {/* Brand title + collapse toggle — desktop; pinned to the far left */}
          <div className="hidden lg:flex items-center gap-2">
            <button
              type="button"
              onClick={toggle}
              title={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
              className="flex items-center justify-center w-7 h-7 rounded-lg text-white/70 hover:bg-white/10 hover:text-white transition-colors"
            >
              <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                {/* Sidebar-panel icon: outer frame + left panel divider, with a
                  chevron pointing the way the sidebar will move. */}
                <rect x="3" y="4" width="18" height="16" rx="2" strokeLinecap="round" strokeLinejoin="round" />
                <path strokeLinecap="round" strokeLinejoin="round" d="M9 4v16" />
                {collapsed ? (
                  <path strokeLinecap="round" strokeLinejoin="round" d="M14 9l3 3-3 3" />
                ) : (
                  <path strokeLinecap="round" strokeLinejoin="round" d="M17 9l-3 3 3 3" />
                )}
              </svg>
            </button>
            <span className="font-bold text-white text-sm select-none truncate max-w-[14rem]">{brandName}</span>
          </div>

          {searchEntries && <AdminSearch entries={searchEntries} adminId={adminId} onToggleSidebar={toggle} />}

          {/* Right side: avatar + name + role + theme + logout */}
          <div className="ml-auto flex shrink-0 items-center gap-2 sm:gap-3">
            <div className="flex items-center gap-2">
              <div className="w-7 h-7 rounded-full bg-white/20 flex items-center justify-center text-white text-xs font-bold shrink-0">
                {usernameInitial}
              </div>
              <div className="hidden sm:block leading-tight">
                <p className="text-xs font-semibold text-white leading-none">{displayName}</p>
                <p className="text-[10px] text-white/60 capitalize">{role}</p>
              </div>
            </div>
            <NotificationBell />
            {wallet && <WalletBadge initialBalance={wallet.balance} initialMinBalance={wallet.minBalance} initialUnlimited={wallet.unlimited} />}
            <ThemeToggle variant="admin" />
            <AdminAgentTrigger />
            {logoutForm}
          </div>
        </div>

        {/* Below top bar: sidebar + scrollable content */}
        <div className="flex flex-row flex-1 min-h-0">
          {/* Left sidebar — desktop only */}
          <AdminSidebarNav navLinks={desktopNavLinks} collapsed={collapsed} />

          <main className="flex-1 min-w-0 bg-surface-secondary overflow-y-auto overflow-x-clip relative z-0">
            {children}
          </main>
        </div>

        <StepUpGuard endpoint="/api/admin/account/security/step-up" />
        <AgentDock />
        <AdminSessionController />
        <ScanActionPopup role={role} scopes={scopes} host={host} />
        <div id="dropdown-portal" style={{ position: 'fixed', top: 0, left: 0, zIndex: 9999, pointerEvents: 'none' }} />
      </div>
      </ProductPreviewProvider>
      </AdminAgentProvider>
      </AdminScopesProvider>
    </AdminHostProvider>
  )
}
