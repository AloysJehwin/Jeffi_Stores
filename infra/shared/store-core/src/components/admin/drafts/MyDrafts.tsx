'use client'

import { useCallback, useEffect, useState, type ReactNode } from 'react'
import Link from 'next/link'
import { useTranslations } from 'next-intl'
import { FileClock, Inbox, Send } from 'lucide-react'
import { ap } from '@/lib/shared/admin-path'
import { subscribeAdminEvents } from '@/lib/client/admin-events-client'
import { actOnDraftRequest, expiresIn, timeAgo, type DraftRequestView } from '@/lib/client/draft-lock-client'
import { DraftRequestStatusBadge, NoteDropdown, useActionToast } from '@/components/admin/kit'
import { DraftsTable } from './PageDrafts'

// My drafts: requests asked of the admin (approve / decline), their own requests (cancel, outcomes),
// and every draft they hold, across all draft types.

const POLL_MS = 30_000
const ghost =
  'control-sm inline-flex items-center border border-border-secondary bg-surface text-xs text-foreground-secondary hover:bg-surface-secondary disabled:opacity-50'
const accent =
  'control-sm inline-flex items-center border border-accent-500/40 bg-accent-500/10 text-xs font-semibold text-accent-500 hover:bg-accent-500/20 disabled:opacity-50'

async function load(box: 'received' | 'sent', state: 'pending' | 'all'): Promise<DraftRequestView[]> {
  const r = await fetch(`/api/admin/draft-locks/requests?box=${box}&state=${state}`, { cache: 'no-store' })
  if (!r.ok) throw new Error('load failed')
  const data = await r.json()
  return Array.isArray(data.items) ? data.items : []
}

function Panel({ icon, title, count, children, tour }: { icon: ReactNode; title: string; count?: number; children: ReactNode; tour?: string }) {
  return (
    <section data-tour={tour} data-card="" className="space-y-3 rounded-xl border border-border-default bg-surface-elevated p-4 sm:p-5">
      <div className="flex items-center gap-2">
        {icon}
        <span className="text-sm font-semibold uppercase tracking-wide text-foreground">{title}</span>
        {!!count && <span className="rounded-full bg-accent-500/15 px-1.5 text-[11px] font-semibold text-accent-500">{count}</span>}
      </div>
      {children}
    </section>
  )
}

function DraftName({ r }: { r: DraftRequestView }) {
  const t = useTranslations('admin.core')
  const name = (
    <>
      <span className="font-medium text-foreground">{r.label ?? r.typeLabel ?? t('drafts.mine.draftFallback')}</span>
      {r.typeLabel && r.label !== r.typeLabel && <span className="text-foreground-muted"> · {r.typeLabel}</span>}
    </>
  )
  return r.editHref ? (
    <Link href={ap(r.editHref)} className="hover:text-accent-500 hover:underline">
      {name}
    </Link>
  ) : (
    name
  )
}

const rowCls = 'flex flex-wrap items-start justify-between gap-2 border-b border-border-default py-2.5 text-sm last:border-b-0'

