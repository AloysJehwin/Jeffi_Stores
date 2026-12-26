'use client'

import { useEffect, useState } from 'react'
import { useTranslations } from 'next-intl'
import { Ban, Check, Coins, ListPlus, Loader2, Pause, Play, Plus, Target, Trash2, Wallet, X } from 'lucide-react'
import RowActions, { type RowAction } from '@/components/admin/RowActions'
import { usePrompt } from '@/contexts/ConfirmContext'
import { useCanUseAi } from '@/contexts/AdminScopesContext'
import { extensionProblems } from '@/lib/google-ads/campaign-spec'
import { humanize } from '@/lib/google-ads/format'
import { useAdsManage, type AdsManage } from './ManageContext'
import ExtensionsEditor, { SuggestionsLoading, toExtensions, useAssetSuggestions } from './wizard/ExtensionsEditor'
import { Modal, btnGhost, btnPrimary } from '@/components/admin/google-ads/fields'
import { Pager, usePagedRows } from '@/components/admin/kit/pager'
import { LoadingTable } from '@/components/admin/kit/skeleton'
import { DATE_TIME, changeLogColumns, statusText } from './skeletons'
import { useLiveRefresh } from '@/lib/client/live-refresh'
import { useStoreFormatters } from '@/hooks/useStoreFormatters'

// Row actions for the console tables. Rendered only for admins with google_ads_campaigns:write;
// destructive ones confirm first, and every change is validated with Google before it is made.

/** An actions column for a report table, present only for admins who can manage campaigns. */
export function actionsCol<T>(on: boolean, render: (r: T) => React.ReactNode) {
  return on ? [{ key: 'actions', label: '', render }] : []
}

const toggle = (status: string | null | undefined) => (status === 'ENABLED' ? 'PAUSED' : 'ENABLED')
type T = ReturnType<typeof useTranslations>
// i18n-keys: admin.marketing.googleAds.manageActions.pause.*
// i18n-keys: admin.marketing.googleAds.manageActions.enable.*
// i18n-keys: admin.marketing.googleAds.manageActions.remove.*
// i18n-keys: admin.marketing.googleAds.manageActions.removeMessage.*
type Kind = 'campaign' | 'adGroup' | 'ad' | 'keyword' | 'negativeKeyword'
const toggleLabel = (t: T, status: string | null | undefined, kind: Kind) =>
  t(`googleAds.manageActions.${status === 'ENABLED' ? 'pause' : 'enable'}.${kind}`)

function parseAmount(v: string | null): number | null {
  if (v == null) return null
  const n = Number(v.replace(/[₹,%\s]/g, ''))
  return Number.isFinite(n) && n > 0 ? n : NaN
}

function statusAction(t: T, m: AdsManage, key: string, status: string | null | undefined, kind: Kind, body: Record<string, unknown>): RowAction {
  return {
    key: 'status',
    icon: status === 'ENABLED' ? Pause : Play,
    label: toggleLabel(t, status, kind),
    busy: m.busyKey === `${key}:status`,
    hidden: status !== 'ENABLED' && status !== 'PAUSED',
    onSelect: async () => {
      await m.run({ ...body, status: toggle(status) } as any, `${key}:status`)
    },
  }
}

function removeAction(t: T, confirmLabel: string, m: AdsManage, key: string, kind: Kind, name: string, body: Record<string, unknown>): RowAction {
  const label = t(`googleAds.manageActions.remove.${kind}`)
  return {
    key: 'remove',
    icon: Trash2,
    label,
    danger: true,
    busy: m.busyKey === `${key}:remove`,
    confirm: {
      title: label,
      message: t(`googleAds.manageActions.removeMessage.${kind}`, { name }),
      confirmLabel,
      variant: 'danger',
    },
    onSelect: async () => {
      await m.run(body as any, `${key}:remove`)
    },
  }
}

