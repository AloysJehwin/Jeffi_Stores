'use client'

import { useCallback, useEffect, useState } from 'react'
import { ExternalLink, Star } from 'lucide-react'
import { useTranslations } from 'next-intl'
import { useToast } from '@/contexts/ToastContext'
import { useCanWrite } from '@/contexts/AdminScopesContext'
import { useStoreConfig } from '@/contexts/StoreConfigContext'
import AIEnrichButton from '@/components/admin/AIEnrichButton'
import { Badge, Empty, Section, api, btnGhost, btnPrimary, inputCls, when } from '@/components/admin/channels/ui'
import { CardsLoading } from './loading-parts'
import DirectMessages from './DirectMessages'
import { NETWORK_LABEL } from './shared'

interface Item {
  id: string
  network: string
  kind: 'comment' | 'review'
  author: string | null
  text: string | null
  rating: number | null
  created_at: string | null
  replied_at: string | null
  reply_text: string | null
  reply_by: string | null
  post_caption: string | null
  post_permalink: string | null
}

function Stars({ n }: { n: number }) {
  const t = useTranslations('admin.marketing')
  return (
    <span className="inline-flex" aria-label={t('socialPosts.inbox.stars', { count: n })}>
      {[1, 2, 3, 4, 5].map(i => (
        <Star key={i} className={`w-3.5 h-3.5 ${i <= n ? 'fill-amber-400 text-amber-400' : 'text-foreground-muted'}`} />
      ))}
    </span>
  )
}

