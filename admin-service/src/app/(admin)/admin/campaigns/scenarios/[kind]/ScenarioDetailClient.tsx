'use client'

import ShareMenu from '@/components/admin/share/ShareMenu'
import { CurrentPageIcon } from '@/components/admin/kit/page-icon'
import { useEffect, useState } from 'react'
import Link from 'next/link'
import { useTranslations } from 'next-intl'
import { formatNumber } from '@jeffi/i18n'
import { Pager, usePagedRows } from '@/components/admin/kit/pager'
import { ScenarioDetailLoading } from '../_components/ScenarioLoading'
import { useToast } from '@/contexts/ToastContext'
import { useLiveRefresh } from '@/lib/client/live-refresh'
import { ap } from '@/lib/shared/admin-path'
import IconButton from '@/components/ui/IconButton'
import { Pencil } from 'lucide-react'
import { badgeCls } from '@/components/admin/kit/tones'
import AdminSelect from '@/components/admin/AdminSelect'
import DurationField from '@/components/admin/campaigns/DurationField'
import type { DurationUnit } from '@/lib/campaigns/duration'
import { RequireWrite } from '@/contexts/AdminScopesContext'
import { useMessagingChannels } from '@/hooks/useStoreFlags'
import { channelParamOff } from '../../_components/campaign-presentation'

interface ParamDef {
  type: 'integer' | 'number' | 'boolean' | 'duration'
  label: string
  description?: string
  min?: number
  max?: number
  recommendedUnit?: DurationUnit
  allowedUnits?: DurationUnit[]
}

interface Scenario {
  kind: string
  name: string
  description: string
  trigger: string
  default_parameters: Record<string, number | boolean | string>
  param_schema: Record<string, ParamDef>
}

interface CampaignDetail {
  kind: string
  name: string
  description: string | null
  enabled: boolean
  delay_hours: number
  discount_percent: number
  parameters: Record<string, number | boolean | string> | null
  last_run_at: string | null
  total_sent: number
  total_opened: number
  total_clicked: number
  total_converted: number
}

function rate(num: number, den: number) {
  if (den === 0) return '—'
  return `${((num / den) * 100).toFixed(1)}%`
}

