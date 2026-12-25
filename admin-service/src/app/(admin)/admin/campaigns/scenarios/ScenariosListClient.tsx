'use client'

import { useEffect, useState } from 'react'
import Link from 'next/link'
import { useTranslations } from 'next-intl'
import { formatNumber } from '@jeffi/i18n'
import { CampaignCardListSkeleton } from '@/components/admin/campaigns/CampaignSkeletons'
import { useToast } from '@/contexts/ToastContext'
import { useConfirm } from '@/contexts/ConfirmContext'
import { useLiveRefresh } from '@/lib/client/live-refresh'
import { Plus, Settings } from 'lucide-react'
import RowActions from '@/components/admin/RowActions'
import { badgeCls } from '@/components/admin/kit/tones'
import { ap } from '@/lib/shared/admin-path'
import ScenariosMobileList from './_components/ScenariosMobileList'
import { useMessagingChannels } from '@/hooks/useStoreFlags'
import { channelParamOff } from '../_components/campaign-presentation'
import { useStoreFormatters } from '@/hooks/useStoreFormatters'

interface ScenarioCampaign {
  scenario_kind: string
  kind: string
  name: string
  enabled: boolean
  delay_hours: number
  discount_percent: number
  last_run_at: string | null
}

export interface Scenario {
  kind: string
  name: string
  description: string
  trigger: string
  type: 'builtin' | 'custom'
  enabled: boolean
  default_parameters: Record<string, number | boolean | string>
  param_schema: Record<string, { type: string; label: string; description?: string; min?: number; max?: number }>
  stats: {
    campaigns_count: number
    total_sent: number
    total_opened: number
    total_clicked: number
    total_converted: number
    last_run_at: string | null
  }
  campaigns: ScenarioCampaign[]
}

function rate(num: number, den: number) {
  if (den === 0) return '—'
  return `${((num / den) * 100).toFixed(1)}%`
}

