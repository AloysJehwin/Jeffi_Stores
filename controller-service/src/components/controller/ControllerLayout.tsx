import { cookies } from 'next/headers'
import { LogOut } from 'lucide-react'
import { getTranslations } from 'next-intl/server'
import IntlProvider from '@/components/i18n/IntlProvider'
import { getAdminSession } from '@/lib/auth/admin-auth'
import { controllerPageRefusal } from '@/lib/auth/controller-access'
import { ROLE_LABELS } from '@/lib/controller-auth/roles'
import { getHost } from '@/lib/tenancy/get-host'
import StepUpGuard from '@/components/admin/security/StepUpGuard'
import ControllerShell from './ControllerShell'
import GithubNotice from './GithubNotice'
import CardHost from './CardHost'
import { githubNotice } from '@controller/lib/team-access/github-notice'
import { CONTROLLER_NAV, managedAdsReady, menuLinks } from '@controller/lib/controller-nav'
import { buildControllerSearchIndex } from '@controller/lib/search/registry'
import { controllerLogoutAction } from './logout-action'
import { localizeSearchEntries } from '@controller/lib/nav-text'

export const metadata = { title: 'Jeffi Controller', robots: 'noindex, nofollow' }

export default async function ControllerLayout({ children }: { children: React.ReactNode }) {
  // On the controller host this is the controller member (controller_users), never a store admin.
  const member = (await getAdminSession())?.controller
  // Middleware already refused anyone else; without a member the page renders bare.
  if (!member) return <IntlProvider namespaces={['controller.console']}>{children}</IntlProvider>

  // Links outside the member's effective scopes are hidden here (middleware refuses the pages themselves).
  const navLinks = menuLinks(CONTROLLER_NAV.filter(l => (!l.requiresManagedAds || managedAdsReady()) && !controllerPageRefusal(member, l.href)))
  const displayName = member.name || member.email
  const initial = (displayName || 'C')[0].toUpperCase()
  const [jar, host, notice, t] = await Promise.all([cookies(), getHost(), githubNotice(member.userId).catch(() => null), getTranslations('controller.console')])

  const logoutForm = (
    <form key="controller-logout" action={controllerLogoutAction}>
      <button
        type="submit"
        className="h-control whitespace-nowrap inline-flex items-center gap-2 text-white/70 hover:bg-white/10 hover:text-white px-3 rounded-lg text-sm font-medium transition-colors focus:outline-none focus:ring-2 focus:ring-accent-500"
        title={t('shell.logOut')}
        aria-label={t('shell.logout')}
      >
        <LogOut className="w-5 h-5" />
        <span className="hidden sm:inline">{t('shell.logout')}</span>
      </button>
    </form>
  )

  // i18n-keys: controller.console.roles.*
  return (
    <IntlProvider namespaces={['controller.console']}>
    <ControllerShell
      navLinks={navLinks}
      searchEntries={localizeSearchEntries(t, buildControllerSearchIndex(member))}
      userId={member.userId}
      displayName={displayName}
      usernameInitial={initial}
      role="administrator"
      roleLabel={t.has(`roles.${member.role}`) ? t(`roles.${member.role}`) : ROLE_LABELS[member.role]}
      scopes={[]}
      host={host}
      logoutForm={logoutForm}
      initialCollapsed={jar.get('controller_sidebar_collapsed')?.value === 'true'}
    >
      {notice ? (
        // The page gets the height the note leaves, so a full-height page (team chat, support) still ends at the screen's edge.
        <div className="flex h-full flex-col">
          <div className="shrink-0"><GithubNotice notice={notice} /></div>
          <div className="min-h-0 flex-1"><CardHost app="console">{children}</CardHost></div>
        </div>
      ) : (
        <CardHost app="console">{children}</CardHost>
      )}
      <StepUpGuard endpoint="/api/controller/auth/step-up" setupHint={t('shell.stepUpHint')} />
    </ControllerShell>
    </IntlProvider>
  )
}
