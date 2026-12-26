'use client'

import { useEffect, useRef, useState } from 'react'
import { useTranslations } from 'next-intl'
import { formatNumber } from '@jeffi/i18n'
import Ltr from '@/components/ui/Ltr'
import { fetchJson } from '@/components/admin/kit/infinite'
import { useLiveRefresh } from '@/lib/client/live-refresh'
import { EMBEDDED_PAGE_SIZE, Pager, usePagedList, usePagedRows } from '@/components/admin/kit/pager'
import { LoadingLines } from '@/components/admin/kit/skeleton'
import { MessageCircle, ChevronDown } from 'lucide-react'
import { campaignSupportsWhatsApp } from '@/lib/campaigns/whatsapp-kinds'
import { useMessagingChannels } from '@/hooks/useStoreFlags'
import { Dialog } from '@/components/admin/kit/dialog'
import { badgeCls } from '@/components/admin/kit/tones'
import type { CampaignMetric } from '../../_components/campaign-presentation'
import { ExportButton } from '@/components/admin/export/ExportButton'
import { useStoreFormatters } from '@/hooks/useStoreFormatters'
import { useStoreIsIndia } from '@/hooks/useStoreIsIndia'

export interface EligibleRecipient {
  reference_id: string
  user_id: string | null
  user_email: string | null
  user_name: string | null
  marketing_opt_out: boolean
  raw: Record<string, any>
}

export interface SuppressedRecipient {
  reference_id: string
  user_id: string | null
  user_email: string | null
  user_name: string | null
  reason: string
  reason_detail: string | null
  blocked_until: string | null
  raw: Record<string, any>
}

export interface RecentSend {
  id: string
  user_id: string
  reference_id: string | null
  sent_at: string
  opened_at: string | null
  clicked_at: string | null
  converted_at: string | null
  unsubscribed_at: string | null
  bounced_at: string | null
  user_email: string | null
  user_name: string | null
  send_count: number
}

export interface WhatsAppLog {
  to_number: string
  body: string
  status: string
  error: string | null
  sent_at: string
}

// Collapsible card — collapsed by default so a long list isn't a wall of rows; the admin expands the one they need.
export function CollapsibleCard({
  title,
  subtitle,
  count,
  defaultOpen = false,
  icon,
  children,
}: {
  title: string
  subtitle?: string
  count?: number
  defaultOpen?: boolean
  icon?: React.ReactNode
  children: React.ReactNode
}) {
  const [open, setOpen] = useState(defaultOpen)
  return (
    <div className="bg-surface-elevated rounded-xl border border-border-default overflow-hidden">
      <button
        type="button"
        onClick={() => setOpen(o => !o)}
        aria-expanded={open}
        className="w-full px-5 py-3 border-b border-border-default flex items-center justify-between gap-2 text-start hover:bg-surface-secondary/40 transition-colors"
      >
        <span className="flex items-center gap-2 min-w-0">
          {icon}
          <span className="min-w-0">
            <span className="text-sm font-semibold text-foreground">
              {title}
              {typeof count === 'number' ? ` (${count})` : ''}
            </span>
            {subtitle ? <span className="block text-[11px] text-foreground-muted mt-0.5">{subtitle}</span> : null}
          </span>
        </span>
        <ChevronDown
          className={`w-4 h-4 text-foreground-muted shrink-0 transition-transform ${open ? 'rotate-180' : ''}`}
        />
      </button>
      {open ? children : null}
    </div>
  )
}

function maskNumber(num: string): string {
  const digits = (num || '').replace(/[^\d]/g, '')
  if (digits.length < 6) return num || '—'
  const cc = digits.length > 10 ? digits.slice(0, digits.length - 10) : ''
  const last4 = digits.slice(-4)
  return `${cc ? `+${cc} ` : ''}••••• ${last4}`
}

type T = ReturnType<typeof useTranslations<'admin.customers'>>

