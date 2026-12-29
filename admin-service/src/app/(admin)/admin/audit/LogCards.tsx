'use client'

import { useMemo } from 'react'
import { useTranslations } from 'next-intl'
import { ArrowDownLeft, CheckCircle2, ChevronDown, ChevronUp, XCircle } from 'lucide-react'
import { codeLabel } from '@/lib/i18n/code-label'
import Ltr from '@/components/ui/Ltr'
import { useStoreFormatters } from '@/hooks/useStoreFormatters'
import { DetailLines, useCardDetails, type CardDetail } from '@/components/admin/kit/card-details'

// The mail, SMS and WhatsApp logs' cards. Each list's column menu shows or hides a card's details where they sit
// (added columns line up under them); the subject or number stays the title and the open view is as it was.

export interface MailLogRow {
  id: string
  email: string
  from_email: string | null
  cc: string | null
  bcc: string | null
  subject: string
  template_name: string | null
  kind: string | null
  entity_type: string | null
  entity_id: string | null
  status: 'sent' | 'failed'
  error: string | null
  sent_at: string
  message_id: string | null
  body_size: number
}

export interface MessageLogRow {
  id: string
  channel: string
  to_number: string
  from_number: string | null
  body: string | null
  kind: string | null
  status: string
  error: string | null
  provider_sid: string | null
  sent_at: string
}

const SENT_AT: Intl.DateTimeFormatOptions = { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }
const rowId = (r: { id: string }) => r.id

/** Once per list, before its rows load, so the column menu is there from the start. */
export function useMailDetails(rows: MailLogRow[]) {
  const t = useTranslations('admin.core')
  const sf = useStoreFormatters()
  const details = useMemo<CardDetail<MailLogRow>[]>(
    () => [
      { key: 'kind', label: t('audit.fields.kind'), render: r => r.kind && codeLabel(t, 'audit.logKind', r.kind) },
      { key: 'to', label: t('audit.details.addresses'), render: r => r.email },
      { key: 'sent', label: t('audit.details.sent'), render: r => sf.date(r.sent_at, SENT_AT) },
      { key: 'record', label: t('audit.details.record'), render: r => r.entity_type && `${codeLabel(t, 'audit.entity', r.entity_type)} · ${r.entity_id ?? ''}` },
      { key: 'template', label: t('audit.details.template'), render: r => r.template_name },
    ],
    [t, sf]
  )
  return useCardDetails({ list: 'logs.email', details, rows, id: rowId })
}

export function useMessageDetails({ list, rows }: { list: 'logs.sms' | 'logs.whatsapp'; rows: MessageLogRow[] }) {
  const t = useTranslations('admin.core')
  const sf = useStoreFormatters()
  const details = useMemo<CardDetail<MessageLogRow>[]>(
    () => [
      { key: 'kind', label: t('audit.fields.kind'), render: r => r.kind && codeLabel(t, 'audit.logKind', r.kind) },
      { key: 'body', label: t('audit.details.message'), render: r => r.body },
      { key: 'sent', label: t('audit.details.sent'), render: r => sf.date(r.sent_at, SENT_AT) },
      { key: 'from', label: t('audit.fields.from'), render: r => r.from_number },
    ],
    [t, sf]
  )
  return useCardDetails({ list, details, rows, id: rowId })
}

/** The text of a mail card's header: subject, kind, addresses, time, record, template. */
export function MailLogLines({ row, details }: { row: MailLogRow; details: CardDetail<MailLogRow>[] }) {
  const t = useTranslations('admin.core')
  const sf = useStoreFormatters()
  const shows = new Set(details.map(d => d.key))
  const extras = details.filter(d => d.extra)
  return (
    <div className="flex-1 min-w-0">
      <div className="flex items-center gap-2 flex-wrap">
        <span title={row.subject || undefined} className="text-sm font-semibold text-foreground truncate">
          {row.subject || t('audit.mail.noSubject')}
        </span>
        {shows.has('kind') && row.kind && (
          <span className="text-[10px] font-mono uppercase tracking-wide text-foreground-muted bg-surface-secondary px-1.5 py-0.5 rounded">
            {codeLabel(t, 'audit.logKind', row.kind)}
          </span>
        )}
      </div>
      {shows.has('to') && (
        <p
          title={row.from_email ? t('audit.fields.toFromLine', { to: row.email, from: row.from_email }) : t('audit.fields.toLine', { value: row.email })}
          className="text-xs text-foreground-muted mt-0.5 truncate"
        >
          {t('audit.fields.toLine', { value: row.email })}
          {row.from_email ? <span className="ms-2">{t('audit.fields.fromLine', { value: row.from_email })}</span> : null}
        </p>
      )}
      <div className="flex items-center gap-3 mt-0.5 flex-wrap">
        {shows.has('sent') && <span className="text-[11px] text-foreground-muted">{sf.date(row.sent_at, SENT_AT)}</span>}
        {shows.has('record') && row.entity_type && row.entity_id && (
          <span className="text-[11px] text-foreground-muted">
            {codeLabel(t, 'audit.entity', row.entity_type)} · <span className="font-mono">{row.entity_id.slice(0, 8)}</span>
          </span>
        )}
        {shows.has('template') && row.template_name && (
          <span className="break-all text-[10px] font-mono text-foreground-muted">{row.template_name}</span>
        )}
      </div>
      <DetailLines r={row} details={extras} />
    </div>
  )
}