export interface CampaignRowLike {
  campaignId: string
  name: string
  status: string | null
  budget: number | null
  biddingStrategy: string | null
  channelType: string | null
}

const TARGET_STRATEGIES = new Set(['MAXIMIZE_CONVERSIONS', 'MAXIMIZE_CONVERSION_VALUE', 'TARGET_CPA', 'TARGET_ROAS'])

export function CampaignRowActions({ row }: { row: CampaignRowLike }) {
  const t = useTranslations('admin.marketing')
  const tc = useTranslations('common')
  const m = useAdsManage()
  const prompt = usePrompt()
  const [assets, setAssets] = useState(false)
  if (!m) return null
  const key = `c:${row.campaignId}`

  async function budget() {
    const v = await prompt({
      title: t('googleAds.manageActions.dailyBudget'),
      message: t('googleAds.manageActions.newBudgetFor', { name: row.name, currency: m!.currency }),
      defaultValue: row.budget == null ? '' : String(row.budget),
      confirmLabel: t('googleAds.manageActions.changeBudget'),
    })
    const amount = parseAmount(v)
    if (amount == null) return
    if (Number.isNaN(amount)) return m!.notify(false, t('googleAds.manageActions.budgetAboveZero'))
    await m!.run({ action: 'campaign.budget', campaignId: row.campaignId, dailyBudget: amount }, `${key}:budget`)
  }

  async function target() {
    const r = await fetch(`/api/admin/google-ads/manage/campaigns/${row.campaignId}`, { credentials: 'include' })
    const s = await r.json().catch(() => ({}))
    if (!r.ok) return m!.notify(false, s.error || t('googleAds.manageActions.readFailed'))
    if (s.portfolio) return m!.notify(false, t('googleAds.manageActions.sharedStrategy'))
    const roas = s.biddingStrategyType === 'MAXIMIZE_CONVERSION_VALUE' || s.biddingStrategyType === 'TARGET_ROAS'
    const v = await prompt({
      title: roas ? t('googleAds.manageActions.targetRoas') : t('googleAds.manageActions.targetCpa'),
      message: roas
        ? t('googleAds.manageActions.targetRoasMessage', { name: row.name })
        : t('googleAds.manageActions.targetCpaMessage', { name: row.name, currency: m!.currency }),
      defaultValue: roas ? (s.targetRoas ? String(Math.round(s.targetRoas * 100)) : '') : s.targetCpa ? String(s.targetCpa) : '',
      confirmLabel: t('googleAds.manageActions.saveTarget'),
    })
    if (v == null) return
    const amount = v.trim() === '' ? null : parseAmount(v)
    if (amount != null && Number.isNaN(amount)) return m!.notify(false, t('googleAds.manageActions.numberAboveZero'))
    await m!.run(
      { action: 'campaign.bidding', campaignId: row.campaignId, ...(roas ? { targetRoas: amount == null ? null : amount / 100 } : { targetCpa: amount }) },
      `${key}:target`
    )
  }

  return (
    <>
      <RowActions
        actions={[
          statusAction(t, m, key, row.status, 'campaign', { action: 'campaign.status', campaignId: row.campaignId }),
          { key: 'budget', icon: Wallet, label: t('googleAds.manageActions.changeBudget'), busy: m.busyKey === `${key}:budget`, hidden: row.budget == null, onSelect: budget },
          {
            key: 'target',
            icon: Target,
            label: t('googleAds.manageActions.changeTarget'),
            busy: m.busyKey === `${key}:target`,
            hidden: !TARGET_STRATEGIES.has(row.biddingStrategy ?? ''),
            onSelect: target,
          },
          { key: 'assets', icon: ListPlus, label: t('googleAds.manageActions.addAssets'), onSelect: () => setAssets(true) },
          removeAction(t, tc('actions.remove'), m, key, 'campaign', row.name, { action: 'campaign.remove', campaignId: row.campaignId }),
        ]}
      />
      {assets && <AssetsDialog campaignId={row.campaignId} name={row.name} onClose={() => setAssets(false)} />}
    </>
  )
}

