'use client'

import { useMemo, useState } from 'react'
import { useLocale, useTranslations } from 'next-intl'
import { TIME_ZONE, formatDate, formatNumber } from '@jeffi/i18n'
import { useStoreConfig } from '@/contexts/StoreConfigContext'
import { Bot, RefreshCw, CheckCircle2, XCircle, ChevronDown } from 'lucide-react'
import { PageHeader } from '@/components/admin/kit/layout'
import { phoneIcon } from '@/components/admin/kit/phone-icon'
import { EmptyState } from '@/components/admin/kit/states'
import { InfiniteFooter, fetchJson, useInfiniteList } from '@/components/admin/kit/infinite'
import { ListFilters, useFilterQuery } from '@/components/admin/kit/list-filters'
import { ListBusy } from '@/components/admin/kit/list-busy'
import { useExportRows } from '@/components/admin/export/export-rows'
import { AGENT_LOG_DEFAULT_DAYS, AGENT_LOG_FIELDS } from '@/lib/filters/fields/agent'
import { LOG_COUNT_CAP } from '@/lib/filters/fields/audit'
import { useCanWrite } from '@/contexts/AdminScopesContext'
import { LogRowsSkeleton } from '../_components/AgentLoadingParts'
import { DetailLines, useCardDetails, type CardDetail } from '@/components/admin/kit/card-details'

interface ToolLogMessage {
  id: string
  conversation_id: string
  created_at: string
  tool_calls: Array<{ tool: string; input: Record<string, unknown>; output: unknown; isError?: boolean }>
  admin_first_name: string | null
  admin_last_name: string | null
  admin_username: string | null
}

type T = ReturnType<typeof useTranslations<'admin.customers'>>
const logId = (m: ToolLogMessage) => m.id
const tools = (m: ToolLogMessage) => m.tool_calls.map(tc => tc.tool).join(', ')
const adminOf = (m: ToolLogMessage) => [m.admin_first_name, m.admin_last_name].filter(Boolean).join(' ') || m.admin_username

function relTime(t: T, locale: string, iso: string, timeZone: string) {
  const sec = Math.round((Date.now() - new Date(iso).getTime()) / 1000)
  if (sec < 60) return t('agent.time.justNow')
  if (sec < 3600) return t('agent.time.minutes', { n: Math.round(sec / 60) })
  if (sec < 86400) return t('agent.time.hours', { n: Math.round(sec / 3600) })
  if (sec < 86400 * 30) return t('agent.time.days', { n: Math.round(sec / 86400) })
  return formatDate(iso, locale, { day: '2-digit', month: 'short', year: 'numeric' }, timeZone)
}

