'use client'

import { useEffect, useRef, useState } from 'react'
import Link from 'next/link'
import { useTranslations } from 'next-intl'
import { api } from '@/components/admin/kit/core'
import { FormButton, FormField, TextArea } from '@/components/admin/kit/form'
import { useActionToast } from '@/components/admin/kit/toast'
import AdminSelect from '@/components/admin/AdminSelect'
import Popover from '@/components/ui/Popover'
import Toggle from '@/components/ui/Toggle'
import { useCanWrite } from '@/contexts/AdminScopesContext'
import type { DetailSection, SlackChannel, SlackStatus } from '@controller/lib/slack/types'
import { readPage, textOf } from './page-details'
import SlackIcon from './SlackIcon'

const API = '/api/controller/team-hub/slack'
/** Pages that can show a secret: only their link goes along. */
const LINK_ONLY = ['/team/dev-credentials', '/platform-apps', '/providers']

const linesOf = (d: DetailSection[]) =>
  d.flatMap(s => [
    ...(s.heading ? [{ text: s.heading, head: true }] : []),
    ...(s.text ? [{ text: s.text }] : []),
    ...(s.facts ?? []).map(([k, v]) => ({ text: `${k}: ${v}` })),
    ...(s.rows ?? []).map(r => ({ text: r.filter(Boolean).join(' · ') })),
  ]) as { text: string; head?: boolean }[]

/** Send to Slack: the page the member is on, with what it shows, to a channel of the team's own workspace. In the top bar
 *  on every page (`bar`), and beside a detail's own buttons (`page`), where `title` names the record. */
