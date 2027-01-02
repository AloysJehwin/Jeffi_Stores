'use client'

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { api, useActionToast } from '@/components/admin/kit'
import { OlderHistory } from '@/components/chat/OlderHistory'
import { useOlderHistory } from '@/components/chat/useOlderHistory'
import { historyParams } from '@/lib/shared/chat-history'
import Composer from './Composer'
import DropZone from './DropZone'
import MessageBubble, { afterClear, emptied, mergeById, type ThreadMessage } from './MessageBubble'
import PaneHeader from './PaneHeader'
import type { MemberLite, TeamBase } from './shared'
import { MessageRowsSkeleton } from './TeamHubSkeletons'

export interface ThreadPanelProps extends TeamBase {
  channelId: string
  root: ThreadMessage
  me: string
  members: MemberLite[]
  onClose: () => void
}

const threadUrl = (base: string, root: string, cursor: string | null) => `${base}/messages?thread=${root}&${historyParams(cursor)}`

/** Replies to one message, beside the conversation, with their own composer. */
export default function ThreadPanel({ apiBase, events, channelId, root: rootIn, me, members, onClose }: ThreadPanelProps) {
  const toast = useActionToast()
  const [root, setRoot] = useState(rootIn)
  const [replies, setReplies] = useState<ThreadMessage[]>([])
  const [more, setMore] = useState(false)
  const [loaded, setLoaded] = useState(false)
  const [incoming, setIncoming] = useState<{ files: File[] } | null>(null)
  const box = useRef<HTMLDivElement>(null)
  const held = useRef(replies)
  held.current = replies
  const rootId = useRef(rootIn.id)
  rootId.current = rootIn.id
  const base = `${apiBase}/channels/${channelId}`

  // The newest replies; a reconnect that reaches what is held keeps the older pages already loaded.
  const load = useCallback(async () => {
    try {
      const r = await api<{ messages: ThreadMessage[]; hasMore: boolean }>(threadUrl(base, rootIn.id, null))
      if (!r.ok) return
      const page = r.data.messages.filter(x => x.id !== rootIn.id)
      const joins = page.some(x => held.current.some(y => y.id === x.id))
      setReplies(list => (joins ? mergeById(list, page) : page))
      if (!joins) setMore(r.data.hasMore)
    } finally {
      setLoaded(true)
    }
  }, [base, rootIn.id])

  const loadOlder = useCallback(async () => {
    const first = held.current[0]
    if (!first) return false
    const r = await api<{ messages: ThreadMessage[]; hasMore: boolean }>(threadUrl(base, rootIn.id, first.id))
    if (rootId.current !== rootIn.id) return false
    if (!r.ok) throw new Error(r.data.error ?? 'Could not load replies')
    const page = r.data.messages.filter(x => x.id !== rootIn.id)
    setReplies(list => mergeById(page, list))
    setMore(r.data.hasMore)
    return page.length > 0
  }, [base, rootIn.id])
  const history = useOlderHistory({ scrollRef: box, firstKey: replies[0]?.id ?? null, hasMore: more, loadOlder, enabled: loaded, resetKey: rootIn.id })

  // Open on the newest reply and follow new ones while at the bottom (or when they are mine).
  const newest = replies.at(-1)
  useLayoutEffect(() => {
    if (loaded && (history.atBottom || newest?.authorId === me)) history.toBottom()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [newest?.id, loaded])

  useEffect(() => {
    setRoot(rootIn)
    setLoaded(false)
    setReplies([])
    setMore(false)
    held.current = []
    void load()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rootIn.id])

  useEffect(
    () =>
      events(
        f => {
          if (f.channelId !== channelId) return
          const patch = (fn: (x: ThreadMessage) => ThreadMessage) => {
            setReplies(list => list.map(fn))
            setRoot(fn)
          }
          if (f.type === 'message' && f.message?.threadRootId === rootIn.id) setReplies(list => mergeById(list, [f.message]))
          else if (f.type === 'message_edited') patch(x => (x.id === f.message.id ? { ...x, ...f.message } : x))
          else if (f.type === 'message_deleted') patch(x => (x.id === f.messageId ? { ...x, body: '', attachments: [], records: [], deletedAt: new Date().toISOString() } : x))
          else if (f.type === 'cleared') {
            setReplies(list => afterClear(list, f.authorId))
            setRoot(x => afterClear([x], f.authorId)[0] ?? emptied(x))
          } else if (f.type === 'reaction') patch(x => (x.id === f.messageId ? { ...x, reactions: f.reactions } : x))
        },
        s => s === 'open' && void load()
      ),
    [events, channelId, rootIn.id, load]
  )

  const react = async (id: string, emoji: string) => {
    const r = await api(`${apiBase}/messages/${id}/reactions`, { method: 'POST', json: { emoji } })
    if (!r.ok) toast.error(r.data.error ?? 'Could not react')
  }
  const edit = async (id: string, body: string) => {
    const r = await api(`${apiBase}/messages/${id}`, { method: 'PATCH', json: { body } })
    if (!r.ok) toast.error(r.data.error ?? 'Could not save')
    return r.ok
  }
  const remove = async (id: string) => {
    const r = await api(`${apiBase}/messages/${id}`, { method: 'DELETE' })
    if (!r.ok) toast.error(r.data.error ?? 'Could not delete')
  }

  // Older pages not loaded yet: the root's own count covers them.
  const count = more ? Math.max(root.replyCount ?? 0, replies.length) : replies.length

  return (
    <DropZone className="h-full min-h-0" onFiles={files => setIncoming({ files })}>
    <div className="flex h-full min-h-0 flex-col bg-surface">
      <PaneHeader title="Thread" subtitle={`On ${root.authorName}'s message`} onClose={onClose} closeLabel="Close thread" />
      <div ref={box} data-chat-log="" className="min-h-0 flex-1 overflow-y-auto bg-surface-secondary px-3 pb-3 pt-1">
        <MessageBubble m={root} me={me} members={members} first showName onReact={(id, e) => void react(id, e)} onEdit={edit} onDelete={id => void remove(id)} />
        <div className="my-3 flex items-center gap-2 text-[11px] font-medium text-foreground-muted">
          <span>{count ? `${count} ${count === 1 ? 'reply' : 'replies'}` : 'No replies yet'}</span>
          <span className="h-px flex-1 bg-border-default" />
        </div>
        {loaded && <OlderHistory {...history} hasMore={more} />}
        {!loaded && <MessageRowsSkeleton rows={2} />}
        {replies.map((m, i) => (
          <MessageBubble key={m.id} m={m} me={me} members={members} first={replies[i - 1]?.authorId !== m.authorId} showName={replies[i - 1]?.authorId !== m.authorId} onReact={(id, e) => void react(id, e)} onEdit={edit} onDelete={id => void remove(id)} />
        ))}
      </div>
      <Composer apiBase={apiBase} channelId={channelId} members={members.filter(x => x.adminId !== me)} threadRootId={rootIn.id} placeholder="Reply in thread" incoming={incoming} onPosted={m => m && setReplies(r => mergeById(r, [m]))} />
    </div>
    </DropZone>
  )
}