function sendStatus(s: RecentSend, t: T): { label: string; color: string } {
  if (s.bounced_at) return { label: t('campaigns.ops.state.bounced'), color: 'bg-red-500/10 text-red-700 dark:text-red-400' }
  if (s.unsubscribed_at) return { label: t('campaigns.ops.state.unsub'), color: 'bg-surface-secondary text-foreground' }
  if (s.converted_at) return { label: t('campaigns.ops.state.converted'), color: 'bg-green-500/10 text-green-700 dark:text-green-400' }
  if (s.clicked_at) return { label: t('campaigns.ops.state.clicked'), color: 'bg-blue-500/10 text-blue-700 dark:text-blue-400' }
  if (s.opened_at) return { label: t('campaigns.ops.state.opened'), color: 'bg-cyan-500/10 text-cyan-700 dark:text-cyan-400' }
  return { label: t('campaigns.ops.state.sent'), color: 'bg-surface-secondary text-foreground-muted' }
}

/**
 * Eligible recipients (+ Suppressed) — owns its own fetch to the eligible route (mailer:read).
 * Rendered on the read-only campaign view page so admins can see who the next sweep will reach.
 */
export function EligibleRecipientsPanel({ kind }: { kind: string }) {
  const t = useTranslations('admin.customers')
  const sf = useStoreFormatters()
  const india = useStoreIsIndia()
  const [eligible, setEligible] = useState<EligibleRecipient[] | null>(null)
  const [eligibleTotal, setEligibleTotal] = useState(0)
  const [suppressed, setSuppressed] = useState<SuppressedRecipient[] | null>(null)
  const [suppressedTotal, setSuppressedTotal] = useState(0)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [note, setNote] = useState<string | null>(null)
  const [trigger, setTrigger] = useState<string | null>(null)

  async function loadEligible(quiet = false) {
    if (!quiet) {
      setLoading(true)
      setError(null)
      setNote(null)
    }
    try {
      const res = await fetch(`/api/admin/campaigns/${kind}/eligible`, { credentials: 'include' })
      const data = await res.json()
      if (!res.ok) {
        if (quiet) return
        setError(data?.error || `HTTP ${res.status}`)
        setEligible([])
        setEligibleTotal(0)
        return
      }
      setEligible(data.eligible || [])
      setEligibleTotal(data.total || 0)
      setSuppressed(data.suppressed || [])
      setSuppressedTotal(data.suppressedTotal || 0)
      setTrigger(data.trigger || null)
      setError(null)
      setNote(data.note || null)
    } catch (err: any) {
      if (quiet) return
      setError(err?.message || t('campaigns.ops.networkError'))
      setEligible([])
      setEligibleTotal(0)
    } finally {
      if (!quiet) setLoading(false)
    }
  }

  useEffect(() => {
    loadEligible()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [kind])
  useLiveRefresh(() => void loadEligible(true))

  const eligiblePage = usePagedRows(eligible ?? [], EMBEDDED_PAGE_SIZE, eligible)
  const suppressedPage = usePagedRows(suppressed ?? [], EMBEDDED_PAGE_SIZE, suppressed)

  return (
    <div className="space-y-5 max-md:space-y-4">
      <CollapsibleCard
        title={t('campaigns.ops.eligible')}
        count={eligible !== null ? eligibleTotal : undefined}
        subtitle={trigger ?? undefined}
      >
        <div className="px-5 py-2.5 border-b border-border-default flex items-center justify-end">
          <button
            type="button"
            onClick={() => loadEligible()}
            disabled={loading}
            className="px-3 h-control-sm whitespace-nowrap text-xs font-semibold rounded-lg border border-border-default text-foreground hover:bg-surface-secondary disabled:opacity-50"
          >
            {loading ? t('campaigns.ops.refreshing') : t('campaigns.ops.refresh')}
          </button>
        </div>
        {error ? (
          <p className="[overflow-wrap:anywhere] p-8 text-sm text-red-500 text-center">{error}</p>
        ) : note ? (
          <p className="p-8 text-sm text-foreground-muted text-center italic">{note}</p>
        ) : loading && !eligible ? (
          <div className="p-4" aria-busy="true">
            <LoadingLines lines={4} />
          </div>
        ) : eligible && eligible.length === 0 ? (
          <p className="p-8 text-sm text-foreground-muted text-center">
            {t('campaigns.ops.noMatch')}
            <br />
            <span className="text-[11px]">
              {t('campaigns.ops.noMatchHint')}
            </span>
          </p>
        ) : eligible && eligible.length > 0 ? (
          <>
          <div className="divide-y divide-border-default">
            {eligiblePage.shown.map((r, i) => (
              <div
                key={r.reference_id || `row-${i}`}
                className="px-5 py-3 flex items-center justify-between gap-3 hover:bg-surface-secondary/50"
              >
                <div className="min-w-0 flex-1">
                  <p className="flex items-center text-sm text-foreground" title={r.user_name || r.user_email || undefined}>
                    <span className="min-w-0 truncate">{r.user_name || r.user_email || <span className="text-foreground-muted italic">{t('campaigns.ops.noUser')}</span>}</span>
                    {r.marketing_opt_out && (
                      <span className="ms-2 shrink-0 whitespace-nowrap text-[10px] px-1.5 py-0.5 rounded bg-surface-secondary text-foreground-muted">
                        {t('campaigns.ops.optedOutChip')}
                      </span>
                    )}
                  </p>
                  <p
                    className="text-[11px] text-foreground-muted truncate"
                    title={[r.user_email, r.raw?.order_number && `#${r.raw.order_number}`, r.raw?.product_name].filter(Boolean).join(' · ') || undefined}
                  >
                    {r.user_email || ''}
                    {r.raw?.order_number ? ` · #${r.raw.order_number}` : ''}
                    {r.raw?.total_amount ? (india ? ` · ₹${formatNumber(Number(r.raw.total_amount))}` : ` · ${sf.money(Number(r.raw.total_amount))}`) : ''}
                    {r.raw?.product_name ? ` · ${r.raw.product_name}` : ''}
                  </p>
                </div>
                <span className="shrink-0 text-[10px] font-mono text-foreground-muted">
                  {(r.reference_id || '').slice(0, 8) || '—'}…
                </span>
              </div>
            ))}
          </div>
          <Pager className="px-5 pb-3" control={eligiblePage.pager} noun={t('campaigns.nouns.recipients')} />
          </>
        ) : null}
      </CollapsibleCard>

      {suppressed && suppressed.length > 0 && (
        <CollapsibleCard
          title={t('campaigns.ops.suppressed')}
          count={suppressedTotal}
          subtitle={t('campaigns.ops.suppressedHint')}
        >
          <div className="divide-y divide-border-default">
            {suppressedPage.shown.map((r, i) => {
              const reasonColor =
                r.reason === 'cooldown' || r.reason === 'recent_send'
                  ? 'bg-amber-500/10 text-amber-700 dark:text-amber-400'
                  : r.reason === 'opted_out'
                    ? 'bg-surface-secondary text-foreground'
                    : 'bg-red-500/10 text-red-700 dark:text-red-400'
              const reasonLabel =
                r.reason === 'cooldown'
                  ? t('campaigns.ops.reason.cooldown')
                  : r.reason === 'recent_send'
                    ? t('campaigns.ops.reason.recentSend')
                    : r.reason === 'opted_out'
                      ? t('campaigns.ops.reason.optedOut')
                      : r.reason === 'inactive'
                        ? t('campaigns.ops.reason.inactive')
                        : r.reason
              return (
                <div
                  key={r.reference_id || `sup-${i}`}
                  className="px-5 py-3 flex items-center justify-between gap-3 hover:bg-surface-secondary/50"
                >
                  <div className="min-w-0 flex-1">
                    <p className="text-sm text-foreground truncate" title={r.user_name || r.user_email || undefined}>
                      {r.user_name || r.user_email || <span className="text-foreground-muted italic">{t('campaigns.ops.noUser')}</span>}
                    </p>
                    <p
                      className="text-[11px] text-foreground-muted truncate"
                      title={[r.user_email, r.reason_detail].filter(Boolean).join(' · ') || undefined}
                    >
                      {r.user_email || ''}
                      {r.reason_detail ? ` · ${r.reason_detail}` : ''}
                      {r.blocked_until
                        ? ` · ${t('campaigns.ops.unblocks', { date: sf.date(r.blocked_until, { dateStyle: 'medium', timeStyle: 'short' }) })}`
                        : ''}
                    </p>
                  </div>
                  <span className={`shrink-0 rounded px-1.5 py-0.5 text-[11px] font-medium ${reasonColor}`}>
                    {reasonLabel}
                  </span>
                </div>
              )
            })}
          </div>
          <Pager className="px-5 pb-3" control={suppressedPage.pager} noun={t('campaigns.nouns.customers')} />
        </CollapsibleCard>
      )}
    </div>
  )
}

/**
 * Recent sends, 10 a page — page 1 comes in as props (from the campaign GET the view already made);
 * the arrows refetch only the sends slice via `?offset=`.
 */
export function RecentSendsPanel({
  kind,
  initialSends,
  initialTotal,
}: {
  kind: string
  initialSends: RecentSend[]
  initialTotal: number
}) {
  const t = useTranslations('admin.customers')
  const sf = useStoreFormatters()
  const seeded = useRef(true)
  const list = usePagedList<RecentSend>({
    key: kind,
    fetchPage: async page => {
      if (page === 1 && seeded.current) {
        seeded.current = false
        return { rows: initialSends.slice(0, EMBEDDED_PAGE_SIZE), total: initialTotal }
      }
      seeded.current = false
      const data = await fetchJson(`/api/admin/campaigns/${kind}?offset=${(page - 1) * EMBEDDED_PAGE_SIZE}`)
      return { rows: ((data.recentSends || []) as RecentSend[]).slice(0, EMBEDDED_PAGE_SIZE), total: data.total || 0 }
    },
  })
  const recentSends = list.rows
  const sendsTotal = list.pager.total ?? initialTotal

  return (
    <CollapsibleCard title={t('campaigns.ops.recentSends')} count={sendsTotal}>
      <div className="px-5 py-2.5 border-b border-border-default flex items-center justify-end">
        <ExportButton exportKey="campaigns.sends" query={`kind=${encodeURIComponent(kind)}`} />
      </div>
      {list.loading ? (
        <div className="p-4" aria-busy="true">
          <LoadingLines lines={4} />
        </div>
      ) : recentSends.length === 0 ? (
        <p className="p-8 text-sm text-foreground-muted text-center">{t('campaigns.ops.noSends')}</p>
      ) : (
        <div>
          <div className="grid grid-cols-[minmax(0,1fr)_3rem_5.5rem] gap-3 px-5 py-2 border-b border-border-default bg-surface-secondary/40">
            <span className="text-[10px] font-semibold uppercase tracking-wide text-foreground-muted">{t('campaigns.ops.customer')}</span>
            <span className="text-[10px] font-semibold uppercase tracking-wide text-foreground-muted text-end">
              {t('campaigns.overview.cols.sends')}
            </span>
            <span className="text-[10px] font-semibold uppercase tracking-wide text-foreground-muted text-end">
              {t('campaigns.ops.status')}
            </span>
          </div>
          <div className="divide-y divide-border-default">
            {recentSends.map(s => {
              const st = sendStatus(s, t)
              return (
                <div
                  key={s.id}
                  className="grid grid-cols-[minmax(0,1fr)_3rem_5.5rem] gap-3 items-center px-5 py-3 hover:bg-surface-secondary/50"
                >
                  <div className="min-w-0">
                    <p className="text-sm text-foreground truncate" title={s.user_name || s.user_email || undefined}>{s.user_name || s.user_email}</p>
                    <p className="text-[10px] text-foreground-muted truncate" title={s.user_email || undefined}>
                      {s.user_email}
                      {' · '}
                      {sf.date(s.sent_at, { dateStyle: 'medium' })}
                    </p>
                  </div>
                  <p className="text-sm font-semibold text-foreground text-end tabular-nums">{Number(s.send_count)}</p>
                  <div className="flex justify-end">
                    <span className={`rounded px-1.5 py-0.5 text-[11px] font-medium whitespace-nowrap ${st.color}`}>{st.label}</span>
                  </div>
                </div>
              )
            })}
          </div>
          <Pager className="px-5 pb-3" control={list.pager} noun={t('campaigns.nouns.sends')} />
        </div>
      )}
    </CollapsibleCard>
  )
}

/**
 * WhatsApp Log — the API returns the recent batch; pagination is pure client-side slicing.
 * Gated to kinds that support WhatsApp and to Site Controls' WhatsApp switch (null otherwise, so callers
 * can render it unconditionally).
 */
export function WhatsAppLogPanel({ kind, logs }: { kind: string; logs: WhatsAppLog[] }) {
  const t = useTranslations('admin.customers')
  const sf = useStoreFormatters()
  const wa = usePagedRows(logs, EMBEDDED_PAGE_SIZE, logs)
  const { whatsapp } = useMessagingChannels()
  if (!whatsapp || !campaignSupportsWhatsApp(kind)) return null
  return (
    <CollapsibleCard
      title={t('campaigns.ops.waLog')}
      count={logs.length}
      icon={<MessageCircle className="w-4 h-4 text-foreground-muted" />}
    >
      {logs.length === 0 ? (
        <p className="p-8 text-sm text-foreground-muted text-center">{t('campaigns.ops.noWhatsapp')}</p>
      ) : (
        <>
          <div className="grid grid-cols-[120px_minmax(0,1fr)_4rem] gap-3 px-5 py-2 border-b border-border-default bg-surface-secondary/40">
            <span className="text-[10px] font-semibold uppercase tracking-wide text-foreground-muted">{t('campaigns.ops.recipient')}</span>
            <span className="text-[10px] font-semibold uppercase tracking-wide text-foreground-muted">{t('campaigns.ops.message')}</span>
            <span className="text-[10px] font-semibold uppercase tracking-wide text-foreground-muted text-end">
              {t('campaigns.ops.status')}
            </span>
          </div>
          <div className="divide-y divide-border-default">
            {wa.shown.map((w, i) => {
              const sent = w.status === 'sent'
              return (
                <div
                  key={`${w.to_number}-${w.sent_at}-${i}`}
                  className="grid grid-cols-[120px_minmax(0,1fr)_4rem] gap-3 items-center px-5 py-3 hover:bg-surface-secondary/50"
                >
                  <div className="min-w-0">
                    <p className="text-xs font-mono text-foreground truncate">{maskNumber(w.to_number)}</p>
                    <p className="text-[10px] text-foreground-muted">
                      {sf.date(w.sent_at, { dateStyle: 'medium' })}
                    </p>
                  </div>
                  <p className="text-xs text-foreground-muted truncate" title={w.body}>
                    {w.body}
                  </p>
                  <div className="flex justify-end">
                    <span
                      className={`rounded px-1.5 py-0.5 text-[11px] font-medium ${
                        sent
                          ? 'bg-green-500/10 text-green-700 dark:text-green-400'
                          : 'bg-red-500/10 text-red-700 dark:text-red-400'
                      }`}
                      title={!sent && w.error ? w.error : undefined}
                    >
                      {sent ? t('campaigns.ops.state.sent') : t('campaigns.ops.state.failed')}
                    </span>
                  </div>
                </div>
              )
            })}
          </div>
          <Pager className="px-5 pb-3" control={wa.pager} noun={t('campaigns.nouns.messages')} />
        </>
      )}
    </CollapsibleCard>
  )
}

interface MetricRecipient {
  id: string
  user_id: string | null
  channel: string | null
  at: string | null
  reason: string | null
  user_email: string | null
  user_phone: string | null
  user_name: string | null
  order_number: string | null
  total_amount: string | null
}

const METRIC_PAGE = 20

/** The customers behind one performance number, 20 a page (GET …/campaigns/[kind]/recipients). */
export function CampaignRecipientsDialog({
  kind,
  metric,
  label,
  onClose,
}: {
  kind: string
  metric: CampaignMetric | null
  label: string
  onClose: () => void
}) {
  const t = useTranslations('admin.customers')
  const sf = useStoreFormatters()
  const india = useStoreIsIndia()
  const list = usePagedList<MetricRecipient>({
    key: metric ? `${kind}:${metric}` : null,
    pageSize: METRIC_PAGE,
    fetchPage: async (page, signal) => {
      const data = await fetchJson(
        `/api/admin/campaigns/${kind}/recipients?metric=${metric}&offset=${(page - 1) * METRIC_PAGE}`,
        signal
      )
      return { rows: data.rows || [], total: data.total || 0 }
    },
  })
  const push = metric?.startsWith('push_')
  // Known skip codes are translated; provider error text shows as sent.
  // i18n-keys: admin.customers.campaigns.recipients.reason.*
  const reasonName = (reason: string) => {
    const key = `campaigns.recipients.reason.${reason}`
    return /^[a-z_]+$/.test(reason) && t.has(key) ? t(key) : reason.replace(/_/g, ' ')
  }
  return (
    <Dialog
      open={!!metric}
      onClose={onClose}
      size="lg"
      title={push ? t('campaigns.recipients.pushTitle', { label }) : label}
      description={list.pager.total != null ? t('campaigns.recipients.total', { count: list.pager.total, n: formatNumber(list.pager.total) }) : undefined}
    >
      {list.loading ? (
        <div aria-busy="true">
          <LoadingLines lines={6} />
        </div>
      ) : list.rows.length === 0 ? (
        <p className="[overflow-wrap:anywhere] py-8 text-center text-sm text-foreground-muted">{list.error || t('campaigns.recipients.none')}</p>
      ) : (
        <div>
          <div className="divide-y divide-border-default rounded-lg border border-border-default">
            {list.rows.map(r => (
              <div key={r.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-4 py-2.5">
                <div className="min-w-[10rem] flex-1">
                  <p className="truncate text-sm text-foreground" title={r.user_name || r.user_email || r.user_phone || undefined}>{r.user_name || r.user_email || r.user_phone || t('campaigns.recipients.unknown')}</p>
                  <p className="truncate text-[11px] text-foreground-muted" title={(r.user_name ? r.user_email || r.user_phone : null) || undefined}>
                    {[r.user_name ? r.user_email || r.user_phone : null, r.at && sf.date(r.at, { dateStyle: 'medium', timeStyle: 'short' })]
                      .filter(Boolean)
                      .join(' · ')}
                  </p>
                </div>
                {r.order_number && (
                  <span className="shrink-0 text-xs tabular-nums text-foreground-secondary">
                    {india ? (
                      <><Ltr>#{r.order_number}</Ltr> · ₹{formatNumber(Math.round(Number(r.total_amount)))}</>
                    ) : (
                      <><Ltr>#{r.order_number}</Ltr> · {sf.money(Math.round(Number(r.total_amount)), { fractionDigits: 0 })}</>
                    )}
                  </span>
                )}
                {r.reason && (
                  <span className={`shrink-0 ${badgeCls('muted')}`}>
                    {reasonName(r.reason)}
                  </span>
                )}
                {!push && r.channel && r.channel !== 'email' && (
                  <span className={`shrink-0 ${badgeCls('muted')}`}>{r.channel}</span>
                )}
              </div>
            ))}
          </div>
          <Pager className="pb-1" control={list.pager} noun={t('campaigns.nouns.customers')} />
        </div>
      )}
    </Dialog>
  )
}
