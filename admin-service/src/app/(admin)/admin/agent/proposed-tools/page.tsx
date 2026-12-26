'use client'

import { useState } from 'react'
import { useLocale, useTranslations } from 'next-intl'
import { TIME_ZONE, formatDate, formatNumber } from '@jeffi/i18n'
import { useStoreConfig } from '@/contexts/StoreConfigContext'
import { codeLabel } from '@/lib/i18n/code-label'
import { CheckCircle, XCircle, Loader2, Code, Mail, Sparkles } from 'lucide-react'
import { useToast } from '@/contexts/ToastContext'
import AdminSelect from '@/components/admin/AdminSelect'
import { RequireWrite } from '@/contexts/AdminScopesContext'
import { PageHeader } from '@/components/admin/kit/layout'
import { EmptyState } from '@/components/admin/kit/states'
import { badgeCls } from '@/components/admin/kit/tones'
import { ExportButton } from '@/components/admin/export/ExportButton'
import { InfiniteFooter, fetchJson, useInfiniteList } from '@/components/admin/kit/infinite'
import { ListBusy } from '@/components/admin/kit/list-busy'
import { ToolCardsSkeleton } from '../_components/AgentLoadingParts'

interface ProposedTool {
  id: string
  name: string
  description: string
  kind: 'readonly_sql' | 'templated_email'
  args_schema: any
  sql_template: string | null
  email_template: { subject: string; body: string; recipientArg: string } | null
  status: 'proposed' | 'approved' | 'rejected' | 'retired'
  source_prompt: string
  created_at: string
  decided_at: string | null
  rejection_reason: string | null
  invocation_count: number
  last_invoked_at: string | null
}

