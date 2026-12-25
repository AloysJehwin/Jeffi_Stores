'use client'

import { useState } from 'react'
import { useTranslations } from 'next-intl'
import { AnimatePresence } from 'motion/react'
import { Inbox, Loader2 } from 'lucide-react'
import { useToast } from '@/contexts/ToastContext'
import { ListBusy } from '@/components/admin/kit/list-busy'
import type { ShowcaseLead } from '@/lib/showcase/store'
import { CountUp, Reveal } from '../../../../_ui/motion'
import LeadCard from './LeadCard'
import Truncate from '../../Truncate'

interface Page {
  leads: ShowcaseLead[]
  total: number
  unread: number
}

/** The Showcase's enquiries: newest first, open ones marked. Handled (read_at) is the owner's own bookkeeping. */
export default function LeadsClient({ initial, pageSize, siteId, tenantSlug }: { initial: Page; pageSize: number; siteId: string; tenantSlug: string }) {
  const t = useTranslations('controller.ecom')
  const { showToast } = useToast()
  const [page, setPage] = useState(initial)
  const [unreadOnly, setUnreadOnly] = useState(false)
  const [busy, setBusy] = useState<string | null>(null)
  // The rows the owner opened or closed; the rest are open until handled.
  const [toggled, setToggled] = useState<Record<string, boolean>>({})
  const api = `/api/ecom/showcase/${siteId}/leads?tenant=${encodeURIComponent(tenantSlug)}`

  async function load(opts: { unread: boolean; offset: number }) {
    // A filter reloads the list in place (dimmed); Show more appends under its own spinner.
    setBusy(opts.offset ? 'load' : 'filter')
    try {
      const res = await fetch(`${api}&offset=${opts.offset}${opts.unread ? '&unread=1' : ''}`)
      const data = await res.json().catch(() => ({}))
      if (!res.ok) return showToast(data.error || t('showcase.leads.loadError'), 'error')
      setPage(p => ({ ...data, leads: opts.offset ? [...p.leads, ...data.leads] : data.leads }))
    } catch {
      showToast(t('domains.networkError'), 'error')
    } finally {
      setBusy(null)
    }
  }

  async function mark(ids: string[] | 'all', read: boolean) {
    setBusy(ids === 'all' ? 'all' : ids[0])
    try {
      const res = await fetch(api, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: read ? 'read' : 'unread', ids }) })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) return showToast(data.error || t('showcase.leads.updateError'), 'error')
      const now = new Date().toISOString()
      setPage(p => {
        const leads = p.leads
          .map(l => (ids === 'all' || ids.includes(l.id) ? { ...l, readAt: read ? (l.readAt ?? now) : null } : l))
          .filter(l => !(unreadOnly && read && l.readAt))
        return { ...p, leads, unread: Math.max(0, p.unread + (read ? -data.changed : data.changed)) }
      })
    } catch {
      showToast(t('domains.networkError'), 'error')
    } finally {
      setBusy(null)
    }
  }

  function filter(unread: boolean) {
    setUnreadOnly(unread)
    load({ unread, offset: 0 })
  }

  const shown = page.leads.length
  const more = shown < (unreadOnly ? page.unread : page.total)

  const summary = [
    { id: 'toAnswer', value: page.unread, tone: 'org-rose org-burgundy-text' },
    { id: 'answered', value: Math.max(0, page.total - page.unread), tone: 'org-sage org-sage-text' },
    { id: 'total', value: page.total, tone: 'org-gold-soft org-gold-text' },
  ]

  return (
    <div className="space-y-4">
      {page.total > 0 && (
        <Reveal>
          {/* i18n-keys: controller.ecom.showcase.leads.summary.* */}
          <dl className="grid grid-cols-3 gap-2 sm:gap-3">
            {summary.map(x => (
              <div key={x.id} className={`flex min-w-0 flex-col-reverse justify-end rounded-[1.5rem] p-3 sm:p-5 ${x.tone}`}>
                <dt className="mt-1 break-words text-xs font-semibold text-foreground-secondary">{t(`showcase.leads.summary.${x.id}`)}</dt>
                <dd className="font-display text-2xl font-black leading-none [overflow-wrap:anywhere] sm:text-4xl">
                  <CountUp value={x.value} />
                </dd>
              </div>
            ))}
          </dl>
        </Reveal>
      )}

      <div className="flex flex-wrap items-center gap-2">
        <div className="inline-flex max-w-full gap-0.5 rounded-full org-sand p-1">
          {([false, true] as const).map(u => (
            <button
              key={String(u)}
              type="button"
              onClick={() => filter(u)}
              disabled={busy === 'load' || busy === 'filter'}
              aria-pressed={unreadOnly === u}
              className={`inline-flex min-w-0 items-center rounded-full px-4 py-1.5 max-md:min-h-control text-sm font-semibold transition-colors max-sm:min-h-11 ${unreadOnly === u ? 'ecom-sel' : 'text-foreground-secondary hover:text-foreground'}`}
            >
              <Truncate>{u ? t('showcase.leads.open', { count: page.unread }) : t('showcase.leads.all', { count: page.total })}</Truncate>
            </button>
          ))}
        </div>
        {page.unread > 0 && (
          <button type="button" onClick={() => mark('all', true)} disabled={!!busy} className="ms-auto inline-flex max-w-full items-center text-sm font-semibold ecom-accent-text hover:underline disabled:opacity-50 max-md:min-h-11">
            <Truncate>{busy === 'all' ? t('showcase.leads.marking') : t('showcase.leads.markAll')}</Truncate>
          </button>
        )}
      </div>

      <ListBusy nav={false} busy={busy === 'filter'}>
        {shown === 0 ? (
          <Reveal>
            <section className="flex flex-col items-center gap-3 rounded-[2rem] border border-border-default bg-surface-elevated px-6 py-14 text-center">
              <span className="ecom-float inline-flex h-14 w-14 items-center justify-center rounded-full org-rose org-burgundy-text">
                <Inbox className="h-7 w-7" />
              </span>
              <p className="text-sm text-foreground-secondary">{unreadOnly ? t('showcase.leads.emptyOpen') : t('showcase.leads.empty')}</p>
              {!unreadOnly && <p className="max-w-md text-sm text-foreground-muted">{t('showcase.home.tips.share.body')}</p>}
            </section>
          </Reveal>
        ) : (
          <ul className="space-y-3">
            <AnimatePresence>
              {page.leads.map((l, i) => {
                const open = toggled[l.id] ?? !l.readAt
                return (
                  <LeadCard
                    key={l.id}
                    lead={l}
                    index={i % pageSize}
                    open={open}
                    busy={!!busy}
                    marking={busy === l.id}
                    onToggle={() => setToggled(m => ({ ...m, [l.id]: !open }))}
                    onMark={() => mark([l.id], !l.readAt)}
                  />
                )
              })}
            </AnimatePresence>
          </ul>
        )}
      </ListBusy>

      {more && (
        <div className="flex justify-center">
          <button
            type="button"
            onClick={() => load({ unread: unreadOnly, offset: shown })}
            disabled={busy === 'load' || busy === 'filter'}
            className="inline-flex max-w-full items-center gap-1.5 rounded-full border border-border-default px-5 py-2 max-md:min-h-control text-sm font-semibold text-foreground hover:bg-surface-secondary disabled:opacity-50 max-sm:min-h-11"
          >
            {busy === 'load' && <Loader2 className="h-4 w-4 shrink-0 animate-spin" />} <Truncate>{t('showcase.leads.showMore', { count: Math.min(pageSize, (unreadOnly ? page.unread : page.total) - shown) })}</Truncate>
          </button>
        </div>
      )}
    </div>
  )
}
