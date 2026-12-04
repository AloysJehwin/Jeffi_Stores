'use client'

import { useCallback, useEffect, useState } from 'react'
import { useRouter, useSearchParams } from 'next/navigation'
import { ap } from '@/lib/shared/admin-path'
import { ChannelAlerts, JobRuns } from '@/components/admin/channels/ChannelPanels'
import { Tabs, api } from '@/components/admin/channels/ui'
import { useActionToast } from '@/components/admin/kit'
import { oauthFailureText } from '@/lib/integrations/oauth-networks'
import Calendar from './Calendar'
import Composer from './Composer'
import Approvals from './Approvals'
import Inbox from './Inbox'
import Insights from './Insights'
import Accounts from './Accounts'
import Library from './Library'
import Catalog from './Catalog'
import Creators from './Creators'
import { NETWORK_LABEL, type NetworkInfo, type Post } from './shared'

type Tab = 'calendar' | 'compose' | 'approvals' | 'inbox' | 'insights' | 'catalog' | 'creators' | 'accounts' | 'library' | 'alerts'
const TAB_IDS: Tab[] = ['calendar', 'compose', 'approvals', 'inbox', 'insights', 'catalog', 'creators', 'accounts', 'library', 'alerts']
const ERRORS: Record<string, string> = {
  not_configured: 'Sign-in for this network is not set up on this platform.',
  invalid_app_id: 'The platform Meta app is not set up correctly, so Facebook rejects it. Add your own Meta app, or contact support.',
  bad_state: 'The sign-in link expired. Try again.',
}

export default function SocialPostsClient({ canWrite, canApprove }: { canWrite: boolean; canApprove: boolean }) {
  const router = useRouter()
  const sp = useSearchParams()
  const tabParam = sp.get('tab') as Tab | null
  const [tab, setTabState] = useState<Tab>(tabParam && TAB_IDS.includes(tabParam) ? tabParam : 'calendar')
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
      setBanner({ ok: false, text: oauthFailureText((network && NETWORK_LABEL[network]) || 'the account', sp.get('error'), ERRORS) })
    } else {
      const pick = sp.get('pick') === '1'
      const name = network ? (NETWORK_LABEL[network] ?? network) : 'Account'
      setBanner({ ok: true, text: pick ? `${name} connected. Choose where to post.` : `${name} connected.` })
      if (pick && network) setAutoPick(network)
    }
    setTabState('accounts')
    const url = new URL(window.location.href)
    ;['connected', 'error', 'pick', 'network'].forEach(k => url.searchParams.delete(k))
    window.history.replaceState(null, '', url.toString())
  }, [sp, setBanner])

  function setTab(next: Tab) {
    setTabState(next)
    setBanner(null)
    setComposeAt('')
    const params = new URLSearchParams(window.location.search)
    params.set('tab', next)
    router.push(`${ap('/admin/social-posts')}?${params.toString()}`, { scroll: false })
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
  const tabs: { id: Tab; label: string; count?: number }[] = [
    { id: 'calendar', label: 'Calendar' },
    ...(canWrite ? [{ id: 'compose' as Tab, label: 'Compose' }] : []),
    ...(waiting || canApprove ? [{ id: 'approvals' as Tab, label: 'Approvals', count: waiting }] : []),
    { id: 'inbox', label: 'Inbox' },
    { id: 'insights', label: 'Insights' },
    { id: 'catalog', label: 'Catalog' },
    { id: 'creators', label: 'Creators' },
    { id: 'accounts', label: 'Accounts', count: pendingConnections },
    { id: 'library', label: 'Library' },
    { id: 'alerts', label: 'Alerts and history' },
  ]

  return (
    <div className="space-y-4">
      <Tabs tabs={tabs} value={tab} onChange={setTab} />
      {tab === 'calendar' && <Calendar reloadKey={reloadKey} onAdd={canWrite ? addOn : undefined} />}
      {tab === 'compose' && (
        <Composer
          initialAt={composeAt}
          networks={networks}
          canApprove={canApprove}
          goAccounts={() => setTab('accounts')}
          onCreated={reload}
        />
      )}
      {tab === 'approvals' && <Approvals posts={allPosts} canApprove={canApprove} onChange={reload} />}
      {tab === 'inbox' && <Inbox reloadKey={reloadKey} />}
      {tab === 'insights' && <Insights onSynced={reload} />}
      {tab === 'catalog' && <Catalog />}
      {tab === 'creators' && <Creators />}
      {tab === 'accounts' && <Accounts networks={networks} autoPick={autoPick} onChange={reload} />}
      {tab === 'library' && <Library />}
      {tab === 'alerts' && (
        <div className="space-y-4">
          <ChannelAlerts channel="social" params={{ days: 'days before expiry', hours: 'hours' }} />
          <JobRuns channel="social" />
        </div>
      )}
    </div>
  )
}