export default function ScenariosListClient() {
  const t = useTranslations('admin.customers')
  const sf = useStoreFormatters()
  const { showToast } = useToast()
  const confirm = useConfirm()
  const msg = useMessagingChannels()
  const [scenarios, setScenarios] = useState<Scenario[]>([])
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState<string | null>(null)

  useEffect(() => {
    load()
  }, [])
  useLiveRefresh(() => void load(true))

  async function load(quiet = false) {
    if (!quiet) setLoading(true)
    try {
      const res = await fetch('/api/admin/campaigns/scenarios', { credentials: 'include' })
      if (res.ok) {
        const data = await res.json()
        setScenarios(data.scenarios || [])
      }
    } catch {
      /* the scenarios shown stay */
    } finally {
      if (!quiet) setLoading(false)
    }
  }

  async function toggle(s: Scenario) {
    if (s.type !== 'custom') return
    setBusy(s.kind)
    try {
      const res = await fetch(`/api/admin/campaigns/scenarios/${s.kind}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ enabled: !s.enabled }),
      })
      if (res.ok) {
        showToast(s.enabled ? t('scenarios.list.pausedToast') : t('scenarios.list.activatedToast'), 'success')
        await load(true)
      } else {
        const data = await res.json().catch(() => ({}))
        showToast(data.error || t('scenarios.list.failed'), 'error')
      }
    } finally {
      setBusy(null)
    }
  }

  async function remove(s: Scenario) {
    if (s.type !== 'custom') return
    if (s.stats.campaigns_count > 0) {
      showToast(t('scenarios.list.deleteFirst'), 'error')
      return
    }
    const ok = await confirm({
      title: t('scenarios.list.deleteTitle'),
      message: t('scenarios.list.deleteMessage', { name: s.name }),
      confirmLabel: t('scenarios.list.delete'),
      variant: 'danger',
    })
    if (!ok) return
    setBusy(s.kind)
    try {
      const res = await fetch(`/api/admin/campaigns/scenarios/${s.kind}`, {
        method: 'DELETE',
        credentials: 'include',
      })
      if (res.ok) {
        showToast(t('scenarios.list.deleted'), 'success')
        await load(true)
      } else {
        const data = await res.json().catch(() => ({}))
        showToast(data.error || t('scenarios.list.failed'), 'error')
      }
    } finally {
      setBusy(null)
    }
  }

  return (
    <div className="space-y-3">

      {loading && scenarios.length === 0 ? (
        <div className="pt-2">
          <CampaignCardListSkeleton />
        </div>
      ) : (
        <div className="space-y-3 pt-2">
          {/* Mobile: compact rows → detail + action sheets */}
          <div className="md:hidden">
            <ScenariosMobileList scenarios={scenarios} busy={busy} onToggle={toggle} onRemove={remove} />
          </div>

          {/* Desktop: full card */}
          {scenarios.map(s => (
            <div
              key={s.kind}
              className="hidden md:block bg-surface-elevated rounded-xl border border-border-default p-5"
            >
              <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-3 sm:gap-4">
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-3 flex-wrap">
                    <h3 className="font-semibold text-foreground text-lg">{s.name}</h3>
                    <span className="px-1.5 py-0.5 text-[11px] font-mono rounded bg-surface-secondary text-foreground [overflow-wrap:anywhere]">
                      {s.kind}
                    </span>
                    {s.type === 'custom' ? (
                      <span className="inline-block rounded px-1.5 py-0.5 text-[11px] font-medium bg-purple-500/10 text-purple-700 dark:text-purple-400">
                        {t('scenarios.list.custom')}
                      </span>
                    ) : (
                      <span className={badgeCls('blue')}>
                        {t('scenarios.list.builtIn')}
                      </span>
                    )}
                    {s.type === 'custom' && (
                      <span className={badgeCls(s.enabled ? 'green' : 'muted')}>
                        {s.enabled ? t('scenarios.active') : t('scenarios.paused')}
                      </span>
                    )}
                    <span className="inline-block rounded px-1.5 py-0.5 text-[11px] font-medium bg-secondary-100 text-secondary-700 dark:bg-secondary-900/40 dark:text-secondary-300">
                      {t('scenarios.list.campaignCount', { count: s.stats.campaigns_count, n: formatNumber(s.stats.campaigns_count) })}
                    </span>
                  </div>
                  <p className="text-xs text-foreground-secondary mt-1">{s.description}</p>
                </div>
                <div className="flex items-center sm:shrink-0">
                  <RowActions
                    size="md"
                    actions={[
                      {
                        key: 'toggle',
                        kind: 'toggle',
                        label: s.enabled ? t('scenarios.list.pause') : t('scenarios.list.activate'),
                        variant: s.enabled ? 'default' : 'accent',
                        onSelect: () => toggle(s),
                        busy: busy === s.kind,
                        hidden: s.type !== 'custom',
                        scope: 'campaigns:write',
                      },
                      {
                        key: 'new',
                        icon: Plus,
                        label: t('scenarios.list.newCampaign'),
                        href: ap(`/admin/campaigns/new?scenario=${s.kind}`),
                        scope: 'campaigns:write',
                      },
                      {
                        key: 'configure',
                        icon: Settings,
                        label: t('scenarios.list.configure'),
                        href: ap(`/admin/campaigns/scenarios/${s.kind}`),
                      },
                      {
                        key: 'delete',
                        kind: 'delete',
                        // remove() confirms itself
                        danger: false,
                        variant: 'danger',
                        onSelect: () => remove(s),
                        disabled: busy === s.kind,
                        hidden: s.type !== 'custom' || s.stats.campaigns_count !== 0,
                        scope: 'campaigns:write',
                      },
                    ]}
                  />
                </div>
              </div>

              <div className="mt-3 p-3 bg-surface-secondary rounded-lg border-s-2 border-accent-500">
                <p className="text-[10px] uppercase tracking-wide text-foreground-muted mb-1">{t('scenarios.whenFires')}</p>
                <p className="text-xs text-foreground-secondary leading-relaxed">{s.trigger}</p>
              </div>

              <div className="mt-4 grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
                <div>
                  <p className="text-[10px] uppercase tracking-wide text-foreground-muted">{t('scenarios.stat.sent')}</p>
                  <p className="text-lg font-bold text-foreground tabular-nums">
                    {formatNumber(s.stats.total_sent)}
                  </p>
                </div>
                <div>
                  <p className="text-[10px] uppercase tracking-wide text-foreground-muted">{t('scenarios.stat.opened')}</p>
                  <p className="text-lg font-bold text-foreground tabular-nums">
                    {formatNumber(s.stats.total_opened)}
                  </p>
                  <p className="text-[10px] text-foreground-muted">{rate(s.stats.total_opened, s.stats.total_sent)}</p>
                </div>
                <div>
                  <p className="text-[10px] uppercase tracking-wide text-foreground-muted">{t('scenarios.stat.clicked')}</p>
                  <p className="text-lg font-bold text-foreground tabular-nums">
                    {formatNumber(s.stats.total_clicked)}
                  </p>
                  <p className="text-[10px] text-foreground-muted">{rate(s.stats.total_clicked, s.stats.total_sent)}</p>
                </div>
                <div>
                  <p className="text-[10px] uppercase tracking-wide text-foreground-muted">{t('scenarios.stat.converted')}</p>
                  <p className="text-lg font-bold text-green-600 dark:text-green-400 tabular-nums">
                    {formatNumber(s.stats.total_converted)}
                  </p>
                  <p className="text-[10px] text-foreground-muted">
                    {rate(s.stats.total_converted, s.stats.total_sent)}
                  </p>
                </div>
                <div>
                  <p className="text-[10px] uppercase tracking-wide text-foreground-muted">{t('scenarios.list.lastRun')}</p>
                  <p className="text-sm font-medium text-foreground">
                    {s.stats.last_run_at
                      ? sf.date(s.stats.last_run_at, {
                          dateStyle: 'medium',
                          timeStyle: 'short',
                        })
                      : t('scenarios.list.never')}
                  </p>
                </div>
              </div>

              {s.campaigns.length > 0 && (
                <div className="mt-4 pt-3 border-t border-border-default">
                  <p className="text-[10px] uppercase tracking-wide text-foreground-muted mb-2">
                    {t('scenarios.usingScenario')}
                  </p>
                  <div className="flex flex-wrap gap-2">
                    {s.campaigns.map(c => (
                      <Link
                        key={c.kind}
                        href={ap(`/admin/campaigns/${c.kind}`)}
                        className={`inline-flex items-center gap-1.5 px-2.5 py-1 max-md:min-h-control rounded-lg text-xs font-medium transition-colors ${
                          c.enabled
                            ? 'bg-green-500/5 hover:bg-green-500/10 text-green-700 dark:text-green-400'
                            : 'bg-surface-secondary hover:bg-surface-secondary text-foreground-muted'
                        }`}
                      >
                        <span
                          className={`w-1.5 h-1.5 rounded-full ${c.enabled ? 'bg-green-500' : 'bg-border-default'}`}
                        />
                        {c.name}
                      </Link>
                    ))}
                  </div>
                </div>
              )}

              <details className="mt-3">
                <summary className="text-[10px] uppercase tracking-wide text-foreground-muted cursor-pointer hover:text-foreground transition-colors">
                  {t('scenarios.list.defaultParamsCount', { count: Object.keys(s.default_parameters).filter(k => !channelParamOff(k, msg)).length })}
                </summary>
                <div className="mt-2 p-3 bg-surface-secondary rounded-lg font-mono text-xs text-foreground-secondary overflow-auto">
                  {Object.entries(s.default_parameters).filter(([k]) => !channelParamOff(k, msg)).map(([k, v]) => {
                    const def = s.param_schema[k]
                    return (
                      <div key={k} className="py-0.5">
                        <span className="text-accent-500">{k}</span>
                        <span className="text-foreground-muted"> = </span>
                        <span>{String(v)}</span>
                        {def?.label && <span className="text-foreground-muted"> &nbsp;// {def.label}</span>}
                      </div>
                    )
                  })}
                </div>
              </details>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
