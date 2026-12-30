import { cookies, headers } from 'next/headers'
import { getTranslations } from 'next-intl/server'
import { appIcons } from '@/lib/shared/app-icons'
import { logoutAction } from './logout-action'
import { hasScope } from '@/lib/auth/scopes'
import { getAdminSession } from '@/lib/auth/admin-auth'
import AdminShell from '@/components/admin/AdminShell'
import InstallAppMenuItem from '@/components/admin/pwa/InstallAppMenuItem'
import AdminShortcutHandler from '@/components/admin/AdminShortcutHandler'
import DesktopRequiredBanner from '@/components/admin/DesktopRequiredBanner'
import PaymentDowntimeBanner from '@/components/admin/PaymentDowntimeBanner'
import TranslatePrompt from '@/components/admin/translations/TranslatePrompt'
import { TrustedMediaProvider } from '@/contexts/TrustedMediaContext'
import { ListColumnsProvider } from '@/components/admin/kit/own-columns'
import { getSiteControls, getStoreIdentity } from '@/lib/catalog/site-controls'
import { getHost } from '@/lib/tenancy/get-host'
import { LogOut } from 'lucide-react'
import { SETTINGS_HUB_TABS, visibleSettingsHubTabs } from '@/lib/admin/settings-hub'
import { ADMIN_NAV, navLinkLocked, navLinkVisible, withSalesChannels } from '@/lib/admin/nav'
import { buildAdminSearchIndex } from '@/lib/admin/search/registry'
import { localizeNavLinks, localizeSearchEntries } from '@/lib/admin/nav-i18n'
import { getStoreRegion } from '@/lib/region/store-region-server'
import { menuChannels } from '@/lib/marketplace/channel-offers'
import { channelsOfferedIn } from '@/lib/marketplace/channels'

export async function generateMetadata() {
  const { name } = await getStoreIdentity()
  const t = await getTranslations('admin.core')
  return {
    title: t('layout.metaTitle', { name }),
    description: t('layout.metaDescription', { name }),
    robots: 'noindex, nofollow',
    icons: appIcons('admin'),
  }
}