export default function ScenarioDetailClient({ kind }: { kind: string }) {
  const t = useTranslations('admin.customers')
  const { showToast } = useToast()
  const [scenario, setScenario] = useState<Scenario | null>(null)
  const [campaigns, setCampaigns] = useState<CampaignDetail[]>([])
  const [loading, setLoading] = useState(true)
  const [overrides, setOverrides] = useState<Record<string, Record<string, number | boolean | string>>>({})
  const [savingKey, setSavingKey] = useState<string | null>(null)
  // Site Controls' switches hide an off channel's "Also send via" params (saved values untouched).
  const msg = useMessagingChannels()
  const paged = usePagedRows(campaigns)

  useEffect(() => {
    load()
  }, [kind])
  useLiveRefresh(() => void load(true))

  // Quiet: overrides being edited (unlike what was loaded) stay.
  async function load(quiet = false) {
    if (!quiet) setLoading(true)
    const edited = (k: string) =>
      JSON.stringify(overrides[k] || {}) !== JSON.stringify(campaigns.find(c => c.kind === k)?.parameters || {})
    try {
      const res = await fetch(`/api/admin/campaigns/scenarios/${kind}`, { credentials: 'include' })
      if (res.ok) {
        const data = await res.json()
        setScenario(data.scenario)
        setCampaigns(data.campaigns || [])
        const init: Record<string, Record<string, number | boolean | string>> = {}
        for (const c of data.campaigns || []) {
          init[c.kind] = quiet && edited(c.kind) ? overrides[c.kind] : { ...(c.parameters || {}) }
        }
        setOverrides(init)
      } else if (!quiet) {
        showToast(t('scenarios.detail.notFoundToast'), 'error')
      }
    } catch {
      /* what is shown stays */
    } finally {
      if (!quiet) setLoading(false)
    }
  }

  function setOverrideValue(campaignKind: string, paramKey: string, value: number | boolean | string | null) {
    setOverrides(o => {
      const current = { ...(o[campaignKind] || {}) }
      if (value === null || value === '') {
        delete current[paramKey]
      } else {
        current[paramKey] = value
      }
      return { ...o, [campaignKind]: current }
    })
  }

  async function saveOverrides(campaignKind: string) {
    setSavingKey(campaignKind)
    try {
      const res = await fetch(`/api/admin/campaigns/${campaignKind}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ parameters: overrides[campaignKind] || {} }),
      })
      if (res.ok) {
        showToast(t('scenarios.detail.saved'), 'success')
        await load(true)
      } else {
        const data = await res.json().catch(() => ({}))
        showToast(data.error || t('scenarios.detail.saveFailed'), 'error')
      }
    } finally {
      setSavingKey(null)
    }
  }

  if (!scenario && loading) return <ScenarioDetailLoading />
  if (!scenario) return <p className="text-sm text-foreground-muted">{t('scenarios.detail.notFound')}</p>

  const boolLabel = (v: unknown) =>
    String(v) === 'true' ? t('scenarios.detail.boolTrue') : String(v) === 'false' ? t('scenarios.detail.boolFalse') : String(v)

  return (
    <div className="space-y-5">
      <div className="flex items-center gap-2 text-sm">
        <Link
          href={ap('/admin/campaigns/scenarios')}
          className="text-foreground-muted hover:text-foreground transition-colors"
        >
          {t('scenarios.crumb')}
        </Link>
        <span className="text-foreground-muted">/</span>
        <span className="min-w-0 [overflow-wrap:anywhere] text-foreground font-medium">{scenario.name}</span>
      </div>

      <div className="bg-surface-elevated rounded-xl border border-border-default p-5">
        <div className="flex items-start justify-between gap-4 flex-wrap">
          <div className="flex-1 min-w-0">
            <div className="flex items-center gap-3 flex-wrap">
              <CurrentPageIcon />
              <h1 className="min-w-0 break-words text-2xl font-bold text-foreground">{scenario.name}</h1>
              <span className="px-2 py-0.5 text-xs font-mono rounded bg-surface-secondary text-foreground [overflow-wrap:anywhere]">
                {scenario.kind}
              </span>
            </div>
            <p className="text-sm text-foreground-secondary mt-1 max-md:hidden">{scenario.description}</p>
          </div>
          <div className="flex shrink-0 items-center gap-2">
          <ShareMenu title={scenario.name} task />
          <RequireWrite scope="campaigns:write">
            <Link
              href={ap(`/admin/campaigns/new?scenario=${scenario.kind}`)}
              className="hidden md:inline-flex control-md shrink-0 bg-accent-500 hover:bg-accent-600 text-white font-semibold transition-all active:scale-95"
            >
              {t('scenarios.detail.newCampaign')}
            </Link>
          </RequireWrite>
          </div>
        </div>

        <div className="mt-4 p-3 bg-surface-secondary rounded-lg border-l-2 border-accent-500">
          <p className="text-[10px] uppercase tracking-wide text-foreground-muted mb-1">{t('scenarios.whenFires')}</p>
          <p className="text-sm text-foreground-secondary leading-relaxed">{scenario.trigger}</p>
        </div>

        <div className="mt-4">
          <p className="text-[10px] uppercase tracking-wide text-foreground-muted mb-2">{t('scenarios.defaultParams')}</p>
          <div className="p-3 bg-surface-secondary rounded-lg font-mono text-xs space-y-0.5 break-words">
            {Object.entries(scenario.default_parameters).filter(([k]) => !channelParamOff(k, msg)).map(([k, v]) => {
              const def = scenario.param_schema[k]
              return (
                <div key={k}>
                  <span className="text-accent-500">{k}</span>
                  <span className="text-foreground-muted"> = </span>
                  <span className="text-foreground">{String(v)}</span>
                  {def?.label && <span className="text-foreground-muted"> &nbsp;// {def.label}</span>}
                </div>
              )
            })}
          </div>
        </div>
      </div>

      <div>
        <h2 className="text-lg font-semibold text-foreground mb-3">
          {t('scenarios.detail.campaignsCount', { count: campaigns.length })}
        </h2>
        {campaigns.length === 0 ? (
          <div className="bg-surface-elevated rounded-xl border border-border-default p-8 text-center">
            <p className="text-sm text-foreground-muted mb-4">{t('scenarios.detail.noCampaigns')}</p>
            <RequireWrite scope="campaigns:write">
              <Link
                href={ap(`/admin/campaigns/new?scenario=${scenario.kind}`)}
                className="hidden md:inline-flex control-md bg-accent-500 hover:bg-accent-600 text-white font-semibold transition-all active:scale-95"
              >
                {t('scenarios.detail.createFirst')}
              </Link>
            </RequireWrite>
          </div>
        ) : (
          <div className="space-y-4">
            {paged.shown.map(c => {
              const ov = overrides[c.kind] || {}
              return (
                <div key={c.kind} className="bg-surface-elevated rounded-xl border border-border-default p-5">
                  <div className="flex items-start justify-between gap-4 flex-wrap">
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-3 flex-wrap">
                        <h3 className="font-semibold text-foreground">{c.name}</h3>
                        <span className={badgeCls(c.enabled ? 'green' : 'muted')}>
                          {c.enabled ? t('scenarios.active') : t('scenarios.paused')}
                        </span>
                        {c.discount_percent > 0 && (
                          <span className={badgeCls('amber')}>
                            {t('scenarios.detail.percentOff', { percent: c.discount_percent })}
                          </span>
                        )}
                      </div>
                      {c.description && <p className="text-xs text-foreground-muted mt-1">{c.description}</p>}
                    </div>
                    <IconButton icon={Pencil} label={t('scenarios.detail.editTemplate')} href={ap(`/admin/campaigns/${c.kind}`)} />
                  </div>

                  <div className="mt-3 grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
                    <div>
                      <span className="text-foreground-muted">{t('scenarios.statLabel.sent')} </span>
                      <span className="font-medium text-foreground tabular-nums">
                        {formatNumber(c.total_sent)}
                      </span>
                    </div>
                    <div>
                      <span className="text-foreground-muted">{t('scenarios.statLabel.opened')} </span>
                      <span className="font-medium text-foreground tabular-nums">
                        {rate(c.total_opened, c.total_sent)}
                      </span>
                    </div>
                    <div>
                      <span className="text-foreground-muted">{t('scenarios.statLabel.clicked')} </span>
                      <span className="font-medium text-foreground tabular-nums">
                        {rate(c.total_clicked, c.total_sent)}
                      </span>
                    </div>
                    <div>
                      <span className="text-foreground-muted">{t('scenarios.statLabel.converted')} </span>
                      <span className="font-medium text-green-600 dark:text-green-400 tabular-nums">
                        {rate(c.total_converted, c.total_sent)}
                      </span>
                    </div>
                  </div>

                  <div className="mt-4 pt-3 border-t border-border-default">
                    <p className="text-[10px] uppercase tracking-wide text-foreground-muted mb-2">
                      {t('scenarios.detail.overridesTitle')}
                    </p>
                    <p className="text-[10px] text-foreground-muted mb-3">
                      {t('scenarios.detail.overridesHint')}
                    </p>

                    <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                      {Object.entries(scenario.param_schema).filter(([key]) => !channelParamOff(key, msg)).map(([key, def]) => {
                        const defaultVal = scenario.default_parameters[key]
                        const overrideVal = ov[key]
                        const isOverridden = overrideVal !== undefined && overrideVal !== null
                        return (
                          <div key={key}>
                            <label className="block text-xs font-semibold text-foreground-muted mb-1">
                              {def.label}
                              {isOverridden && (
                                <span className="ml-2 px-1.5 py-0.5 text-[9px] font-bold rounded bg-accent-100 text-accent-700 dark:bg-accent-900/30 dark:text-accent-300">
                                  {t('scenarios.detail.overridden')}
                                </span>
                              )}
                            </label>
                            {def.type === 'boolean' ? (
                              <AdminSelect
                                value={isOverridden ? String(overrideVal) : ''}
                                onChange={v => {
                                  if (v === '') setOverrideValue(c.kind, key, null)
                                  else setOverrideValue(c.kind, key, v === 'true')
                                }}
                                options={[
                                  { value: '', label: t('scenarios.detail.defaultOption', { value: boolLabel(defaultVal) }) },
                                  { value: 'true', label: t('scenarios.detail.boolTrue') },
                                  { value: 'false', label: t('scenarios.detail.boolFalse') },
                                ]}
                              />
                            ) : def.type === 'duration' ? (
                              <DurationField
                                canonicalMinutes={typeof overrideVal === 'number' ? overrideVal : undefined}
                                defaultMinutes={typeof defaultVal === 'number' ? defaultVal : undefined}
                                recommendedUnit={def.recommendedUnit || 'days'}
                                allowedUnits={def.allowedUnits}
                                min={def.min}
                                max={def.max}
                                onChange={m => setOverrideValue(c.kind, key, m === undefined ? null : m)}
                              />
                            ) : (
                              <input
                                type="number"
                                value={isOverridden ? String(overrideVal) : ''}
                                placeholder={t('scenarios.detail.defaultValue', { value: String(defaultVal) })}
                                min={def.min}
                                max={def.max}
                                onChange={e => {
                                  const raw = e.target.value
                                  if (raw === '') setOverrideValue(c.kind, key, null)
                                  else
                                    setOverrideValue(
                                      c.kind,
                                      key,
                                      def.type === 'integer' ? parseInt(raw, 10) : parseFloat(raw)
                                    )
                                }}
                                className="field-normal w-full border border-border-secondary bg-surface text-foreground focus:outline-none focus:ring-2 focus:ring-accent-500"
                              />
                            )}
                            {def.description && (
                              <p className="text-[10px] text-foreground-muted mt-1">{def.description}</p>
                            )}
                            {def.type !== 'duration' && (def.min !== undefined || def.max !== undefined) && (
                              <p className="text-[10px] text-foreground-muted mt-0.5">
                                {t('scenarios.detail.range', { min: String(def.min ?? '-∞'), max: String(def.max ?? '∞') })}
                              </p>
                            )}
                          </div>
                        )
                      })}
                    </div>

                    <div className="mt-3 flex flex-wrap items-center gap-2">
                      <RequireWrite scope="campaigns:write">
                        <button
                          type="button"
                          onClick={() => saveOverrides(c.kind)}
                          disabled={savingKey === c.kind}
                          className="px-4 h-control bg-accent-500 hover:bg-accent-600 text-white rounded-lg text-sm font-semibold transition-all active:scale-95 disabled:opacity-50"
                        >
                          {savingKey === c.kind ? t('scenarios.detail.saving') : t('scenarios.detail.save')}
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setOverrides(o => ({ ...o, [c.kind]: {} }))
                          }}
                          className="control-md font-medium text-foreground-muted hover:text-foreground transition-colors"
                        >
                          {t('scenarios.detail.reset')}
                        </button>
                      </RequireWrite>
                    </div>
                  </div>
                </div>
              )
            })}
            <Pager control={paged.pager} noun={t('scenarios.detail.pagerNoun')} />
          </div>
        )}
      </div>
    </div>
  )
}
