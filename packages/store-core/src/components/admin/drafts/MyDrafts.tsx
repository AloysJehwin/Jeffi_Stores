'use client'

import { useCallback, useEffect, useState, type ReactNode } from 'react'
import Link from 'next/link'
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
  if (!r.ok) throw new Error('Could not load requests')
  const data = await r.json()
  return Array.isArray(data.items) ? data.items : []
}

function Panel({ icon, title, count, children }: { icon: ReactNode; title: string; count?: number; children: ReactNode }) {
  return (
    <section className="space-y-3 rounded-xl border border-border-default bg-surface-elevated p-4 sm:p-5">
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
  const name = (
    <>
      <span className="font-medium text-foreground">{r.label ?? r.typeLabel ?? 'Draft'}</span>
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
  const toast = useActionToast()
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
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not load requests')
    }
  }, [])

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
        toast.error(res.error ?? 'Could not update the request')
        void refresh()
        return false
      }
      toast.success(action === 'approve' ? `Draft handed to ${r.requesterName ?? 'them'}` : action === 'decline' ? 'Request declined' : 'Request withdrawn')
      await refresh()
      if (action === 'approve') setTableKey(k => k + 1)
      return true
    } finally {
      setBusy(null)
    }
  }

  const pendingSent = (sent ?? []).filter(r => r.status === 'pending')
  const pastSent = (sent ?? []).filter(r => r.status !== 'pending').slice(0, 20)

  return (
    <div className="space-y-4">
      {error && <p className="rounded-lg border border-red-500/30 bg-red-500/5 px-3 py-2 text-sm text-red-600 dark:text-red-400">{error}</p>}

      <Panel icon={<Inbox className="h-4 w-4 shrink-0 text-accent-500" />} title="Asked of you" count={received?.length}>
        {received == null ? (
          <p className="text-sm text-foreground-muted">Loading…</p>
        ) : received.length === 0 ? (
          <p className="text-sm text-foreground-muted">No one is waiting on a draft you hold.</p>
        ) : (
          <ul>
            {received.map(r => (
              <li key={r.id} className={rowCls}>
                <div className="min-w-0 text-foreground-secondary">
                  <DraftName r={r} />
                  <p className="text-xs">
                    <span className="font-medium text-foreground">{r.requesterName ?? 'An admin'}</span> asked {timeAgo(r.createdAt)} · {expiresIn(r.expiresAt)}
                  </p>
                  {r.message && <p className="mt-0.5 break-words text-xs text-foreground-muted">“{r.message}”</p>}
                </div>
                <div className="flex shrink-0 items-center gap-2">
                  <button type="button" className={accent} disabled={busy === r.id} onClick={() => void act(r, 'approve')} title="Saves your open changes, then hands the draft over">
                    Approve
                  </button>
                  <NoteDropdown label="Decline" title={`Decline ${r.requesterName ?? 'this request'}`} placeholder="Reply (optional)" size="sm" disabled={busy === r.id} onSubmit={note => act(r, 'decline', note)} />
                </div>
              </li>
            ))}
          </ul>
        )}
      </Panel>

      <Panel icon={<Send className="h-4 w-4 shrink-0 text-accent-500" />} title="Your requests" count={pendingSent.length}>
        {sent == null ? (
          <p className="text-sm text-foreground-muted">Loading…</p>
        ) : sent.length === 0 ? (
          <p className="text-sm text-foreground-muted">You have not asked for a draft. Use Request access on a draft someone else is editing.</p>
        ) : (
          <ul>
            {[...pendingSent, ...pastSent].map(r => (
              <li key={r.id} className={rowCls}>
                <div className="min-w-0 text-foreground-secondary">
                  <DraftName r={r} />
                  <p className="text-xs">
                    Asked <span className="font-medium text-foreground">{r.holderName ?? 'the holder'}</span> {timeAgo(r.createdAt)}
                    {r.status === 'pending' ? ` · ${expiresIn(r.expiresAt)}` : r.decidedAt ? ` · answered ${timeAgo(r.decidedAt)}` : ''}
                  </p>
                  {r.message && <p className="mt-0.5 break-words text-xs text-foreground-muted">You: “{r.message}”</p>}
                  {r.response && (
                    <p className="mt-0.5 break-words text-xs text-foreground-muted">
                      {r.decidedByName ?? r.holderName ?? 'Reply'}: “{r.response}”
                    </p>
                  )}
                </div>
                <div className="flex shrink-0 items-center gap-2">
                  <DraftRequestStatusBadge status={r.status} />
                  {r.status === 'pending' && (
                    <button type="button" className={ghost} disabled={busy === r.id} onClick={() => void act(r, 'cancel_request')}>
                      Cancel request
                    </button>
                  )}
                </div>
              </li>
            ))}
          </ul>
        )}
      </Panel>

      <Panel icon={<FileClock className="h-4 w-4 shrink-0 text-accent-500" />} title="Drafts you hold">
        <DraftsTable key={tableKey} type="" scope="mine" showType onChanged={() => void refresh()} />
      </Panel>
    </div>
  )
}
