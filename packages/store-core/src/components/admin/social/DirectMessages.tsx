'use client'

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { useTranslations } from 'next-intl'
import { useToast } from '@/contexts/ToastContext'
import { useCanWrite } from '@/contexts/AdminScopesContext'
import { useStoreConfig } from '@/contexts/StoreConfigContext'
import { Badge, Empty, Section, api, btnGhost, btnPrimary, inputCls, when } from '@/components/admin/channels/ui'
import AIEnrichButton from '@/components/admin/AIEnrichButton'
import { CardsLoading } from './loading-parts'
import { OlderHistory } from '@/components/chat/OlderHistory'
import { useOlderHistory } from '@/components/chat/useOlderHistory'
import { historyParams, prependOlder } from '@/lib/shared/chat-history'

interface Message {
  id: string
  text: string | null
  fromName: string | null
  mine: boolean
  createdAt: string | null
  hasAttachment: boolean
}
interface Thread {
  id: string
  withName: string | null
  updatedAt: string | null
  lastText: string | null
  windowOpen: boolean
  windowClosesAt: string | null
  messages?: Message[]
  hasMore?: boolean
  nextCursor?: string | null
}
interface Overview {
  state: 'ready' | 'not_connected' | 'reconnect'
  threads: Thread[]
  error?: string
}

// The API's error text for a missing permission.
const RECONNECT = 'Reconnect Facebook in Accounts to allow Instagram messages'

const lastCustomerText = (th: Thread) => [...(th.messages ?? [])].reverse().find(m => !m.mine && m.text)?.text ?? ''

