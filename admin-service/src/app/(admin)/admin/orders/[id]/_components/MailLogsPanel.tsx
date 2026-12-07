'use client'

import { useState } from 'react'
import { ChevronDown, Eye, EyeOff, Loader2, Mail } from 'lucide-react'
import { useLocale, useTranslations } from 'next-intl'
import { createFormatters } from '@jeffi/i18n'
import IconButton from '@/components/ui/IconButton'
import { Badge } from '@/components/admin/kit/core'
import { Pager, usePagedRows } from '@/components/admin/kit/pager'
import { LoadingLines } from '@/components/admin/kit/skeleton'

interface MailLog {
  id: string
  email: string
  from_email: string
  subject: string
  template_name: string | null
  kind: string
  status: 'sent' | 'failed'
  error: string | null
  message_id: string | null
  sent_at: string
}

interface Props {
  orderId: string
}

function StatusBadge({ status }: { status: 'sent' | 'failed' }) {
  const t = useTranslations('admin.commerce')
  const tc = useTranslations('common')
  return status === 'sent' ? <Badge tone="green">{t('orders.mailLogs.sent')}</Badge> : <Badge tone="red">{tc('status.failed')}</Badge>
}

export default function MailLogsPanel({ orderId }: Props) {
  const t = useTranslations('admin.commerce')
  const f = createFormatters(useLocale())
  const formatDate = (iso: string) =>
    f.date(iso, { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' })
  const [open, setOpen] = useState(false)
  const [logs, setLogs] = useState<MailLog[] | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [expandedId, setExpandedId] = useState<string | null>(null)
  const [bodyHtml, setBodyHtml] = useState<Record<string, string>>({})
  const [bodyLoading, setBodyLoading] = useState<string | null>(null)
  const paged = usePagedRows(logs ?? [])

  async function load() {
    setLoading(true)
    setError(null)
    try {
      const res = await fetch(`/api/admin/orders/${orderId}/mail-logs`)
      const data = await res.json()
      if (!res.ok) throw new Error(data.error || t('orders.mailLogs.loadFailed'))
      setLogs(data.logs)
    } catch (e: any) {
      setError(e.message)
    } finally {
      setLoading(false)
    }
  }

  function handleToggle() {
    const next = !open
    setOpen(next)
    if (next && logs === null) load()
  }

  async function toggleBody(logId: string) {
    if (expandedId === logId) {
      setExpandedId(null)
      return
    }
    setExpandedId(logId)
    if (bodyHtml[logId] !== undefined) return
    setBodyLoading(logId)
    try {
      const res = await fetch(`/api/admin/orders/${orderId}/mail-logs/${logId}/body`)
      const data = await res.json()
      setBodyHtml(prev => ({ ...prev, [logId]: data.html || '' }))
    } catch {
      setBodyHtml(prev => ({ ...prev, [logId]: '' }))
    } finally {
      setBodyLoading(null)
    }
  }

  return (
    <section className="rounded-xl border border-border-default bg-surface-elevated">
      <button type="button" onClick={handleToggle} className="flex w-full items-center justify-between px-4 py-4 text-left sm:px-5" aria-expanded={open}>
        <div className="flex items-center gap-2">
          <Mail className="h-4 w-4 shrink-0 text-accent-500" />
          <h2 className="text-sm font-semibold uppercase tracking-wide text-foreground">{t('orders.mailLogs.title')}</h2>
          {logs !== null && <Badge>{logs.length}</Badge>}
        </div>
        <ChevronDown className={`h-4 w-4 shrink-0 text-foreground-muted transition-transform ${open ? 'rotate-180' : ''}`} />
      </button>

      {open && (
        <div className="border-t border-border-default px-4 pb-4 pt-4 sm:px-5 sm:pb-5">
          {loading && (
            <div className="space-y-3">
              {[0, 1, 2].map(i => (
                <div key={i} className="rounded-lg border border-border-default px-4 py-3">
                  <LoadingLines lines={3} />
                </div>
              ))}
            </div>
          )}

          {error && <p className="[overflow-wrap:anywhere] text-sm text-red-500 py-4">{error}</p>}

          {!loading && !error && logs !== null && logs.length === 0 && (
            <p className="text-sm text-foreground-muted py-4">{t('orders.mailLogs.empty')}</p>
          )}

          {!loading && !error && logs !== null && logs.length > 0 && (
            <div className="space-y-3">
              {paged.shown.map(log => (
                <div key={log.id} className="border border-border-default rounded-lg overflow-hidden">
                  <div className="px-4 py-3 flex items-start gap-3 bg-surface">
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <StatusBadge status={log.status} />
                        {log.template_name && (
                          <span className="text-[11px] px-1.5 py-0.5 rounded bg-surface-secondary text-foreground-muted font-mono [overflow-wrap:anywhere]">
                            {log.template_name}
                          </span>
                        )}
                        <span className="text-[11px] text-foreground-muted">{formatDate(log.sent_at)}</span>
                      </div>
                      <p className="text-sm font-medium text-foreground mt-1 truncate" title={log.subject}>{log.subject}</p>
                      <p className="text-xs text-foreground-muted mt-0.5 break-words">{t('orders.mailLogs.to', { email: log.email })}</p>
                      {log.status === 'failed' && log.error && (
                        <p className="text-xs text-red-500 mt-1 line-clamp-2" title={log.error}>{log.error}</p>
                      )}
                    </div>
                    {log.kind !== 'otp' && (
                      <div className="shrink-0">
                        <IconButton
                          size="sm"
                          variant="accent"
                          icon={expandedId === log.id ? EyeOff : Eye}
                          label={expandedId === log.id ? t('orders.mailLogs.hide') : t('orders.mailLogs.preview')}
                          onClick={() => toggleBody(log.id)}
                        />
                      </div>
                    )}
                  </div>

                  {log.kind === 'otp'
                    ? null
                    : expandedId === log.id && (
                        <div className="border-t border-border-default bg-surface">
                          {bodyLoading === log.id ? (
                            <div className="flex items-center gap-2 p-4 text-xs text-foreground-muted">
                              <Loader2 className="h-3 w-3 animate-spin" />
                              {t('orders.mailLogs.loadingPreview')}
                            </div>
                          ) : bodyHtml[log.id] ? (
                            <iframe
                              srcDoc={bodyHtml[log.id]}
                              className="w-full border-0"
                              style={{ height: 420 }}
                              sandbox="allow-same-origin"
                              title={t('orders.mailLogs.previewTitle', { subject: log.subject })}
                            />
                          ) : (
                            <p className="text-xs text-foreground-muted p-4">{t('orders.mailLogs.noBody')}</p>
                          )}
                        </div>
                      )}
                </div>
              ))}
              <Pager control={paged.pager} noun={t('orders.mailLogs.noun')} />
            </div>
          )}
        </div>
      )}
    </section>
  )
}