export function AdGroupRowActions({ row }: { row: { adGroupId: string; name: string; status: string | null; cpcBid: number | null } }) {
  const t = useTranslations('admin.marketing')
  const tc = useTranslations('common')
  const m = useAdsManage()
  const prompt = usePrompt()
  if (!m) return null
  const key = `g:${row.adGroupId}`
  async function bid() {
    const v = await prompt({
      title: t('googleAds.columns.maxCpc'),
      message: t('googleAds.manageActions.maxCpcMessage', { name: row.name, currency: m!.currency }),
      defaultValue: row.cpcBid == null ? '' : String(row.cpcBid),
      confirmLabel: t('googleAds.manageActions.setMaxCpc'),
    })
    const amount = parseAmount(v)
    if (amount == null) return
    if (Number.isNaN(amount)) return m!.notify(false, t('googleAds.manageActions.bidAboveZero'))
    await m!.run({ action: 'adgroup.bid', adGroupId: row.adGroupId, cpcBid: amount }, `${key}:bid`)
  }
  return (
    <RowActions
      actions={[
        statusAction(t, m, key, row.status, 'adGroup', { action: 'adgroup.status', adGroupId: row.adGroupId }),
        { key: 'bid', icon: Coins, label: t('googleAds.manageActions.setMaxCpc'), busy: m.busyKey === `${key}:bid`, onSelect: bid },
        removeAction(t, tc('actions.remove'), m, key, 'adGroup', row.name, { action: 'adgroup.remove', adGroupId: row.adGroupId }),
      ]}
    />
  )
}

export function AdRowActions({ row }: { row: { adId: string; adGroupId?: string; name: string | null; type: string | null; status: string | null } }) {
  const t = useTranslations('admin.marketing')
  const tc = useTranslations('common')
  const m = useAdsManage()
  if (!m || !row.adGroupId) return null
  const key = `a:${row.adGroupId}:${row.adId}`
  const ref = { adGroupId: row.adGroupId, adId: row.adId }
  return (
    <RowActions
      actions={[
        statusAction(t, m, key, row.status, 'ad', { action: 'ad.status', ...ref }),
        removeAction(t, tc('actions.remove'), m, key, 'ad', row.name || humanize(row.type), { action: 'ad.remove', ...ref }),
      ]}
    />
  )
}

export function KeywordRowActions({ row }: { row: { criterionId: string; adGroupId?: string; text: string; status: string | null; negative: boolean } }) {
  const t = useTranslations('admin.marketing')
  const tc = useTranslations('common')
  const m = useAdsManage()
  if (!m || !row.adGroupId) return null
  const key = `k:${row.adGroupId}:${row.criterionId}`
  const ref = { adGroupId: row.adGroupId, criterionId: row.criterionId }
  return (
    <RowActions
      actions={[
        { ...statusAction(t, m, key, row.status, 'keyword', { action: 'keyword.status', ...ref }), hidden: row.negative || (row.status !== 'ENABLED' && row.status !== 'PAUSED') },
        removeAction(t, tc('actions.remove'), m, key, row.negative ? 'negativeKeyword' : 'keyword', row.text, { action: 'keyword.remove', ...ref }),
      ]}
    />
  )
}

