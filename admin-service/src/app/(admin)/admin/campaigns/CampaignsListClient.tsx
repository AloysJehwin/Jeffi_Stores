'use client'

import { useState, useMemo } from 'react'
import Link from 'next/link'
import { useTranslations } from 'next-intl'
import { CampaignCardListSkeleton } from '@/components/admin/campaigns/CampaignSkeletons'
import CampaignsListLoading from './_components/CampaignsListLoading'
import { useToast } from '@/contexts/ToastContext'
import { useConfirm } from '@/contexts/ConfirmContext'
import { ap } from '@/lib/shared/admin-path'
import { badgeCls } from '@/components/admin/kit/tones'
import { RequireWrite } from '@/contexts/AdminScopesContext'
import {
  type CampaignRow,
  getChannels,
  ChannelChip,
  rate,
  CampaignStatsGrid,
} from './_components/campaign-presentation'
import CampaignsMobileList from './_components/CampaignsMobileList'
import RowActions from '@/components/admin/RowActions'
import { DraftLockBadge, EmptyState, InfiniteFooter, fetchJson, useInfiniteList } from '@/components/admin/kit'
import { useMessagingChannels } from '@/hooks/useStoreFlags'
import { ExportButton } from '@/components/admin/export/ExportButton'
import { useStoreFormatters } from '@/hooks/useStoreFormatters'