export default function MyDrafts() {
  const t = useTranslations('admin.core')
  const tk = useTranslations('admin.kit')
  const toast = useActionToast()
  const bold = (c: ReactNode) => <span className="font-medium text-foreground">{c}</span>
  const [received, setReceived] = useState<DraftRequestView[] | null>(null)
  const [sent, setSent] = useState<DraftRequestView[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const [tableKey, setTableKey] = useState(0)

  const refresh = useCallback(async () => {
    try {
      const [a, b] = await Promise.all([load('received', 'pending'), load('sent', 'all')])
      setReceived(a)
      setSent(b)
      setError(null)
    } catch {
      setError(t('drafts.mine.loadFailed'))
    }
  }, [t])

  useEffect(() => {
    void refresh()
    let t: ReturnType<typeof setTimeout> | null = null
    const off = subscribeAdminEvents(f => {
      if (f.kind !== 'lock' || f.type === 'presence') return
      if (t) clearTimeout(t)
      t = setTimeout(() => void refresh(), 600)
    })
    const poll = setInterval(() => {
      if (document.visibilityState === 'visible') void refresh()
    }, POLL_MS)
    return () => {
      off()
      clearInterval(poll)
      if (t) clearTimeout(t)
    }
  }, [refresh])

  const act = async (r: DraftRequestView, action: 'approve' | 'decline' | 'cancel_request', response?: string) => {
    setBusy(r.id)
    try {
      const res = await actOnDraftRequest(r, action, response)
      if (!res.ok) {
        toast.error(res.error ?? t('drafts.mine.updateFailed'))
        void refresh()
        return false
      }
      toast.success(
        action === 'approve'
          ? r.requesterName
            ? tk('draftLock.handedTo', { name: r.requesterName })
            : tk('draftLock.handedOver')
          : action === 'decline'
            ? tk('draftLock.declined')
            : tk('draftLock.withdrawn')
      )
      await refresh()
      if (action === 'approve') setTableKey(k => k + 1)
      return true
    } finally {
      setBusy(null)
    }
  }

  const sentLine = (r: DraftRequestView) => {
    const base = { name: r.holderName ?? tk('draftRequest.theHolder'), ago: timeAgo(r.createdAt), b: bold }
    if (r.status === 'pending') return t.rich('drafts.mine.sentPending', { ...base, expiry: expiresIn(r.expiresAt, tk) })
    if (r.decidedAt) return t.rich('drafts.mine.sentAnswered', { ...base, answered: timeAgo(r.decidedAt) })
    return t.rich('drafts.mine.sentPlain', base)
  }

  const pendingSent = (sent ?? []).filter(r => r.status === 'pending')
  const pastSent = (sent ?? []).filter(r => r.status !== 'pending').slice(0, 20)

  return (
    <div className="space-y-4">
      {error && <p className="rounded-lg border border-red-500/30 bg-red-500/5 px-3 py-2 text-sm text-red-600 dark:text-red-400 [overflow-wrap:anywhere]">{error}</p>}

      <Panel icon={<Inbox className="h-4 w-4 shrink-0 text-accent-500" />} title={t('drafts.mine.askedOfYou')} count={received?.length} tour="drafts.asked">
        {received == null ? (
          <p className="text-sm text-foreground-muted">{t('drafts.mine.loading')}</p>
        ) : received.length === 0 ? (
          <p className="text-sm text-foreground-muted">{t('drafts.mine.noneWaiting')}</p>
        ) : (
          <ul>
            {received.map(r => (
              <li key={r.id} className={rowCls}>
                <div className="min-w-0 text-foreground-secondary">
                  <DraftName r={r} />
                  <p className="text-xs">
                    {t.rich('drafts.mine.askedRow', { name: r.requesterName ?? tk('draftRequest.anAdmin'), ago: timeAgo(r.createdAt), expiry: expiresIn(r.expiresAt, tk), b: bold })}
                  </p>
                  {r.message && <p className="mt-0.5 break-words text-xs text-foreground-muted">“{r.message}”</p>}
                </div>
                <div className="flex shrink-0 items-center gap-2">
                  <button type="button" className={accent} disabled={busy === r.id} onClick={() => void act(r, 'approve')} title={tk('draftRequest.approveHint')}>
                    {tk('draftRequest.approve')}
                  </button>
                  <NoteDropdown
                    label={tk('draftRequest.decline')}
                    title={r.requesterName ? tk('draftRequest.declineTitle', { name: r.requesterName }) : tk('draftRequest.declineThisRequest')}
                    placeholder={tk('draftRequest.replyPlaceholder')}
                    size="sm" disabled={busy === r.id} onSubmit={note => act(r, 'decline', note)} />
                </div>
              </li>
            ))}
          </ul>
        )}
      </Panel>

      <Panel icon={<Send className="h-4 w-4 shrink-0 text-accent-500" />} title={t('drafts.mine.yourRequests')} count={pendingSent.length} tour="drafts.sent">
        {sent == null ? (
          <p className="text-sm text-foreground-muted">{t('drafts.mine.loading')}</p>
        ) : sent.length === 0 ? (
          <p className="text-sm text-foreground-muted">{t('drafts.mine.notAsked')}</p>
        ) : (
          <ul>
            {[...pendingSent, ...pastSent].map(r => (
              <li key={r.id} className={rowCls}>
                <div className="min-w-0 text-foreground-secondary">
                  <DraftName r={r} />
                  <p className="text-xs">
                    {sentLine(r)}
                  </p>
                  {r.message && <p className="mt-0.5 break-words text-xs text-foreground-muted">{t('drafts.mine.you', { message: r.message })}</p>}
                  {r.response && (
                    <p className="mt-0.5 break-words text-xs text-foreground-muted">
                      {r.decidedByName ?? r.holderName ?? t('drafts.mine.replyFallback')}: “{r.response}”
                    </p>
                  )}
                </div>
                <div className="flex shrink-0 items-center gap-2">
                  <DraftRequestStatusBadge status={r.status} />
                  {r.status === 'pending' && (
                    <button type="button" className={ghost} disabled={busy === r.id} onClick={() => void act(r, 'cancel_request')}>
                      {tk('draftRequest.cancelRequest')}
                    </button>
                  )}
                </div>
              </li>
            ))}
          </ul>
        )}
      </Panel>

      <Panel icon={<FileClock className="h-4 w-4 shrink-0 text-accent-500" />} title={t('drafts.mine.youHold')} tour="drafts.held">
        <DraftsTable key={tableKey} type="" scope="mine" showType onChanged={() => void refresh()} />
      </Panel>
    </div>
  )
}