export function SearchTermRowActions({
  row,
}: {
  row: { term: string; campaignId?: string | null; adGroupId?: string | null; campaignChannel?: string | null; status?: string | null }
}) {
  const t = useTranslations('admin.marketing')
  const m = useAdsManage()
  if (!m) return null
  const key = `t:${row.term}`
  const canKeyword = row.campaignChannel === 'SEARCH' && !!row.adGroupId && row.adGroupId !== '0' && row.status !== 'ADDED'
  return (
    <RowActions
      actions={[
        {
          key: 'keyword',
          icon: Plus,
          label: t('googleAds.manageActions.addExact'),
          hidden: !canKeyword,
          busy: m.busyKey === `${key}:kw`,
          confirm: { title: t('googleAds.manageActions.addKeyword'), message: t('googleAds.manageActions.addExactMessage', { term: row.term }), confirmLabel: t('googleAds.manageActions.addKeyword') },
          onSelect: async () => {
            await m.run({ action: 'keyword.add', adGroupId: row.adGroupId, text: row.term, matchType: 'EXACT' }, `${key}:kw`)
          },
        },
        {
          key: 'negative',
          icon: Ban,
          label: t('googleAds.manageActions.addAsNegative'),
          hidden: !row.campaignId || row.status === 'EXCLUDED',
          busy: m.busyKey === `${key}:neg`,
          confirm: {
            title: t('googleAds.manageActions.addNegativeKeyword'),
            message: t('googleAds.manageActions.negativeMessage', { term: row.term }),
            confirmLabel: t('googleAds.manageActions.addNegative'),
          },
          onSelect: async () => {
            await m.run({ action: 'negative.add', level: 'campaign', campaignId: row.campaignId, text: row.term, matchType: 'EXACT' }, `${key}:neg`)
          },
        },
      ]}
    />
  )
}

export function RecommendationRowActions({ row }: { row: { id: string; type: string | null } }) {
  const t = useTranslations('admin.marketing')
  const m = useAdsManage()
  if (!m) return null
  const key = `r:${row.id}`
  return (
    <RowActions
      actions={[
        {
          key: 'apply',
          icon: Check,
          label: t('googleAds.manageActions.applyRec'),
          busy: m.busyKey === `${key}:apply`,
          confirm: { title: t('googleAds.manageActions.applyRec'), message: t('googleAds.manageActions.applyMessage', { type: humanize(row.type) }), confirmLabel: t('googleAds.manageActions.apply') },
          onSelect: async () => {
            await m.run({ action: 'recommendation.apply', resourceName: row.id }, `${key}:apply`)
          },
        },
        {
          key: 'dismiss',
          icon: X,
          label: t('googleAds.manageActions.dismissRec'),
          busy: m.busyKey === `${key}:dismiss`,
          confirm: { title: t('googleAds.manageActions.dismissRec'), message: t('googleAds.manageActions.dismissMessage', { type: humanize(row.type) }), confirmLabel: t('googleAds.manageActions.dismiss') },
          onSelect: async () => {
            await m.run({ action: 'recommendation.dismiss', resourceName: row.id }, `${key}:dismiss`)
          },
        },
      ]}
    />
  )
}

export function AssetsDialog({ campaignId, name, onClose }: { campaignId: string; name: string; onClose: () => void }) {
  const t = useTranslations('admin.marketing')
  const tc = useTranslations('common')
  const m = useAdsManage()
  const canAi = useCanUseAi('google_ads_campaigns')
  const { draft, setDraft, error } = useAssetSuggestions()
  const [busy, setBusy] = useState(false)
  const ext = draft ? toExtensions(draft) : null
  const problems = ext ? extensionProblems(ext) : []
  const total = ext ? ext.sitelinks.length + ext.callouts.length + ext.promotions.length + ext.prices.length + ext.snippets.length : 0

  async function add() {
    if (!m || !ext) return
    setBusy(true)
    const ok = await m.run({ action: 'assets.add', campaignId, extensions: ext }, `c:${campaignId}:assets`)
    setBusy(false)
    if (ok) onClose()
  }

  return (
    <Modal
      title={t('googleAds.manageActions.addAssetsTo', { name })}
      onClose={onClose}
      wide
      footer={
        <>
          {problems.length > 0 && <span className="text-xs text-red-500 me-auto">{problems[0]}</span>}
          <button type="button" className={btnGhost} onClick={onClose}>
            {tc('actions.cancel')}
          </button>
          <button type="button" className={btnPrimary} disabled={busy || !total || problems.length > 0} onClick={add}>
            {busy && <Loader2 className="w-4 h-4 animate-spin" />} {total ? t('googleAds.manageActions.addCount', { count: total }) : t('googleAds.manageActions.addAssets')}
          </button>
        </>
      }
    >
      {draft ? <ExtensionsEditor draft={draft} onChange={setDraft} canAi={canAi} /> : <SuggestionsLoading error={error} />}
    </Modal>
  )
}

