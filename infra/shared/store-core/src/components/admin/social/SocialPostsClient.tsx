'use client'

import { useCallback, useEffect, useState } from 'react'
import { useRouter, useSearchParams } from 'next/navigation'
import { useTranslations } from 'next-intl'
import type { SocialSurface } from '@/lib/social/surface'
import { ChannelAlerts, JobRuns } from '@/components/admin/channels/ChannelPanels'
import { Tabs, api } from '@/components/admin/channels/ui'
import { useActionToast } from '@/components/admin/kit'
import { TabActionsHost } from '@/components/admin/kit/core'
import Calendar from './Calendar'
import Composer from './Composer'
import Approvals from './Approvals'
import Inbox from './Inbox'
import Insights from './Insights'
import Accounts from './Accounts'
import Library from './Library'
import Catalog from './Catalog'
import Creators from './Creators'
import Recurring from './Recurring'
import { SocialSurfaceProvider, socialPagePath } from './surface-context'
import { PromotionsProvider } from './promotions-context'
import { NETWORK_LABEL, type NetworkInfo, type Post } from './shared'
import { useLiveRefresh } from '@/lib/client/live-refresh'

type Tab = 'calendar' | 'compose' | 'recurring' | 'approvals' | 'inbox' | 'insights' | 'catalog' | 'creators' | 'accounts' | 'library' | 'alerts'
const TAB_IDS: Tab[] = ['calendar', 'compose', 'recurring', 'approvals', 'inbox', 'insights', 'catalog', 'creators', 'accounts', 'library', 'alerts']
// A store's product catalogue, creators and channel alerts: nothing of ecom's.
const STORE_ONLY: Tab[] = ['catalog', 'creators', 'alerts']
const STORE: SocialSurface = { kind: 'store' }
const ERRORS = ['not_configured', 'invalid_app_id', 'bad_state']

// Same cases as oauthFailureText, in the reader's language.
function failureText(t: ReturnType<typeof useTranslations>, name: string, error: string | null): string {
  const e = error ?? ''
  // i18n-keys: admin.marketing.socialPosts.signIn.errors.*
  if (ERRORS.includes(e)) return t('socialPosts.signIn.failedReason', { name, reason: t(`socialPosts.signIn.errors.${e}`) })
  if (!e) return t('socialPosts.signIn.failed', { name })
  let text = e
  try {
    text = decodeURIComponent(e)
  } catch {}
  return t('socialPosts.signIn.failedDetail', { name, error: text })
}