const CREATED_AT: Intl.DateTimeFormatOptions = { day: 'numeric', month: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit', second: '2-digit' }

// i18n-keys: admin.customers.agent.proposed.status.*
// i18n-keys: admin.customers.agent.proposed.empty.*
export default function ProposedToolsPage() {
  const t = useTranslations('admin.customers')
  const locale = useLocale()
  const region = useStoreConfig().region
  const storeTz = region?.timeZone || TIME_ZONE
  const { showToast } = useToast()
  const [busyId, setBusyId] = useState<string | null>(null)
  const [statusFilter, setStatusFilter] = useState<'proposed' | 'approved' | 'rejected' | 'all'>('proposed')
  const [rejectingId, setRejectingId] = useState<string | null>(null)
  const [rejectReason, setRejectReason] = useState('')

  const PAGE_SIZE = 25

  const list = useInfiniteList<ProposedTool>({
    key: statusFilter,
    pageSize: PAGE_SIZE,
    getKey: item => item.id,
    fetchPage: async (p, signal) => {
      const data = await fetchJson(`/api/admin/agent/proposed-tools?status=${statusFilter}&page=${p}&pageSize=${PAGE_SIZE}`, signal)
      return { rows: data.items || [], total: data.total || 0 }
    },
  })
  const items = list.rows
  const loading = list.loading

  async function decide(id: string, decision: 'approve' | 'reject') {
    if (decision === 'reject') {
      setRejectingId(id)
      setRejectReason('')
      return
    }
    await submitDecision(id, 'approve', '')
  }

  async function submitDecision(id: string, decision: 'approve' | 'reject', reason: string) {
    setBusyId(id)
    try {
      const res = await fetch(`/api/admin/agent/proposed-tools/${id}/${decision}`, {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(decision === 'reject' ? { reason } : {}),
      })
      const data = await res.json()
      if (!res.ok) throw new Error(data.error || t('agent.proposed.actionFailed'))
      showToast(decision === 'approve' ? t('agent.proposed.approvedToast') : t('agent.proposed.rejectedToast'), 'success')
      const status = decision === 'approve' ? 'approved' : 'rejected'
      list.setRows(rows => (statusFilter === 'all' ? rows.map(r => (r.id === id ? { ...r, status } : r)) : rows.filter(r => r.id !== id)))
    } catch (err: any) {
      showToast(err?.message || t('agent.proposed.actionFailed'), 'error')
    } finally {
      setBusyId(null)
      setRejectingId(null)
      setRejectReason('')
    }
  }

  return (
    <div className="p-4 sm:p-6 max-w-5xl mx-auto">
      <div className="mb-4">
        <PageHeader
          title={t('agent.proposed.title')}
          media={<Sparkles className="w-5 h-5 shrink-0 text-accent-500" />}
          actions={
            <>
              <AdminSelect
                value={statusFilter}
                onChange={v => setStatusFilter(v as any)}
                sm
                options={[
                  { value: 'proposed', label: t('agent.proposed.filter.proposed') },
                  { value: 'approved', label: t('agent.proposed.filter.approved') },
                  { value: 'rejected', label: t('agent.proposed.filter.rejected') },
                  { value: 'all', label: t('agent.proposed.filter.all') },
                ]}
              />
              <ExportButton exportKey="agent.proposed-tools" filters={{ status: statusFilter === 'all' ? ['proposed', 'approved', 'rejected', 'retired'] : [statusFilter] }} />
            </>
          }
        />
      </div>

      <p className="text-xs text-foreground-muted mb-4">
        {t.rich('agent.proposed.intro', { b: c => <strong>{c}</strong> })}
      </p>

      <ListBusy busy={loading} dim={false}>
      {loading && <ToolCardsSkeleton />}

      {!loading && items.length === 0 && !list.error && (
        <EmptyState title={t(`agent.proposed.empty.${statusFilter}`)} />
      )}

      <div className="space-y-3">
        {items.map(item => (
          <div key={item.id} className="bg-surface-elevated border border-border-default rounded-xl p-4">
            <div className="flex items-start justify-between gap-3 mb-3">
              <div className="min-w-0">
                <div className="flex items-center gap-2 mb-1">
                  {item.kind === 'readonly_sql' ? (
                    <Code className="w-4 h-4 shrink-0 text-blue-500" />
                  ) : (
                    <Mail className="w-4 h-4 shrink-0 text-amber-500" />
                  )}
                  <p className="min-w-0 text-sm font-mono font-semibold text-foreground [overflow-wrap:anywhere]">{item.name}</p>
                </div>
                <p className="text-sm text-foreground">{item.description}</p>
                <p className="text-[10px] text-foreground-muted mt-1">
                  {codeLabel(t, 'agent.proposed.kind', item.kind)} · {formatDate(item.created_at, locale, CREATED_AT, storeTz, region?.country)}
                  {item.status === 'approved' &&
                    ` · ${t('agent.proposed.invocations', { count: item.invocation_count, n: formatNumber(item.invocation_count) })}`}
                </p>
              </div>
              <span
                className={`shrink-0 ${badgeCls(item.status === 'proposed' ? 'amber' : item.status === 'approved' ? 'green' : 'red')}`}
              >
                {t.has(`agent.proposed.status.${item.status}`) ? t(`agent.proposed.status.${item.status}`) : item.status}
              </span>
            </div>

            <details className="mb-3">
              <summary className="text-[11px] text-foreground-muted cursor-pointer">{t('agent.proposed.originalRequest')}</summary>
              <p className="text-xs text-foreground-muted mt-1 p-2 bg-surface-secondary rounded">
                {item.source_prompt}
              </p>
            </details>

            <details className="mb-3">
              <summary className="text-[11px] text-foreground-muted cursor-pointer">{t('agent.proposed.argsSchema')}</summary>
              <pre dir="ltr" className="text-[11px] font-mono mt-1 p-2 bg-surface-secondary rounded overflow-x-auto">
                {JSON.stringify(item.args_schema, null, 2)}
              </pre>
            </details>

            {item.kind === 'readonly_sql' && item.sql_template && (
              <details className="mb-3" open>
                <summary className="text-[11px] text-foreground-muted cursor-pointer">{t('agent.proposed.sqlTemplate')}</summary>
                <pre dir="ltr" className="text-[11px] font-mono mt-1 p-2 bg-surface-secondary rounded overflow-x-auto whitespace-pre-wrap">
                  {item.sql_template}
                </pre>
              </details>
            )}

            {item.kind === 'templated_email' && item.email_template && (
              <details className="mb-3" open>
                <summary className="text-[11px] text-foreground-muted cursor-pointer">{t('agent.proposed.emailTemplate')}</summary>
                <div className="text-xs mt-1 p-2 bg-surface-secondary rounded space-y-1">
                  <p>
                    <strong>{t('agent.proposed.subject')}</strong> {item.email_template.subject}
                  </p>
                  <p>
                    <strong>{t('agent.proposed.recipientArg')}</strong>{' '}
                    <code dir="ltr" className="font-mono">{item.email_template.recipientArg}</code>
                  </p>
                  <pre className="font-mono whitespace-pre-wrap [overflow-wrap:anywhere] text-[11px] mt-2">{item.email_template.body}</pre>
                </div>
              </details>
            )}

            {item.rejection_reason && (
              <p className="text-[11px] text-red-600 dark:text-red-400 mb-2">{t('agent.proposed.rejection', { reason: item.rejection_reason })}</p>
            )}

            {item.status === 'proposed' && (
              <RequireWrite scope="agent:write">
                <div className="flex flex-col gap-2">
                  {rejectingId === item.id ? (
                    <div className="flex flex-col gap-1.5">
                      <input
                        type="text"
                        autoFocus
                        value={rejectReason}
                        onChange={e => setRejectReason(e.target.value)}
                        placeholder={t('agent.proposed.reasonPlaceholder')}
                        className="w-full px-3 h-control-sm text-xs border border-border-default rounded bg-surface text-foreground focus:outline-none focus:ring-2 focus:ring-accent-500"
                        onKeyDown={e => {
                          if (e.key === 'Enter') submitDecision(item.id, 'reject', rejectReason)
                          if (e.key === 'Escape') {
                            setRejectingId(null)
                            setRejectReason('')
                          }
                        }}
                      />
                      <div className="flex gap-2">
                        <button
                          disabled={busyId === item.id}
                          onClick={() => submitDecision(item.id, 'reject', rejectReason)}
                          className="flex-1 px-3 h-control-sm bg-red-600 hover:bg-red-700 text-white rounded text-xs font-semibold flex items-center justify-center gap-1 disabled:opacity-50"
                        >
                          {busyId === item.id ? (
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          ) : (
                            <XCircle className="w-3.5 h-3.5" />
                          )}
                          {t('agent.proposed.confirmReject')}
                        </button>
                        <button
                          onClick={() => {
                            setRejectingId(null)
                            setRejectReason('')
                          }}
                          className="px-3 h-control-sm bg-surface hover:bg-surface-secondary text-foreground rounded text-xs font-semibold border border-border-default"
                        >
                          {t('agent.proposed.cancel')}
                        </button>
                      </div>
                    </div>
                  ) : (
                    <div className="flex gap-2">
                      <button
                        disabled={busyId === item.id}
                        onClick={() => decide(item.id, 'approve')}
                        className="flex-1 px-3 h-control-sm bg-accent-500 hover:bg-accent-600 text-white rounded text-xs font-semibold flex items-center justify-center gap-1 disabled:opacity-50"
                      >
                        {busyId === item.id ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <CheckCircle className="w-3.5 h-3.5" />
                        )}
                        {t('agent.proposed.approve')}
                      </button>
                      <button
                        disabled={busyId === item.id}
                        onClick={() => decide(item.id, 'reject')}
                        className="flex-1 px-3 h-control-sm bg-surface hover:bg-surface-secondary text-foreground rounded text-xs font-semibold flex items-center justify-center gap-1 border border-border-default disabled:opacity-50"
                      >
                        <XCircle className="w-3.5 h-3.5" /> {t('agent.proposed.reject')}
                      </button>
                    </div>
                  )}
                </div>
              </RequireWrite>
            )}
          </div>
        ))}
      </div>
      </ListBusy>

      {!loading && <InfiniteFooter className="mt-2" shown={items.length} control={list} noun={t('agent.proposed.noun')} />}
    </div>
  )
}