interface ChangeRow {
  id: string
  created_at: string
  admin_email: string | null
  action: string
  summary: string
  status: 'applied' | 'failed' | 'rejected'
  error: string | null
}

const STATUS_TONE: Record<ChangeRow['status'], string> = {
  applied: 'bg-green-500/10 text-green-700 dark:text-green-400',
  rejected: 'bg-amber-500/10 text-amber-700 dark:text-amber-400',
  failed: 'bg-red-500/10 text-red-600 dark:text-red-400',
}

/** Changes made from this console, newest first. */
export function ChangeLogPanel() {
  const t = useTranslations('admin.marketing')
  const sf = useStoreFormatters()
  const [rows, setRows] = useState<ChangeRow[] | null>(null)
  const [liveTick, setLiveTick] = useState(0)
  useLiveRefresh(() => setLiveTick(n => n + 1))
  useEffect(() => {
    const quiet = liveTick > 0
    fetch('/api/admin/google-ads/manage/change-log', { credentials: 'include' })
      .then(r => (r.ok ? r.json() : quiet ? null : { changes: [] }))
      .then(d => d && setRows(d.changes ?? []))
      .catch(() => !quiet && setRows([]))
  }, [liveTick])
  const { shown, pager } = usePagedRows(rows ?? [])
  return (
    <div className="min-w-0 bg-surface-elevated border border-border-default rounded-xl p-4 sm:p-5">
      <h2 className="text-sm font-semibold text-foreground uppercase tracking-wide mb-4">{t('googleAds.sections.changesHere')}</h2>
      {rows === null ? (
        <LoadingTable bare columns={changeLogColumns(t)} rows={4} />
      ) : rows.length === 0 ? (
        <p className="text-sm text-foreground-muted text-center py-6">{t('googleAds.manageActions.noChanges')}</p>
      ) : (
        <>
        <div className="md:overflow-x-auto">
          <table className="table-stack w-full text-sm">
            <thead>
              <tr className="border-b border-border-default text-xs text-foreground-muted text-start">
                <th className="py-2 px-2 font-medium">{t('googleAds.columns.when')}</th>
                <th className="py-2 px-2 font-medium">{t('googleAds.columns.what')}</th>
                <th className="py-2 px-2 font-medium">{t('googleAds.columns.result')}</th>
                <th className="py-2 px-2 font-medium">{t('googleAds.columns.by')}</th>
              </tr>
            </thead>
            <tbody>
              {shown.map(r => (
                <tr key={r.id} className="border-b border-border-default/60 last:border-0 align-top">
                  <td data-label={t('googleAds.columns.when')} className="py-2 px-2 whitespace-nowrap">{sf.date(r.created_at, DATE_TIME)}</td>
                  <td className="py-2 px-2">
                    {r.summary}
                    {r.error && <p className="[overflow-wrap:anywhere] text-xs text-red-600 dark:text-red-400 whitespace-pre-line mt-1">{r.error}</p>}
                  </td>
                  <td data-label={t('googleAds.columns.result')} className="py-2 px-2">
                    <span className={`inline-block rounded px-1.5 py-0.5 text-[11px] font-medium ${STATUS_TONE[r.status] ?? ''}`}>{statusText(t, r.status)}</span>
                  </td>
                  <td data-label={t('googleAds.columns.by')} className="py-2 px-2 text-xs text-foreground-muted">{r.admin_email || '-'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <Pager control={pager} noun={t('googleAds.manageActions.noun')} />
        </>
      )}
    </div>
  )
}
