import { cookies } from 'next/headers'
import { LogOut } from 'lucide-react'
import { getAdminSession } from '@/lib/auth/admin-auth'
import { controllerRefusal } from '@/lib/auth/controller-access'
import { getHost } from '@/lib/tenancy/get-host'
import StepUpGuard from '@/components/admin/security/StepUpGuard'
import ControllerShell from './ControllerShell'
import { CONTROLLER_NAV, managedAdsReady } from './nav'
import { controllerLogoutAction } from './logout-action'

export const metadata = { title: 'Jeffi Controller', robots: 'noindex, nofollow' }

export default async function ControllerLayout({ children }: { children: React.ReactNode }) {
  const session = await getAdminSession()
  // Middleware already refused anyone else; this is the second check, with the same helper.
  if (!session || controllerRefusal({ email: session.email, role: session.role, tenantId: session.tenantId })) return <>{children}</>

  const navLinks = CONTROLLER_NAV.filter(l => !l.requiresManagedAds || managedAdsReady())
  const displayName = session.displayName || (session.first_name && session.last_name ? `${session.first_name} ${session.last_name}` : null) || 'Admin'
  const initial = (displayName !== 'Admin' ? displayName : session.email || 'A')[0].toUpperCase()
  const [jar, host] = await Promise.all([cookies(), getHost()])

  const logoutForm = (
    <form key="controller-logout" action={controllerLogoutAction}>
      <button
        type="submit"
        className="h-control inline-flex items-center gap-2 text-white/70 hover:bg-white/10 hover:text-white px-3 rounded-lg text-sm font-medium transition-colors focus:outline-none focus:ring-2 focus:ring-accent-500"
        title="Log out"
      >
        <LogOut className="w-5 h-5" />
        <span className="hidden sm:inline">Logout</span>
      </button>
    </form>
  )

  return (
    <ControllerShell
      navLinks={navLinks}
      displayName={displayName}
      usernameInitial={initial}
      role={session.role}
      scopes={session.scopes || []}
      host={host}
      logoutForm={logoutForm}
      initialCollapsed={jar.get('controller_sidebar_collapsed')?.value === 'true'}
    >
      {children}
      <StepUpGuard endpoint="/api/controller/auth/step-up" />
    </ControllerShell>
  )
}
