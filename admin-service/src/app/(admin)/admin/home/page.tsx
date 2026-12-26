import { getTranslations } from 'next-intl/server'
import HomeClient from '@/components/admin/home/HomeClient'
import { hasScope } from '@/lib/auth/scopes'
import { jumpTargets } from '@/lib/admin/home/actions'
import { homeAuth } from '@/lib/admin/home/auth'
import { dayPeriod } from '@/lib/admin/home/brief'
import { loadHomeSnapshot, type Say } from '@/lib/admin/home/snapshot'
import { getStoreRegion } from '@/lib/region/store-region-server'
import { refreshHome } from './actions'

export const dynamic = 'force-dynamic'
export const revalidate = 0

// The agentic Home: a chat-first start page with the day built in. Every admin may open it;
// each figure is read with its own scope.
export default async function AdminHome() {
  const [auth, t, region] = await Promise.all([homeAuth(), getTranslations('admin.core'), getStoreRegion()])
  const role = auth?.role ?? ''
  const scopes = auth?.scopes ?? []
  const say = ((key, values) => t(key as never, values as never)) as Say
  const snapshot = await loadHomeSnapshot({ role, scopes }, say)

  // i18n-keys: admin.core.dashboard.actions.*
  const tiles = jumpTargets(scope => hasScope(role, scopes, scope), 6, region.isIndia).map(x => ({ id: x.id, path: x.path, label: t(`dashboard.actions.${x.id}`) }))

  return (
    <HomeClient
      name={(auth?.displayName || t('dashboard.adminName')).trim().split(/\s+/)[0]}
      period={dayPeriod(new Date(), region.timeZone)}
      snapshot={snapshot}
      jump={tiles}
      refresh={refreshHome}
    />
  )
}
