'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { usePathname, useRouter, useSearchParams } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { Download, RefreshCw, UploadCloud } from 'lucide-react'
import { useCanWrite } from '@/contexts/AdminScopesContext'
import { useToast } from '@/contexts/ToastContext'
import { Tabs, TabActionsHost } from '@/components/admin/kit/core'
import { ListBusy, useListNav } from '@/components/admin/kit/list-busy'
import { oauthNetworkName } from '@/lib/integrations/oauth-networks'
import { ACTIVE, EMPTY_GSHEET, type GsheetStatus } from './shared'
import OverviewTab from './OverviewTab'
import ImportTab from './ImportTab'
import SheetTab, { runSheetSync } from './SheetTab'
import HistoryTab from './HistoryTab'
import { useLiveRefresh } from '@/lib/client/live-refresh'

type Tab = 'overview' | 'import' | 'google_sheet' | 'history'
const TAB_KEYS: Tab[] = ['overview', 'import', 'google_sheet', 'history']

export default function DataSourceClient({ initialGsheet }: { initialGsheet?: GsheetStatus }) {
  const t = useTranslations('admin.core')
  const canWrite = useCanWrite('products')
  const { showToast } = useToast()
  const router = useRouter()
  const { replace: tabReplace, pending: tabPending } = useListNav()
  const pathname = usePathname()
  const searchParams = useSearchParams()
  const requestedTab = searchParams.get('tab') as Tab | null
  const tab: Tab = requestedTab && TAB_KEYS.includes(requestedTab) ? requestedTab : 'overview'

  // One number drives every tab's SWR key, so a refresh or a mutation reloads them in step.
  const [refreshKey, setRefreshKey] = useState(0)
  const bump = useCallback(() => setRefreshKey(k => k + 1), [])

  const [gsheet, setGsheet] = useState<GsheetStatus>(initialGsheet ?? EMPTY_GSHEET)

  const loadGsheet = useCallback(async () => {
    try {
      const res = await fetch('/api/admin/data-source/google/status', { credentials: 'include' })
      if (res.ok) setGsheet(await res.json())
    } catch {
      // The tab will refetch on its next interaction.
    }
  }, [])
  useEffect(() => {
    loadGsheet()
  }, [loadGsheet, refreshKey])
  useLiveRefresh(() => void loadGsheet())

  // While a sheet sync is queued or running, keep its status fresh so the tab, the Sync button and
  // the removed-from-sheet list update when it finishes.
  const sheetActive = !!gsheet.lastSync && ACTIVE.has(gsheet.lastSync.status)
  useEffect(() => {
    if (!sheetActive) return
    const timer = setInterval(loadGsheet, 5000)
    return () => clearInterval(timer)
  }, [sheetActive, loadGsheet])

  // The Google connect flow returns here with ?connected=&error=&tab=; show the outcome once, then drop it.
  const shownReturn = useRef<string | null>(null)
  useEffect(() => {
    const connected = searchParams.get('connected')
    if (connected === null) return
    const key = searchParams.toString()
    if (shownReturn.current === key) return
    shownReturn.current = key
    const err = searchParams.get('error')
    if (connected === '0') showToast(returnMessage(err, oauthNetworkName(searchParams.get('provider'), 'Google Sheets'), t), 'error')
    else showToast(t('dataSource.connect.done'), 'success')
    const next = new URLSearchParams(key)
    next.delete('connected')
    next.delete('provider')
    next.delete('error')
    router.replace(`${pathname}${next.toString() ? `?${next}` : ''}`, { scroll: false })
    bump()
  }, [searchParams, pathname, router, showToast, bump, t])

  const selectTab = useCallback(
    (next: Tab) => {
      const q = new URLSearchParams(searchParams.toString())
      if (next === 'overview') q.delete('tab')
      else q.set('tab', next)
      tabReplace(`${pathname}${q.toString() ? `?${q}` : ''}`, { scroll: false })
    },
    [pathname, tabReplace, searchParams]
  )

  const [syncing, setSyncing] = useState(false)
  const syncNow = useCallback(async () => {
    if (syncing) return
    setSyncing(true)
    try {
      const r = await runSheetSync(undefined, t('dataSource.sync.dropped'))
      if (r.ok) {
        const skipped = r.data.invalid ? ` ${t('dataSource.sync.skipped', { count: r.data.invalid })}` : ''
        showToast(`${t(r.data.status === 'checked' ? 'dataSource.sync.checked' : 'dataSource.sync.queued', { total: r.data.totalRows })}${skipped}`, 'success')
        bump()
      } else {
        showToast(r.data.error || t('dataSource.sync.failed', { status: r.status }), 'error')
      }
    } finally {
      setSyncing(false)
    }
  }, [bump, showToast, syncing, t])

  // The import tab has to be there first; leaving the page meanwhile opens nothing.
  const picker = useRef<ReturnType<typeof setTimeout>>(undefined)
  useEffect(() => () => clearTimeout(picker.current), [])
  const chooseFile = useCallback(() => {
    selectTab('import')
    clearTimeout(picker.current)
    picker.current = setTimeout(() => document.querySelector<HTMLInputElement>('#ds-upload')?.click(), 50)
  }, [selectTab])

  const tabs: { id: Tab; label: string }[] = [
    { id: 'overview', label: t('dataSource.tabs.overview') },
    { id: 'import', label: t('dataSource.tabs.import') },
    { id: 'google_sheet', label: t('dataSource.tabs.sheet') },
    { id: 'history', label: t('dataSource.tabs.history') },
  ]

  const canSync = canWrite && gsheet.state === 'connected'

  const actions = (
    <>
      <a
        href="/api/admin/data-source/template"
        data-tour="dataSource.template"
        aria-label={t('dataSource.toolbar.downloadTemplate')}
        title={t('dataSource.toolbar.downloadTemplate')}
        className="inline-flex items-center gap-1.5 rounded-lg border border-border-default h-control px-2 max-sm:w-control max-sm:justify-center sm:px-3 text-sm text-foreground hover:bg-surface-secondary whitespace-nowrap"
      >
        <Download className="w-4 h-4" />
        <span className="hidden sm:inline">{t('dataSource.toolbar.template')}</span>
      </a>
      {canWrite && tab !== 'import' && (
        <button
          type="button"
          onClick={chooseFile}
          data-tour="dataSource.upload"
          aria-label={t('dataSource.toolbar.uploadSpreadsheet')}
          title={t('dataSource.toolbar.uploadSpreadsheet')}
          className="inline-flex items-center gap-1.5 rounded-lg bg-accent-500 h-control px-2 max-sm:w-control max-sm:justify-center sm:px-3 text-sm font-medium text-white hover:bg-accent-600 whitespace-nowrap"
        >
          <UploadCloud className="w-4 h-4" />
          <span className="hidden sm:inline">{t('dataSource.toolbar.upload')}</span>
        </button>
      )}
      {canSync && (
        <button
          type="button"
          onClick={syncNow}
          disabled={syncing || sheetActive}
          aria-label={t('dataSource.toolbar.syncSheet')}
          title={t('dataSource.toolbar.syncSheet')}
          className="inline-flex items-center gap-1.5 rounded-lg border border-border-default h-control px-2 max-sm:w-control max-sm:justify-center sm:px-3 text-sm text-foreground hover:bg-surface-secondary disabled:opacity-50 whitespace-nowrap"
        >
          <RefreshCw className={`w-4 h-4 ${syncing || sheetActive ? 'animate-spin' : ''}`} />
          <span className="hidden sm:inline">{syncing || sheetActive ? t('dataSource.toolbar.syncing') : t('dataSource.toolbar.sync')}</span>
        </button>
      )}
      <button
        type="button"
        onClick={bump}
        aria-label={t('dataSource.toolbar.refresh')}
        title={t('dataSource.toolbar.refresh')}
        className="control-sm control-icon text-foreground-muted hover:text-foreground hover:bg-surface-elevated"
      >
        <RefreshCw className="w-4 h-4" />
      </button>
    </>
  )

  return (
    <TabActionsHost>
      <div className="space-y-4">
        <div data-tour="dataSource.tabs">
          <Tabs tabs={tabs} value={tab} onChange={selectTab} actions={actions} />
        </div>
        <ListBusy nav={false} busy={tabPending}>
        {tab === 'overview' && <OverviewTab refreshKey={refreshKey} onGoto={selectTab} />}
        {tab === 'import' && <ImportTab refreshKey={refreshKey} onQueued={bump} />}
        {tab === 'google_sheet' && <SheetTab gsheet={gsheet} reload={async () => (await loadGsheet(), bump())} />}
        {tab === 'history' && <HistoryTab refreshKey={refreshKey} />}
        </ListBusy>
      </div>
    </TabActionsHost>
  )
}

/** `t` is admin.core. */
function returnMessage(error: string | null, network: string, t: ReturnType<typeof useTranslations>): string {
  const code = (error ?? '').toLowerCase()
  const reason =
    code === 'access_denied'
      ? t('dataSource.returnErrors.cancelled')
      : code === 'bad_state' || code === 'missing_params'
        ? t('dataSource.returnErrors.invalidReturn')
        : code === 'sheets_scope_denied'
          ? t('dataSource.returnErrors.sheetsScope')
          : code === 'not_configured'
            ? t('dataSource.returnErrors.notConfigured')
            : t('dataSource.returnErrors.incomplete')
  return t('dataSource.connect.failed', { network, reason })
}