export default function SlackButton({ title, variant = 'page' }: { title?: string; variant?: 'bar' | 'page' }) {
  const t = useTranslations('controller.console.slack')
  const toast = useActionToast()
  const canConnect = useCanWrite('team')
  const canSend = useCanWrite('collab')
  const btn = useRef<HTMLButtonElement>(null)
  const [open, setOpen] = useState(false)
  const [data, setData] = useState<{ status: SlackStatus; channels: SlackChannel[] } | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [page, setPage] = useState<{ title: string; path: string; details: DetailSection[] }>({ title: '', path: '/', details: [] })
  const [channel, setChannel] = useState('')
  const [note, setNote] = useState('')
  const [include, setInclude] = useState(true)
  const [busy, setBusy] = useState(false)

  const toggle = () => {
    if (!open) {
      const shell = document.querySelector('.admin-shell main')
      const main = btn.current?.closest('[data-share-root]') ?? shell
      // A detail page may have only its card's heading.
      const heading = shell?.querySelector('h1') ?? shell?.querySelector('h2')
      const { pathname, search } = window.location
      setPage({
        title: (title || (heading && textOf(heading)) || document.title || pathname).slice(0, 300),
        path: `${pathname}${search}`,
        details: main && !LINK_ONLY.some(p => pathname === p || pathname.startsWith(`${p}/`)) ? readPage(main) : [],
      })
      setError(null)
    }
    setOpen(o => !o)
  }

  // Asked each time it opens: another member may have connected Slack meanwhile.
  useEffect(() => {
    if (!open) return
    let live = true
    void api<{ status: SlackStatus; channels: SlackChannel[] }>(API).then(r => {
      if (!live) return
      if (!r.ok) return setError(r.data.error ?? t('loadFailed'))
      setData(r.data)
      setChannel(c => c || r.data.status.channel?.id || '')
    })
    return () => {
      live = false
    }
  }, [open, t])

  if (!canSend) return null

  const channels = data?.channels ?? []
  const preset = data?.status.channel
  const options = [...(preset && !channels.some(c => c.id === preset.id) ? [{ ...preset, private: false }] : []), ...channels].map(c => ({ value: c.id, label: `#${c.name}` }))
  const lines = linesOf(page.details)

  const send = async () => {
    setBusy(true)
    const r = await api<{ link: string | null }>(API, {
      method: 'POST',
      json: { channelId: channel, title: page.title, path: page.path, ...(note.trim() ? { note: note.trim() } : {}), ...(include && page.details.length ? { details: page.details } : {}) },
    })
    setBusy(false)
    if (!r.ok) return toast.error(r.data.error ?? t('sendFailed'))
    const link = r.data.link
    toast.success(t('sent', { channel: options.find(o => o.value === channel)?.label ?? 'Slack' }), link ? { action: { label: t('openInSlack'), onClick: () => window.open(link, '_blank', 'noopener,noreferrer') } } : undefined)
    setOpen(false)
    setNote('')
  }

  return (
    <>
      <button ref={btn} type="button" title={t('send')} aria-label={t('send')} aria-haspopup="dialog" aria-expanded={open} onClick={toggle} className={
          variant === 'bar'
            ? 'ui-btn inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-white/70 transition-colors hover:bg-white/10 hover:text-white focus:outline-none focus:ring-2 focus:ring-accent-500 max-md:size-control'
            : // On phones the bar's button does it; a detail's own row folds there.
              'control-md control-icon shrink-0 text-foreground-secondary hover:bg-surface-secondary hover:text-foreground max-md:hidden'
        }>
        <SlackIcon />
      </button>
      <Popover
        open={open}
        anchor={btn}
        placement="bottom-end"
        fit
        zIndex={60}
        onDismiss={r => {
          setOpen(false)
          if (r === 'escape') btn.current?.focus()
        }}
        role="dialog"
        aria-label={t('send')}
        className="w-[340px] max-w-[calc(100vw-16px)] space-y-3 overflow-y-auto rounded-xl border border-border-default bg-surface-elevated p-4 shadow-xl"
      >
        <div className="min-w-0">
          <h2 className="text-sm font-semibold text-foreground">{t('send')}</h2>
          <p className="truncate text-xs text-foreground-muted" title={page.title}>{page.title}</p>
        </div>
        {error ? (
          <p role="alert" className="text-sm text-red-600 dark:text-red-400">{error}</p>
        ) : !data ? (
          <p className="text-sm text-foreground-muted">{t('loading')}</p>
        ) : !data.status.connected ? (
          <div className="space-y-2 text-sm text-foreground-secondary">
            <p>{canConnect ? t('notConnected') : t('askAdministrator')}</p>
            {canConnect && (
              <Link href="/team?tab=slack" onClick={() => setOpen(false)} className="inline-block font-medium text-primary-600 hover:underline max-md:relative max-md:hit-44 dark:text-primary-400">
                {t('connect')}
              </Link>
            )}
          </div>
        ) : (
          <>
            <FormField label={t('channel')} htmlFor="slack-channel">
              <AdminSelect id="slack-channel" ariaLabel={t('channel')} value={channel} onChange={setChannel} placeholder={t('chooseChannel')} options={options} />
            </FormField>
            <FormField label={t('note')} htmlFor="slack-note">
              <TextArea id="slack-note" rows={2} maxLength={1000} value={note} onChange={e => setNote(e.target.value)} />
            </FormField>
            {lines.length > 0 && (
              <div className="space-y-2">
                <Toggle size="sm" checked={include} onChange={setInclude} label={t('withDetails')} />
                {include && (
                  <ul aria-label={t('preview')} className="max-h-40 space-y-0.5 overflow-y-auto rounded-lg bg-surface-secondary px-2.5 py-2 text-xs text-foreground-secondary">
                    {lines.map((l, i) => (
                      <li key={i} className={`break-words ${l.head ? 'pt-1 font-semibold text-foreground first:pt-0' : ''}`}>{l.text}</li>
                    ))}
                  </ul>
                )}
              </div>
            )}
            <div className="flex justify-end">
              <FormButton type="button" disabled={!channel} pending={busy} onClick={() => void send()}>
                {t('sendNow')}
              </FormButton>
            </div>
          </>
        )}
      </Popover>
    </>
  )
}