export default function AgentLogsPage() {
  const t = useTranslations('admin.customers')
  const locale = useLocale()
  const storeTz = useStoreConfig().region?.timeZone || TIME_ZONE
  const [expandedId, setExpandedId] = useState<string | null>(null)
  const canExport = useCanWrite('agent')
  // The filters live in the URL; without dates the log shows its last 30 days.
  const filters = useFilterQuery(AGENT_LOG_FIELDS, { search: false })
  const [meta, setMeta] = useState<{ window: { days: number } | null; capped: boolean } | null>(null)
  const list = useInfiniteList<ToolLogMessage>({
    key: filters,
    pageSize: 50,
    getKey: m => m.id,
    fetchPage: async (p, signal) => {
      const qs = new URLSearchParams(filters)
      qs.set('page', String(p))
      qs.set('pageSize', '50')
      const data = await fetchJson(`/api/admin/agent/tool-logs?${qs.toString()}`, signal)
      if (p === 1) setMeta({ window: data?.window ?? null, capped: !!data?.capped })
      return { rows: data.messages || [], total: data.total || 0 }
    },
  })
  const toolLogs = list.rows
  useExportRows('agent.actions', toolLogs.map(r => String(r.id)))
  // The column menu shows or hides these where they sit in a card; added columns line up under its line.
  const logDetails = useMemo<CardDetail<ToolLogMessage>[]>(
    () => [
      { key: 'errors', label: t('agent.logs.details.errors'), render: m => String(m.tool_calls.filter(tc => tc.isError).length) },
      { key: 'time', label: t('agent.logs.details.time'), render: m => relTime(t, locale, m.created_at, storeTz) },
      { key: 'by', label: t('agent.logs.details.by'), render: m => adminOf(m) || t('agent.logs.admin') },
      { key: 'tools', label: t('agent.logs.details.tools'), render: tools },
    ],
    [t, locale, storeTz]
  )
  const details = useCardDetails({ list: 'agent.actions', details: logDetails, rows: toolLogs, id: logId })
  const shows = new Set(details.map(d => d.key))
  const extras = details.filter(d => d.extra)
  const loading = list.loading || list.loadingMore

  return (
    <div className="p-4 sm:p-6 w-full space-y-5 max-md:space-y-4">
      <PageHeader
        title={t('agent.logs.title')}
        description={t('agent.logs.description')}
        actions={
          <button
            type="button"
            onClick={list.reload}
            disabled={loading}
            data-tour="agentLogs.refresh"
            className={`control-md border border-border-default text-foreground-secondary hover:bg-surface-secondary disabled:opacity-50 ${phoneIcon}`}
          >
            <RefreshCw className={`w-3.5 h-3.5 max-md:h-4 max-md:w-4 ${loading ? 'animate-spin' : ''}`} />
            {t('agent.logs.refresh')}
          </button>
        }
      />

      <div data-tour="agentLogs.filters">
        <ListFilters entity="agent.actions" cards="agent.logs.kpis" windowDays={AGENT_LOG_DEFAULT_DAYS} fields={AGENT_LOG_FIELDS} noun={t('agent.logs.noun')} exportable={canExport} />
      </div>
      {(meta?.window || meta?.capped) && (
        <p className="text-xs text-foreground-muted">
          {meta.window ? t('agent.logs.window', { days: meta.window.days }) : ''}
          {meta.capped
            ? ` ${t('agent.logs.capped', { cap: formatNumber(LOG_COUNT_CAP) })}`
            : ''}
        </p>
      )}

      <ListBusy busy={list.loading} dim={toolLogs.length > 0}>
      {loading && toolLogs.length === 0 ? (
        <LogRowsSkeleton />
      ) : toolLogs.length === 0 ? (
        <EmptyState
          title={
            filters
              ? t('agent.logs.noMatch')
              : meta?.window
                ? t('agent.logs.noneInWindow', { days: meta.window.days })
                : t('agent.logs.none')
          }
        />
      ) : (
        <>
          <div data-tour="agentLogs.list" className="space-y-2">
            {toolLogs.map(msg => {
              const isExpanded = expandedId === msg.id
              const adminName = adminOf(msg) || t('agent.logs.admin')
              const errorCount = msg.tool_calls.filter(tc => tc.isError).length
              return (
                <div
                  key={msg.id}
                  className="bg-surface-elevated border border-border-default rounded-lg overflow-hidden"
                >
                  <button
                    type="button"
                    onClick={() => setExpandedId(isExpanded ? null : msg.id)}
                    aria-expanded={isExpanded}
                    className="w-full px-4 py-3 flex items-start gap-3 text-start hover:bg-surface-secondary/50 transition-colors"
                  >
                    <div className="w-8 h-8 rounded-full bg-gradient-to-br from-accent-500 to-secondary-500 flex items-center justify-center shrink-0">
                      <Bot className="w-4 h-4 text-white" />
                    </div>
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="text-xs font-semibold text-foreground">
                          {t('agent.logs.toolCalls', { count: msg.tool_calls.length, n: formatNumber(msg.tool_calls.length) })}
                        </span>
                        {shows.has('errors') && errorCount > 0 && (
                          <span className="flex items-center gap-0.5 text-[10px] text-red-500">
                            <XCircle className="w-3 h-3" /> {t('agent.logs.errors', { count: errorCount, n: formatNumber(errorCount) })}
                          </span>
                        )}
                        {shows.has('time') && <span className="text-[10px] text-foreground-muted">{relTime(t, locale, msg.created_at, storeTz)}</span>}
                        {shows.has('by') && <span className="text-[10px] text-foreground-muted">{t('agent.logs.by', { name: adminName })}</span>}
                      </div>
                      {shows.has('tools') && (
                        <p title={tools(msg)} className="text-[11px] text-foreground-muted mt-0.5 font-mono truncate">
                          {tools(msg)}
                        </p>
                      )}
                      <DetailLines r={msg} details={extras} />
                    </div>
                    <ChevronDown aria-hidden className={`mt-1 h-4 w-4 shrink-0 text-foreground-muted transition-transform ${isExpanded ? 'rotate-180' : ''}`} />
                  </button>
                  {isExpanded && (
                    <div className="border-t border-border-default divide-y divide-border-default">
                      {msg.tool_calls.map((tc, i) => {
                        const outputStr = typeof tc.output === 'string' ? tc.output : JSON.stringify(tc.output, null, 2)
                        const inputStr = JSON.stringify(tc.input, null, 2)
                        return (
                          <div key={i} className={`px-4 py-3 ${tc.isError ? 'bg-red-500/5' : ''}`}>
                            <div className="flex items-center gap-2 mb-2">
                              {tc.isError ? (
                                <XCircle className="w-3.5 h-3.5 text-red-500 shrink-0" />
                              ) : (
                                <CheckCircle2 className="w-3.5 h-3.5 text-green-500 shrink-0" />
                              )}
                              <span className="min-w-0 text-xs font-semibold font-mono text-foreground [overflow-wrap:anywhere]">{tc.tool}</span>
                            </div>
                            <div className="grid grid-cols-1 lg:grid-cols-2 gap-3 text-[11px]">
                              <div>
                                <p className="text-[10px] uppercase tracking-wide text-foreground-muted mb-1">{t('agent.logs.input')}</p>
                                <pre dir="ltr" className="bg-surface-secondary rounded p-2 overflow-x-auto whitespace-pre-wrap break-all text-foreground font-mono leading-relaxed">
                                  {inputStr}
                                </pre>
                              </div>
                              <div>
                                <p className="text-[10px] uppercase tracking-wide text-foreground-muted mb-1">{t('agent.logs.output')}</p>
                                <pre
                                  className={`rounded p-2 overflow-x-auto whitespace-pre-wrap break-all font-mono leading-relaxed ${tc.isError ? 'bg-red-500/10 text-red-600 dark:text-red-400' : 'bg-surface-secondary text-foreground'}`}
                                >
                                  {outputStr}
                                </pre>
                              </div>
                            </div>
                          </div>
                        )
                      })}
                    </div>
                  )}
                </div>
              )
            })}
          </div>

          <InfiniteFooter shown={toolLogs.length} control={list} noun={t('agent.logs.nounLower')} />
        </>
      )}
      </ListBusy>
    </div>
  )
}