export default function Inbox({ reloadKey }: { reloadKey: number }) {
  const t = useTranslations('admin.marketing')
  const timeZone = useStoreConfig().region?.timeZone
  const tc = useTranslations('common')
  const canWrite = useCanWrite('social')
  const { showToast } = useToast()
  const [filter, setFilter] = useState<'open' | 'all'>('open')
  const [items, setItems] = useState<Item[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [replying, setReplying] = useState<string | null>(null)
  const [text, setText] = useState('')
  const [sending, setSending] = useState(false)

  const load = useCallback(async () => {
    setError(null)
    const r = await api<{ items: Item[] }>(`/api/admin/social/inbox?filter=${filter}`)
    if (r.ok) setItems(r.data.items ?? [])
    else setError(r.data.error || t('socialPosts.inbox.loadFailed'))
  }, [filter, t])
  useEffect(() => {
    load()
  }, [load, reloadKey])

  async function send(id: string) {
    setSending(true)
    const r = await api(`/api/admin/social/inbox/${id}`, { method: 'POST', json: { text: text.trim() } })
    setSending(false)
    if (!r.ok) return showToast(r.data.error || t('socialPosts.inbox.replyFailed'), 'error')
    showToast(t('socialPosts.inbox.replySent'), 'success')
    setReplying(null)
    setText('')
    load()
  }

  return (
    <div className="space-y-6 max-md:space-y-4">
    <Section
      title={t('socialPosts.inbox.title')}
      action={
        <div className="flex h-control w-fit gap-0.5 p-0.5 bg-surface border border-border-default rounded-lg">
          {(['open', 'all'] as const).map(f => (
            <button
              key={f}
              type="button"
              onClick={() => setFilter(f)}
              className={`flex items-center px-3 text-xs font-medium rounded-md ${filter === f ? 'bg-accent-500 text-white' : 'text-foreground-muted hover:text-foreground'}`}
            >
              {f === 'open' ? t('socialPosts.inbox.needsReply') : t('socialPosts.inbox.all')}
            </button>
          ))}
        </div>
      }
    >
      {error ? (
        <p className="text-sm text-red-500 [overflow-wrap:anywhere]">{error}</p>
      ) : !items ? (
        <CardsLoading />
      ) : !items.length ? (
        <Empty msg={filter === 'open' ? t('socialPosts.inbox.allReplied') : t('socialPosts.inbox.empty')} />
      ) : (
        <ul className="space-y-2">
          {items.map(it => (
            <li key={it.id} className="rounded-lg border border-border-default p-3 space-y-1.5">
              <div className="flex items-center gap-2 flex-wrap text-sm">
                <Badge tone="blue">{NETWORK_LABEL[it.network] ?? it.network}</Badge>
                {/* i18n-keys: admin.marketing.socialPosts.inbox.kind.* */}
                <Badge>{t.has(`socialPosts.inbox.kind.${it.kind}`) ? t(`socialPosts.inbox.kind.${it.kind}`) : it.kind}</Badge>
                <span className="min-w-0 font-medium [overflow-wrap:anywhere]">{it.author ?? t('socialPosts.inbox.someone')}</span>
                {it.kind === 'review' && it.rating != null && <Stars n={it.rating} />}
                <span className="text-xs text-foreground-muted ms-auto">{when(it.created_at, timeZone)}</span>
              </div>
              {it.text && <p className="text-sm whitespace-pre-line break-words">{it.text}</p>}
              {it.post_caption && (
                <p className="flex min-w-0 items-center gap-1 text-xs text-foreground-muted">
                  <span className="truncate" title={it.post_caption}>{t('socialPosts.inbox.onPost', { caption: it.post_caption })}</span>
                  {it.post_permalink && (
                    <a
                      href={it.post_permalink}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex shrink-0 items-center gap-0.5 text-accent-500 hover:underline"
                    >
                      {t('socialPosts.insights.view')} <ExternalLink className="w-3 h-3" />
                    </a>
                  )}
                </p>
              )}
              {it.replied_at ? (
                <p className="text-xs text-green-700 dark:text-green-400 break-words">
                  {it.reply_by && it.reply_text
                    ? t('socialPosts.inbox.repliedByText', { time: when(it.replied_at, timeZone), name: it.reply_by, text: it.reply_text })
                    : it.reply_by
                      ? t('socialPosts.inbox.repliedBy', { time: when(it.replied_at, timeZone), name: it.reply_by })
                      : it.reply_text
                        ? t('socialPosts.inbox.repliedText', { time: when(it.replied_at, timeZone), text: it.reply_text })
                        : t('socialPosts.inbox.replied', { time: when(it.replied_at, timeZone) })}
                </p>
              ) : canWrite && replying === it.id ? (
                <div className="space-y-2">
                  <AIEnrichButton
                    fieldLabel="Reply"
                    value={text}
                    onChange={setText}
                    scope="social:write"
                    multiline
                    write
                    context={`Public reply from the store to a ${NETWORK_LABEL[it.network] ?? it.network} ${it.kind} by ${it.author ?? 'a customer'}${it.rating != null ? ` (${it.rating} stars)` : ''}: "${(it.text ?? '').slice(0, 600)}"`}
                  >
                    <textarea
                      rows={2}
                      className={`${inputCls} pe-8`}
                      value={text}
                      onChange={e => setText(e.target.value)}
                      placeholder={t('socialPosts.inbox.writeReply')}
                    />
                  </AIEnrichButton>
                  <div className="flex gap-2 justify-end">
                    <button type="button" className={btnGhost} onClick={() => setReplying(null)}>
                      {tc('actions.cancel')}
                    </button>
                    <button
                      type="button"
                      className={btnPrimary}
                      disabled={sending || !text.trim()}
                      onClick={() => send(it.id)}
                    >
                      {sending ? t('socialPosts.inbox.sending') : t('socialPosts.inbox.sendReply')}
                    </button>
                  </div>
                </div>
              ) : (
                canWrite && (
                  <button
                    type="button"
                    className="control-sm border border-border-default text-accent-500 hover:bg-surface-secondary"
                    onClick={() => {
                      setReplying(it.id)
                      setText('')
                    }}
                  >
                    {t('socialPosts.inbox.reply')}
                  </button>
                )
              )}
            </li>
          ))}
        </ul>
      )}
    </Section>
    <DirectMessages reloadKey={reloadKey} />
    </div>
  )
}