export default function CampaignsListClient({ draftsOnly = false }: { draftsOnly?: boolean }) {
  const t = useTranslations('admin.customers')
  const tc = useTranslations('common')
  const sf = useStoreFormatters()
  const { showToast } = useToast()
  const confirm = useConfirm()
  const [busy, setBusy] = useState<string | null>(null)
  const LIMIT = 20

  const [search, setSearch] = useState('')
  const [statusFilter, setStatusFilter] = useState<'all' | 'active' | 'paused'>('all')
  const [channelFilter, setChannelFilter] = useState<'all' | 'email' | 'whatsapp'>('all')
  const { whatsapp: waOn, push: pushOn } = useMessagingChannels()

  const list = useInfiniteList<CampaignRow>({
    key: 'campaigns',
    pageSize: LIMIT,
    getKey: c => c.kind,
    fetchPage: async (p, signal) => {
      const data = await fetchJson(`/api/admin/campaigns?limit=${LIMIT}&offset=${(p - 1) * LIMIT}`, signal)
      return { rows: data.campaigns || [], total: data.total || 0 }
    },
  })
  const campaigns = list.rows
  const loading = list.loading
  const load = () => list.reload()

  const filtered = useMemo(() => {
    return campaigns.filter(c => {
      if (c.kind === 'broadcast') return false
      if (statusFilter === 'active' && !c.enabled) return false
      if (statusFilter === 'paused' && c.enabled) return false
      if (channelFilter !== 'all') {
        if (!getChannels(c.kind, c.parameters, c.scenario_kind, { whatsapp: waOn, push: pushOn }).includes(channelFilter as 'email' | 'whatsapp')) return false
      }
      if (search.trim()) {
        const q = search.toLowerCase()
        if (
          !c.name.toLowerCase().includes(q) &&
          !(c.description || '').toLowerCase().includes(q) &&
          !c.kind.toLowerCase().includes(q)
        )
          return false
      }
      return true
    })
  }, [campaigns, search, statusFilter, channelFilter, waOn, pushOn])

  async function discardDraft(c: CampaignRow) {
    const ok = await confirm({
      message: t('campaigns.list.discardConfirm', { name: c.name }),
      variant: 'danger',
      confirmLabel: t('campaigns.actions.discard'),
    })
    if (!ok) return
    setBusy(c.kind)
    try {
      await fetch(`/api/admin/campaigns/${c.kind}/draft`, { method: 'DELETE', credentials: 'include' })
      await load()
    } finally {
      setBusy(null)
    }
  }

  async function publishDraft(c: CampaignRow) {
    setBusy(c.kind)
    try {
      const res = await fetch(`/api/admin/campaigns/${c.kind}/publish`, { method: 'POST', credentials: 'include' })
      const data = await res.json().catch(() => ({}))
      if (res.ok) showToast(t('campaigns.list.published', { name: c.name }), 'success')
      else showToast(data.error || t('campaigns.publishFailed'), 'error')
      await load()
    } finally {
      setBusy(null)
    }
  }

  async function toggle(c: CampaignRow) {
    setBusy(c.kind)
    try {
      await fetch(`/api/admin/campaigns/${c.kind}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ enabled: !c.enabled }),
      })
      list.setRows(rows => rows.map(r => (r.kind === c.kind ? { ...r, enabled: !c.enabled } : r)))
    } finally {
      setBusy(null)
    }
  }

  async function runNow(c: CampaignRow) {
    const ok = await confirm({
      title: t('campaigns.list.runTitle'),
      message: t('campaigns.list.runConfirm', { name: c.name }),
      confirmLabel: t('campaigns.actions.runNow'),
    })
    if (!ok) return
    setBusy(c.kind)
    try {
      const res = await fetch(`/api/admin/campaigns/${c.kind}/run`, { method: 'POST', credentials: 'include' })
      const data = await res.json()
      const sent = data.totalSent ?? 0
      showToast(res.ok ? t('campaigns.list.sentEmails', { count: sent, n: String(sent) }) : data.error || t('campaigns.failed'), res.ok ? 'success' : 'error')
      await load()
    } finally {
      setBusy(null)
    }
  }

  if (loading) return draftsOnly ? <CampaignCardListSkeleton /> : <CampaignsListLoading />

  // Unpublished edits, for the Drafts tab.
  const pendingBlock = (() => {
    const pendingDrafts = campaigns.filter(c => c.kind !== 'broadcast' && c.draft_fields != null)
    if (!pendingDrafts.length) return null
    return (
      <div className="overflow-hidden rounded-xl border border-amber-500/40 bg-amber-500/5">
        <div className="flex flex-wrap items-center justify-between gap-x-3 px-4 py-2.5 border-b border-amber-500/40">
          <p className="text-sm font-semibold text-amber-700 dark:text-amber-400">
            {t('campaigns.list.pendingDrafts', { count: pendingDrafts.length })}
          </p>
          <p className="text-xs text-foreground-muted">{t('campaigns.list.unpublishedEdits')}</p>
        </div>
        <div className="divide-y divide-amber-500/20">
          {pendingDrafts.map(d => (
            <div
              key={d.kind}
              className="flex flex-wrap items-center justify-between gap-y-2 px-4 py-2.5 hover:bg-amber-500/10 transition-colors"
            >
              <Link href={ap(`/admin/campaigns/${d.kind}/edit`)} className="flex-1 min-w-0 me-4">
                <p className="text-sm font-medium text-amber-700 dark:text-amber-400">{d.name}</p>
              </Link>
              <div className="flex items-center gap-2 shrink-0">
                <DraftLockBadge lock={d.draft_lock} mine={d.draft_lock?.mine} />
                <RequireWrite scope="campaigns:write">
                  {!(d.draft_lock && !d.draft_lock.mine) && (
                    <button
                      type="button"
                      onClick={() => publishDraft(d)}
                      disabled={busy === d.kind}
                      className="control-sm bg-green-600 font-semibold text-white hover:bg-green-700 disabled:opacity-50"
                    >
                      {t('campaigns.actions.publish')}
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => discardDraft(d)}
                    disabled={busy === d.kind}
                    className="control-sm border border-amber-500/40 font-semibold text-amber-700 hover:bg-amber-500/10 disabled:opacity-50 dark:text-amber-400"
                  >
                    {busy === d.kind ? '…' : t('campaigns.actions.discard')}
                  </button>
                </RequireWrite>
              </div>
            </div>
          ))}
        </div>
      </div>
    )
  })()

  if (draftsOnly) return pendingBlock

  return (
    <div className="space-y-3">

      {/* Search + Filters */}
      <div data-tour="campaigns.filters" className="flex flex-col sm:flex-row gap-2">
        <div className="relative flex-1 min-w-0">
          <svg
            className="absolute start-3 top-1/2 -translate-y-1/2 w-4 h-4 text-foreground-muted pointer-events-none"
            fill="none"
            viewBox="0 0 24 24"
            stroke="currentColor"
            strokeWidth={2}
          >
            <circle cx="11" cy="11" r="8" />
            <path d="m21 21-4.35-4.35" />
          </svg>
          <input
            type="text"
            value={search}
            onChange={e => setSearch(e.target.value)}
            placeholder={t('campaigns.list.searchPlaceholder')}
            className="field-md w-full border border-border-default bg-surface-elevated ps-9 pe-8 text-foreground placeholder:text-foreground-muted focus:outline-none focus:ring-2 focus:ring-accent-500/40"
          />
          {search && (
            <button
              onClick={() => setSearch('')}
              aria-label={tc('actions.clear')}
              className="absolute end-2.5 top-1/2 -translate-y-1/2 text-foreground-muted hover:text-foreground max-md:hit-44"
            >
              <svg className="w-3.5 h-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.5}>
                <path d="M18 6 6 18M6 6l12 12" />
              </svg>
            </button>
          )}
        </div>

        {/* Filter groups — side-by-side on their own row; each sized to content */}
        <div className="flex items-center gap-2 flex-wrap">
          {/* Status filter */}
          <div className="flex h-control w-fit items-center gap-1 rounded-lg border border-border-default bg-surface-elevated p-0.5">
            {/* i18n-keys: admin.customers.campaigns.list.statusFilter.* */}
            {(['all', 'active', 'paused'] as const).map(s => (
              <button
                key={s}
                onClick={() => setStatusFilter(s)}
                className={`h-full px-3 rounded-md text-xs font-semibold capitalize transition-colors ${statusFilter === s ? 'bg-accent-500 text-white' : 'text-foreground-muted hover:text-foreground'}`}
              >
                {t(`campaigns.list.statusFilter.${s}`)}
              </button>
            ))}
          </div>

          {/* Channel filter: email-only while WhatsApp is off, so nothing to filter */}
          {waOn && (
            <div className="flex h-control w-fit items-center gap-1 rounded-lg border border-border-default bg-surface-elevated p-0.5">
              <button
                onClick={() => setChannelFilter('all')}
                className={`h-full px-3 rounded-md text-xs font-semibold transition-colors ${channelFilter === 'all' ? 'bg-accent-500 text-white' : 'text-foreground-muted hover:text-foreground'}`}
              >
                {t('campaigns.list.allChannels')}
              </button>
              <button
                onClick={() => setChannelFilter('email')}
                aria-label={t('campaigns.list.emailCampaigns')}
                title={t('campaigns.channel.email')}
                className={`inline-flex items-center gap-1 h-full px-3 rounded-md text-xs font-semibold transition-colors ${channelFilter === 'email' ? 'bg-blue-500 text-white' : 'text-foreground-muted hover:text-foreground'}`}
              >
                <svg className="w-3.5 h-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                  <rect x="2" y="4" width="20" height="16" rx="2" />
                  <path d="m2 7 10 7 10-7" />
                </svg>
                <span className="hidden sm:inline">{t('campaigns.channel.email')}</span>
              </button>
              <button
                onClick={() => setChannelFilter('whatsapp')}
                aria-label={t('campaigns.list.whatsappCampaigns')}
                // i18n-ignore
                title="WhatsApp"
                className={`inline-flex items-center gap-1 h-full px-3 rounded-md text-xs font-semibold transition-colors ${channelFilter === 'whatsapp' ? 'bg-green-500 text-white' : 'text-foreground-muted hover:text-foreground'}`}
              >
                <svg className="w-3.5 h-3.5" viewBox="0 0 24 24" fill="currentColor">
                  <path d="M17.472 14.382c-.297-.149-1.758-.867-2.03-.967-.273-.099-.471-.148-.67.15-.197.297-.767.966-.94 1.164-.173.199-.347.223-.644.075-.297-.15-1.255-.463-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.298-.347.446-.52.149-.174.198-.298.298-.497.099-.198.05-.371-.025-.52-.075-.149-.669-1.612-.916-2.207-.242-.579-.487-.5-.669-.51-.173-.008-.371-.01-.57-.01-.198 0-.52.074-.792.372-.272.297-1.04 1.016-1.04 2.479 0 1.462 1.065 2.875 1.213 3.074.149.198 2.096 3.2 5.077 4.487.709.306 1.262.489 1.694.625.712.227 1.36.195 1.871.118.571-.085 1.758-.719 2.006-1.413.248-.694.248-1.289.173-1.413-.074-.124-.272-.198-.57-.347z" />
                  <path d="M12 2C6.477 2 2 6.477 2 12c0 1.89.525 3.66 1.438 5.168L2 22l4.975-1.407A9.953 9.953 0 0012 22c5.523 0 10-4.477 10-10S17.523 2 12 2zm0 18a7.946 7.946 0 01-4.073-1.117l-.292-.173-3.012.852.838-3.028-.19-.31A7.944 7.944 0 014 12c0-4.418 3.582-8 8-8s8 3.582 8 8-3.582 8-8 8z" />
                </svg>
                {/* i18n-ignore */}
                <span className="hidden sm:inline">WhatsApp</span>
              </button>
            </div>
          )}
          <ExportButton
            exportKey="campaigns.list"
            filters={{
              status: statusFilter === 'all' ? ['active', 'paused'] : [statusFilter],
              channels: channelFilter === 'all' ? ['email', 'whatsapp', 'push'] : [channelFilter],
            }}
          />
        </div>
      </div>

      {/* Result count when filtering */}
      {(search || statusFilter !== 'all' || channelFilter !== 'all') && (
        <p className="text-xs text-foreground-muted">
          {search
            ? t.rich('campaigns.list.foundMatching', {
                count: filtered.length,
                n: String(filtered.length),
                query: search,
                q: chunks => <span className="font-medium text-foreground">{chunks}</span>,
              })
            : t('campaigns.list.found', { count: filtered.length, n: String(filtered.length) })}
        </p>
      )}


      {/* Campaign cards */}
      {filtered.length === 0 ? (
        <EmptyState title={t('campaigns.list.noMatch')} />
      ) : (
        <>
          {/* Mobile: compact rows → detail + action sheets (matches the other admin list pages) */}
          <div className="md:hidden">
            <CampaignsMobileList campaigns={filtered} busy={busy} onToggle={toggle} onRunNow={runNow} />
          </div>

          {/* Desktop: full card with inline stats + actions */}
          {filtered.map((c, i) => (
            <div
              key={c.kind}
              data-tour={i === 0 ? 'campaigns.list' : undefined}
              className="hidden md:block bg-surface-elevated rounded-xl border border-border-default p-5"
            >
              <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-3 sm:gap-4">
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <Link
                      href={ap(`/admin/campaigns/${c.kind}/view`)}
                      className="font-semibold text-foreground hover:text-accent-500 transition-colors"
                    >
                      {c.name}
                    </Link>
                    <span className={badgeCls(c.enabled ? 'green' : 'muted')}>
                      {c.enabled ? t('campaigns.status.active') : t('campaigns.status.paused')}
                    </span>
                    {getChannels(c.kind, c.parameters, c.scenario_kind, { whatsapp: waOn, push: pushOn }).map(ch => (
                      <ChannelChip key={ch} channel={ch} />
                    ))}
                    {c.draft_fields != null && (
                      <span className={badgeCls('amber')}>
                        {t('campaigns.draftPending')}
                      </span>
                    )}
                    {c.draft_fields != null && <DraftLockBadge lock={c.draft_lock} mine={c.draft_lock?.mine} />}
                    {c.discount_percent > 0 && (
                      <span className={badgeCls('amber')}>
                        {t('campaigns.percentOff', { percent: c.discount_percent })}
                      </span>
                    )}
                  </div>
                  {c.description && <p className="text-xs text-foreground-muted mt-1">{c.description}</p>}
                  <p className="text-[10px] text-foreground-muted mt-2">
                    {t('campaigns.delayAndLastRun', {
                      hours: c.delay_hours,
                      when: c.last_run_at ? sf.date(c.last_run_at, { dateStyle: 'medium', timeStyle: 'short' }) : t('campaigns.never'),
                    })}
                  </p>
                </div>
                <div className="flex items-center sm:shrink-0">
                  <RowActions
                    size="md"
                    actions={[
                      {
                        key: 'toggle',
                        kind: 'toggle',
                        label: c.enabled ? t('campaigns.actions.pause') : t('campaigns.actions.activate'),
                        variant: c.enabled ? 'default' : 'accent',
                        onSelect: () => toggle(c),
                        busy: busy === c.kind,
                        scope: 'campaigns:write',
                      },
                      {
                        key: 'run',
                        kind: 'run',
                        label: t('campaigns.actions.runNow'),
                        onSelect: () => runNow(c),
                        disabled: busy === c.kind || !c.enabled,
                        scope: 'campaigns:write',
                      },
                      {
                        key: 'edit',
                        kind: 'edit',
                        label: t('campaigns.list.editCampaign'),
                        href: ap(`/admin/campaigns/${c.kind}/edit`),
                      },
                    ]}
                  />
                </div>
              </div>

              <div className="mt-4">
                <CampaignStatsGrid c={c} />
              </div>
            </div>
          ))}
        </>
      )}

      {/* Filters apply to the loaded rows; scrolling loads the next LIMIT. */}
      <InfiniteFooter shown={campaigns.length} control={list} noun={t('campaigns.nouns.campaigns')} />
    </div>
  )
}