export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  const headersList = await headers()
  const pathname = headersList.get('x-pathname') || ''
  const cookieStore = await cookies()

  const session = await getAdminSession()

  // Show bare children (no shell) on the login page, the hand-over page of outside links, or when the session is absent/expired
  if (pathname === '/admin/login' || pathname === '/admin/open' || !session) {
    return <>{children}</>
  }
  const role = session?.role || ''
  const scopes: string[] = session?.scopes || []

  const settingsTabs = visibleSettingsHubTabs(role, scopes)
  // India-only pages (Pickup requests) leave the sidebar and search for a store elsewhere.
  const region = await getStoreRegion().catch(() => undefined)

  // Plan-locked pages stay in their place, flagged.
  const lockedScopes = session?.lockedScopes
  const india = region?.isIndia !== false
  const nav = withSalesChannels(ADMIN_NAV, await menuChannels(india).catch(() => []), channelsOfferedIn(india).length > 0)
  const filteredNavLinks = nav.flatMap(link => {
    if (navLinkVisible(link, role, scopes, region)) {
      return [
        link.href === '/admin/settings'
          ? {
              ...link,
              href: settingsTabs[0].href,
              matchPaths: SETTINGS_HUB_TABS.map(t => t.href).filter(h => h !== '/admin/settings'),
            }
          : link,
      ]
    }
    return navLinkLocked(link, role, scopes, lockedScopes, region) ? [{ ...link, locked: true }] : []
  })

  const t = await getTranslations('admin.core')
  const ownName =
    session?.displayName ||
    (session?.first_name && session?.last_name ? `${session.first_name} ${session.last_name}` : null)
  const displayName = ownName || t('layout.adminName')
  const usernameInitial = (ownName && ownName !== 'Admin' ? ownName : session?.email || 'A')[0].toUpperCase()

  // A review session may not run server actions (middleware), so it signs out through the API.
  const logoutForm = (
    <>
      <InstallAppMenuItem compact />
    <form key="admin-logout" {...(session.review ? { method: 'post', action: '/api/admin/logout' } : { action: logoutAction })}>
      <button
        type="submit"
        className="h-control whitespace-nowrap inline-flex items-center gap-2 text-white/70 hover:bg-white/10 hover:text-white px-3 rounded-lg text-sm font-medium transition-colors focus:outline-none focus:ring-2 focus:ring-accent-500"
        title={t('layout.logOut')}
        aria-label={t('layout.logout')}
      >
        <LogOut className="w-5 h-5" />
        <span className="hidden sm:inline">{t('layout.logout')}</span>
      </button>
    </form>
    </>
  )

  const logoutMenuItem = (
    <>
    <InstallAppMenuItem />
    <form action={logoutAction}>
      <button type="submit" className="flex min-h-[44px] max-md:min-h-control w-full items-center gap-3 rounded-lg px-4 text-sm font-medium text-gray-300 hover:bg-white/10 hover:text-white">
        <LogOut className="w-5 h-5" />
        {t('layout.logOut')}
      </button>
    </form>
    </>
  )

  const sidebarCollapsed = cookieStore.get('sidebar_collapsed')?.value === 'true'
  const [controls, host] = await Promise.all([getSiteControls(), getHost()])

  // The shipping wallet pays for Delhivery on the platform account, for EVERY plan — so gate the
  // badge + Wallet nav on platform-Delhivery + delhivery:read (which every plan has), NOT on
  // financial:* (Pro+ only). AI, messaging and the rest are charged to the wallet too, so every tenant sees it,
  // Jeffi Stores (an unlimited wallet) included. A store host that can't be resolved shows none.
  const { billingTenantId } = await import('@/lib/tenancy/tenant-context')
  const walletTenantId = await billingTenantId().catch(() => null)
  const showWallet = !!walletTenantId && hasScope(role, scopes, 'delhivery:read')
  let wallet: { balance: number; minBalance: number; unlimited: boolean } | null = null
  if (showWallet && walletTenantId) {
    const { getWalletBalance } = await import('@/lib/payments/wallet')
    const w = await getWalletBalance(walletTenantId).catch(() => null)
    if (w) wallet = { balance: w.balance, minBalance: w.minBalance, unlimited: w.unlimited }
  }

  if (showWallet) {
    // Lives in the Finance group visually, but gated on delhivery:read (every plan) — not
    // financial:* (Pro+) — because the shipping wallet applies to all platform-Delhivery tenants.
    const walletLink = { href: '/admin/wallet', label: 'Wallet', scope: 'delhivery:read', group: 'Finance' }
    // Just after Payment confirmations (or Financial); at the group's head when neither is present.
    const after = Math.max(filteredNavLinks.findIndex(l => l.href === '/admin/financial/upi'), filteredNavLinks.findIndex(l => l.href === '/admin/financial'))
    const head = filteredNavLinks.findIndex(l => l.group === 'Finance')
    filteredNavLinks.splice(after >= 0 ? after + 1 : head >= 0 ? head : filteredNavLinks.length, 0, walletLink)
  }

  const navLinks = localizeNavLinks(filteredNavLinks, t)
  const searchEntries = localizeSearchEntries(buildAdminSearchIndex({ role, scopes, lockedScopes, region, showWallet, shortcuts: controls.shortcuts }), t)
  // What the chat may load by itself; see TrustedMediaContext.
  const mediaHosts = await import('@/lib/shared/s3').then(s3 => s3.publicMediaHosts()).catch(() => [])
  // The admin's own columns on lists (admin_list_columns).
  const listColumns = await import('@/lib/admin/list-columns')
    .then(m => m.listColumnsInitial(session.adminId, scope => hasScope(role, scopes, scope)))
    .catch(() => undefined)

  return (
    <TrustedMediaProvider hosts={mediaHosts}>
      <AdminShortcutHandler shortcuts={controls.shortcuts} host={host} role={role} scopes={scopes} />
      <AdminShell
        brandName={controls.identity.name}
        desktopNavLinks={navLinks}
        allNavLinks={navLinks}
        displayName={displayName}
        usernameInitial={usernameInitial}
        role={role}
        scopes={scopes}
        host={host}
        canUseAgent={hasScope(role, scopes, 'agent:write')}
        adminId={session.adminId}
        agentDockButton={controls.flags.agentDockEnabled}
        logoutForm={logoutForm}
        logoutMenuItem={logoutMenuItem}
        initialCollapsed={sidebarCollapsed}
        wallet={wallet}
        searchEntries={searchEntries}
      >
        <DesktopRequiredBanner />
        {(hasScope(role, scopes, 'orders:read') || hasScope(role, scopes, 'financial:read')) && <PaymentDowntimeBanner />}
        <ListColumnsProvider initial={listColumns}>{children}</ListColumnsProvider>
        <TranslatePrompt />
      </AdminShell>
    </TrustedMediaProvider>
  )
}