export function MessageLogList({
  rows,
  details,
  expandedId,
  onToggle,
}: {
  rows: MessageLogRow[]
  details: CardDetail<MessageLogRow>[]
  expandedId: string | null
  onToggle: (id: string | null) => void
}) {
  const t = useTranslations('admin.core')
  const sf = useStoreFormatters()
  const shows = new Set(details.map(d => d.key))
  const extras = details.filter(d => d.extra)
  return (
    <div className="space-y-2">
      {rows.map(row => {
        const isExpanded = expandedId === row.id
        return (
          <div
            key={row.id}
            className="bg-surface-elevated border border-border-default rounded-lg overflow-hidden"
          >
            <button
              type="button"
              onClick={() => onToggle(isExpanded ? null : row.id)}
              className="w-full text-start p-3 sm:p-4 flex items-center gap-3 sm:gap-4 hover:bg-surface-secondary/40 transition-colors"
            >
              <div
                className={`w-9 h-9 rounded-full flex items-center justify-center text-white shrink-0 ${row.status === 'received' ? 'bg-blue-500' : row.status === 'sent' ? 'bg-emerald-500' : 'bg-red-500'}`}
              >
                {row.status === 'received' ? (
                  <ArrowDownLeft className="w-4 h-4" />
                ) : row.status === 'sent' ? (
                  <CheckCircle2 className="w-4 h-4" />
                ) : (
                  <XCircle className="w-4 h-4" />
                )}
              </div>
              <div className="flex-1 min-w-0">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="text-sm font-semibold text-foreground truncate">
                    {row.to_number || t('audit.message.noNumber')}
                  </span>
                  {shows.has('kind') && row.kind && (
                    <span className="text-[10px] font-mono uppercase tracking-wide text-foreground-muted bg-surface-secondary px-1.5 py-0.5 rounded">
                      {codeLabel(t, 'audit.logKind', row.kind)}
                    </span>
                  )}
                </div>
                {shows.has('body') && row.body && <p title={row.body} className="text-xs text-foreground-muted mt-0.5 truncate">{row.body}</p>}
                <div className="flex items-center gap-3 mt-0.5 flex-wrap">
                  {shows.has('sent') && <span className="text-[11px] text-foreground-muted">{sf.date(row.sent_at, SENT_AT)}</span>}
                  {shows.has('from') && row.from_number && (
                    <span className="text-[11px] text-foreground-muted">{t('audit.fields.fromLine', { value: row.from_number })}</span>
                  )}
                </div>
                <DetailLines r={row} details={extras} />
              </div>
              <div className="shrink-0">
                {isExpanded ? (
                  <ChevronUp className="w-4 h-4 text-foreground-muted" />
                ) : (
                  <ChevronDown className="w-4 h-4 text-foreground-muted" />
                )}
              </div>
            </button>

            {isExpanded && (
              <div className="border-t border-border-default">
                {row.error && (
                  <div className="px-4 py-2 bg-red-500/5 text-[11px] text-red-600 dark:text-red-400 font-mono break-all">
                    {row.error}
                  </div>
                )}
                <div className="grid grid-cols-1 md:grid-cols-[200px_1fr] gap-0 md:gap-4 text-xs">
                  <dl className="px-4 py-3 space-y-1.5 bg-surface-secondary/40 md:bg-transparent">
                    <div>
                      <dt className="text-foreground-muted text-[10px] uppercase tracking-wide">{t('audit.fields.to')}</dt>
                      <dd className="text-foreground break-all"><Ltr>{row.to_number}</Ltr></dd>
                    </div>
                    <div>
                      <dt className="text-foreground-muted text-[10px] uppercase tracking-wide">{t('audit.fields.from')}</dt>
                      <dd className="text-foreground break-all">{row.from_number || '—'}</dd>
                    </div>
                    {row.kind && (
                      <div>
                        <dt className="text-foreground-muted text-[10px] uppercase tracking-wide">{t('audit.fields.kind')}</dt>
                        <dd className="text-foreground">{codeLabel(t, 'audit.logKind', row.kind)}</dd>
                      </div>
                    )}
                    {row.provider_sid && (
                      <div>
                        <dt className="text-foreground-muted text-[10px] uppercase tracking-wide">
                          {t('audit.fields.providerSid')}
                        </dt>
                        <dd className="text-foreground font-mono text-[10px] break-all">{row.provider_sid}</dd>
                      </div>
                    )}
                  </dl>
                  <div className="p-3 sm:p-4">
                    {row.body ? (
                      <pre dir="ltr" className="text-xs whitespace-pre-wrap text-foreground bg-surface-secondary/50 p-3 rounded border border-border-default max-h-96 overflow-auto">
                        {row.body}
                      </pre>
                    ) : (
                      <p className="text-xs text-foreground-muted italic">{t('audit.message.noBody')}</p>
                    )}
                  </div>
                </div>
              </div>
            )}
          </div>
        )
      })}
    </div>
  )
}
