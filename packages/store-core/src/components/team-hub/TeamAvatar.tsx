'use client'

import { Users } from 'lucide-react'
import WaAvatar, { avatarColor } from '@/components/admin/whatsapp/app/avatar'
import type { ChannelRow } from './hooks'

type Size = 'xs' | 'sm' | 'md' | 'lg'
const BOX: Record<Size, string> = { xs: 'h-6 w-6', sm: 'h-8 w-8', md: 'h-11 w-11', lg: 'h-20 w-20' }
const ICON: Record<Size, string> = { xs: 'h-3 w-3', sm: 'h-4 w-4', md: 'h-5 w-5', lg: 'h-9 w-9' }
const DOT: Record<Size, string> = { xs: 'h-2 w-2 border', sm: 'h-2.5 w-2.5 border-2', md: 'h-3.5 w-3.5 border-2', lg: 'h-5 w-5 border-[3px]' }

/** A teammate: initials on their colour, with a green dot while online. */
export function MemberAvatar({ name, id, online, size = 'md' }: { name: string; id: string; online?: boolean; size?: Size }) {
  return (
    <span className="relative inline-flex shrink-0">
      <WaAvatar name={name} colorKey={id} size={size} />
      {online && <span aria-hidden title="Online" className={`absolute bottom-0 right-0 rounded-full border-surface bg-emerald-500 ${DOT[size]}`} />}
    </span>
  )
}

/** A conversation: the other person for a DM, a group mark for a group. */
export function ChannelAvatar({ channel, me, online, size = 'md' }: { channel: Pick<ChannelRow, 'id' | 'kind' | 'name' | 'members'>; me: string; online?: (adminId: string) => boolean; size?: Size }) {
  if (channel.kind === 'group') {
    return (
      <span aria-hidden className={`${BOX[size]} ${avatarColor(channel.id)} inline-flex shrink-0 items-center justify-center rounded-full text-white`}>
        <Users className={ICON[size]} />
      </span>
    )
  }
  const other = channel.members?.find(m => m.adminId !== me)
  return <MemberAvatar name={channel.name} id={other?.adminId ?? channel.id} online={!!other && !!online?.(other.adminId)} size={size} />
}