export default function SocialPostsClient({ canWrite, canApprove, surface = STORE }: { canWrite: boolean; canApprove: boolean; surface?: SocialSurface }) {
  const t = useTranslations('admin.marketing')
  const router = useRouter()
  const sp = useSearchParams()
  const ids = surface.kind === 'store' ? TAB_IDS : TAB_IDS.filter(id => !STORE_ONLY.includes(id))
  const tabParam = sp.get('tab') as Tab | null
  const [tab, setTabState] = useState<Tab>(tabParam && ids.includes(tabParam) ? tabParam : 'calendar')
  const [networks, setNetworks] = useState<NetworkInfo[] | null>(null)
  const [allPosts, setAllPosts] = useState<Post[] | null>(null)
  const toast = useActionToast()
  const setBanner = useCallback((b: { ok: boolean; text: string } | null) => b && toast.result(b), [toast])
  const [autoPick, setAutoPick] = useState<string | null>(null)
  const [reloadKey, setReloadKey] = useState(0)
  const reload = useCallback(() => setReloadKey(k => k + 1), [])
  const [composeAt, setComposeAt] = useState('')

  useEffect(() => {
    api<{ networks: NetworkInfo[] }>('/api/admin/social/networks').then(r =>
      setNetworks(r.ok ? (r.data.networks ?? []) : [])
    )
  }, [reloadKey])
  useEffect(() => {
    api<{ posts: Post[] }>('/api/admin/social-posts').then(r => setAllPosts(r.ok ? (r.data.posts ?? []) : []))
  }, [reloadKey])
  useLiveRefresh(() => {
    api<{ posts: Post[] }>('/api/admin/social-posts').then(r => r.ok && setAllPosts(r.data.posts ?? []), () => {})
  })

  // A network sign-in lands here with ?tab=accounts&connected=1|0&network=..&pick=1&error=..; a Meta one
  // (connected=meta, or provider=meta when it failed) is reported by the Configure dialog, which opens for it.
  useEffect(() => {
    const c = sp.get('connected')
    if (!c) return
    const network = sp.get('network')
    const meta = c === 'meta' || sp.get('provider') === 'meta'
    if (meta) {
      // The dialog shows the result.
    } else if (c === '0') {
      setBanner({ ok: false, text: failureText(t, (network && NETWORK_LABEL[network]) || t('socialPosts.signIn.theAccount'), sp.get('error')) })
    } else {
      const pick = sp.get('pick') === '1'
      const name = network ? (NETWORK_LABEL[network] ?? network) : t('socialPosts.signIn.account')
      setBanner({ ok: true, text: pick ? t('socialPosts.signIn.connectedChoose', { name }) : t('socialPosts.signIn.connected', { name }) })
      if (pick && network) setAutoPick(network)
    }
    setTabState('accounts')
    const url = new URL(window.location.href)
    ;['connected', 'error', 'pick', 'network'].forEach(k => url.searchParams.delete(k))
    window.history.replaceState(null, '', url.toString())
  }, [sp, setBanner, t])

  function setTab(next: Tab) {
    setTabState(next)
    setBanner(null)
    setComposeAt('')
    const params = new URLSearchParams(window.location.search)
    params.set('tab', next)
    router.push(`${socialPagePath(surface)}?${params.toString()}`, { scroll: false })
  }

  // "Add on this day" in the phone calendar: Compose opens with that time filled in.
  function addOn(at: string) {
    setTab('compose')
    setComposeAt(at)
  }

  const waiting = new Set(
    (allPosts ?? [])
      .filter(p => p.approval_status === 'pending' && p.status !== 'cancelled')
      .map(p => p.group_id ?? p.id)
  ).size
  const pendingConnections = (networks ?? []).filter(n => n.status === 'pending').length
  const allTabs: { id: Tab; label: string; count?: number }[] = [
    { id: 'calendar', label: t('socialPosts.tabs.calendar') },
    ...(canWrite ? [{ id: 'compose' as Tab, label: t('socialPosts.tabs.compose') }] : []),
    { id: 'recurring', label: t('socialPosts.tabs.recurring') },
    ...(waiting || canApprove ? [{ id: 'approvals' as Tab, label: t('socialPosts.tabs.approvals'), count: waiting }] : []),
    { id: 'inbox', label: t('socialPosts.tabs.inbox') },
    { id: 'insights', label: t('socialPosts.tabs.insights') },
    { id: 'catalog', label: t('socialPosts.tabs.catalog') },
    { id: 'creators', label: t('socialPosts.tabs.creators') },
    { id: 'accounts', label: t('socialPosts.tabs.accounts'), count: pendingConnections },
    { id: 'library', label: t('socialPosts.tabs.library') },
    { id: 'alerts', label: t('socialPosts.tabs.alerts') },
  ]
  const tabs = allTabs.filter(x => ids.includes(x.id))

  return (
    <SocialSurfaceProvider surface={surface}>
    <PromotionsProvider>
    <TabActionsHost>
    <div className="space-y-4">
      <div data-tour="social.tabs"><Tabs tabs={tabs} value={tab} onChange={setTab} /></div>
      {tab === 'calendar' && <div data-tour="social.calendar"><Calendar reloadKey={reloadKey} onAdd={canWrite ? addOn : undefined} /></div>}
      {tab === 'compose' && (
        <Composer
          initialAt={composeAt}
          networks={networks}
          canApprove={canApprove}
          goAccounts={() => setTab('accounts')}
          onCreated={reload}
        />
      )}
      {tab === 'recurring' && <Recurring networks={networks} canApprove={canApprove} goAccounts={() => setTab('accounts')} />}
      {tab === 'approvals' && <Approvals posts={allPosts} canApprove={canApprove} onChange={reload} />}
      {tab === 'inbox' && <Inbox reloadKey={reloadKey} />}
      {tab === 'insights' && <Insights onSynced={reload} />}
      {tab === 'catalog' && <Catalog />}
      {tab === 'creators' && <Creators />}
      {tab === 'accounts' && <Accounts networks={networks} autoPick={autoPick} onChange={reload} />}
      {tab === 'library' && <Library />}
      {tab === 'alerts' && (
        <div className="space-y-4">
          <ChannelAlerts channel="social" params={{ days: t('socialPosts.alerts.daysBeforeExpiry'), hours: t('socialPosts.alerts.hours') }} />
          <JobRuns channel="social" />
        </div>
      )}
    </div>
    </TabActionsHost>
    </PromotionsProvider>
    </SocialSurfaceProvider>
  )
}
