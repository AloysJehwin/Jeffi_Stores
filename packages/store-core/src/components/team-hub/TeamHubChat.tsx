'use client'

import { useEffect, useState } from 'react'
import { api } from '@/components/admin/kit'
import ChannelList from './ChannelList'
import MessageThread from './MessageThread'
import type { MemberLite, TeamBase } from './shared'

export interface TeamHubChatProps extends TeamBase {
  /** Channel to open first (a deep link). */
  initialChannelId?: string | null
  onChannelChange?: (channelId: string | null) => void
}

// The Chat tab: conversations on the left, the open one beside it.
export default function TeamHubChat({ apiBase, events, initialChannelId = null, onChannelChange }: TeamHubChatProps) {
  const [active, setActive] = useState<string | null>(initialChannelId)
  const [members, setMembers] = useState<MemberLite[]>([])
  const [me, setMe] = useState('')
  const [title, setTitle] = useState('')

  useEffect(() => {
    void api<{ members: MemberLite[]; me: string }>(`${apiBase}/members`).then(r => {
      if (!r.ok) return
      setMembers(r.data.members)
      setMe(r.data.me)
    })
  }, [apiBase])

  useEffect(() => {
    if (!active) return setTitle('')
    void api<{ channel: { name: string } }>(`${apiBase}/channels/${active}`).then(r => r.ok && setTitle(r.data.channel.name))
  }, [active, apiBase])

  const pick = (id: string | null) => {
    setActive(id)
    onChannelChange?.(id)
  }

  return (
    <div className="grid gap-3 md:grid-cols-[18rem_1fr]">
      <ChannelList apiBase={apiBase} events={events} activeId={active} onSelect={pick} />
      {active ? (
        <MessageThread apiBase={apiBase} events={events} channelId={active} me={me} members={members} title={title} />
      ) : (
        <p className="rounded-lg border border-dashed border-border-default p-8 text-center text-sm text-foreground-muted">Pick a conversation, or start a new one.</p>
      )}
    </div>
  )
}