export default function DirectMessages({ reloadKey }: { reloadKey: number }) {
  const t = useTranslations('admin.marketing')
  const timeZone = useStoreConfig().region?.timeZone
  const tc = useTranslations('common')
  const canWrite = useCanWrite('social')
  const { showToast } = useToast()
  const [data, setData] = useState<Overview | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [openId, setOpenId] = useState<string | null>(null)
  const [thread, setThread] = useState<Thread | null>(null)
  const [text, setText] = useState('')
  const [sending, setSending] = useState(false)
  const listRef = useRef<HTMLUListElement>(null)

  const load = useCallback(async () => {
    setError(null)
    const r = await api<Overview>('/api/admin/social/messages')
    if (r.ok) setData(r.data)
    else if (r.data.error === RECONNECT) setData({ state: 'reconnect', threads: [] })
    else setError(r.data.error || t('socialPosts.messages.loadFailed'))
  }, [t])
  useEffect(() => {
    load()
  }, [load, reloadKey])

  const open = useCallback(async (id: string) => {
    setOpenId(id)
    setThread(null)
    setText('')
    const r = await api<{ thread: Thread }>(`/api/admin/social/messages?thread=${encodeURIComponent(id)}`)
    if (r.ok) setThread(r.data.thread)
    else setError(r.data.error || t('socialPosts.messages.openFailed'))
  }, [t])

  // Older messages on scroll up, by Meta's cursor.
  const loadOlder = useCallback(async () => {
    if (!thread?.nextCursor) return false
    const r = await api<{ messages: Message[]; hasMore: boolean; nextCursor: string | null }>(`/api/admin/social/messages?thread=${encodeURIComponent(thread.id)}&${historyParams(thread.nextCursor)}`)
    if (!r.ok) throw new Error(r.data.error || 'failed')
    const older = r.data.messages ?? []
    setThread(prev => (prev && prev.id === thread.id ? { ...prev, messages: prependOlder(prev.messages ?? [], older, m => m.id), hasMore: r.data.hasMore, nextCursor: r.data.nextCursor } : prev))
    return older.length > 0
  }, [thread])
  const history = useOlderHistory({ scrollRef: listRef, firstKey: thread?.messages?.[0]?.id ?? null, hasMore: !!thread?.hasMore, loadOlder, enabled: !!thread, resetKey: openId })
  // A conversation opens on its newest message.
  const lastId = thread?.messages?.[thread.messages.length - 1]?.id
  useLayoutEffect(() => {
    if (listRef.current) listRef.current.scrollTop = listRef.current.scrollHeight
  }, [thread?.id, lastId])

  async function send() {
    if (!openId) return
    setSending(true)
    const r = await api('/api/admin/social/messages', { method: 'POST', json: { threadId: openId, text: text.trim() } })
    setSending(false)
    if (!r.ok) return showToast(r.data.error || t('socialPosts.messages.sendFailed'), 'error')
    showToast(t('socialPosts.messages.sent'), 'success')
    setText('')
    open(openId)
    load()
  }

  return (
    <Section title={t('socialPosts.messages.title')}>
      {error ? (
        <p className="text-sm text-red-500 [overflow-wrap:anywhere]">{error}</p>
      ) : !data ? (
        <CardsLoading />
      ) : data.state === 'not_connected' ? (
        <Empty msg={t('socialPosts.messages.notConnected')} />
      ) : data.state === 'reconnect' ? (
        <Empty msg={t('socialPosts.messages.reconnect')} />
      ) : data.error ? (
        <p className="text-sm text-red-500 [overflow-wrap:anywhere]">{data.error}</p>
      ) : !data.threads.length ? (
        <Empty msg={t('socialPosts.messages.empty')} />
      ) : (
        <ul className="space-y-2">
          {data.threads.map(th => (
            <li key={th.id} className="rounded-lg border border-border-default p-3 space-y-2">
              <button type="button" className="w-full text-start space-y-1" onClick={() => (openId === th.id ? setOpenId(null) : open(th.id))}>
                <div className="flex items-center gap-2 flex-wrap text-sm">
                  <span className="min-w-0 font-medium [overflow-wrap:anywhere]">{th.withName ?? t('socialPosts.inbox.someone')}</span>
                  {!th.windowOpen && <Badge>{t('socialPosts.messages.windowClosed')}</Badge>}
                  <span className="text-xs text-foreground-muted ms-auto">{when(th.updatedAt, timeZone)}</span>
                </div>
                {th.lastText && <p className="text-sm text-foreground-muted truncate" title={th.lastText}>{th.lastText}</p>}
              </button>
              {openId === th.id &&
                (!thread ? (
                  <CardsLoading />
                ) : (
                  <div className="space-y-2">
                    <ul ref={listRef} className="space-y-1.5 max-h-80 overflow-y-auto">
                      {(thread.hasMore || history.loading) && (
                        <li>
                          <OlderHistory {...history} hasMore={!!thread.hasMore} />
                        </li>
                      )}
                      {(thread.messages ?? []).map(m => (
                        <li key={m.id} data-history-key={m.id} className={`flex ${m.mine ? 'justify-end' : 'justify-start'}`}>
                          <div className={`max-w-[85%] rounded-lg px-3 py-1.5 text-sm ${m.mine ? 'bg-accent-500 text-white' : 'bg-surface-secondary'}`}>
                            <p className="whitespace-pre-line break-words">{m.text ?? (m.hasAttachment ? t('socialPosts.messages.attachment') : '')}</p>
                            <p className={`text-[11px] ${m.mine ? 'text-white/80' : 'text-foreground-muted'}`}>{when(m.createdAt, timeZone)}</p>
                          </div>
                        </li>
                      ))}
                    </ul>
                    {!thread.windowOpen ? (
                      <p className="text-xs text-foreground-muted">
                        {t('socialPosts.messages.outsideWindow')}
                      </p>
                    ) : (
                      canWrite && (
                        <div className="space-y-2">
                          <AIEnrichButton
                            fieldLabel="Direct message reply"
                            value={text}
                            onChange={setText}
                            scope="social:write"
                            format="plain"
                            maxLength={1000}
                            write
                            multiline
                            context={`A reply from the store to a customer in an Instagram or Facebook direct message; short, friendly, plain text.${lastCustomerText(thread) ? ` The customer wrote: "${lastCustomerText(thread).slice(0, 600)}"` : ''}`}
                          >
                            <textarea
                              rows={2}
                              maxLength={1000}
                              className={`${inputCls} pe-9`}
                              value={text}
                              onChange={e => setText(e.target.value)}
                              placeholder={t('socialPosts.messages.write')}
                            />
                          </AIEnrichButton>
                          <div className="flex gap-2 justify-end">
                            <button type="button" className={btnGhost} onClick={() => setOpenId(null)}>
                              {tc('actions.close')}
                            </button>
                            <button type="button" className={btnPrimary} disabled={sending || !text.trim()} onClick={send}>
                              {sending ? t('socialPosts.inbox.sending') : t('socialPosts.messages.send')}
                            </button>
                          </div>
                        </div>
                      )
                    )}
                  </div>
                ))}
            </li>
          ))}
        </ul>
      )}
    </Section>
  )
}
