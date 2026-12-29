import { describe, it, expect, vi, afterEach } from 'vitest'
import { render, screen, fireEvent, cleanup } from '@testing-library/react'
afterEach(() => cleanup())

import MessageBubble, { mergeById } from '@/components/team-hub/MessageBubble'
import PaneHeader from '@/components/team-hub/PaneHeader'
import { ChannelAvatar, MemberAvatar } from '@/components/team-hub/TeamAvatar'
import { day, meetingDay, seenLabel } from '@/components/team-hub/shared'
import { TeamFeaturesContext, ALL_FEATURES } from '@/components/team-hub/hooks'

const msg = (over: any = {}) => ({ id: 'm1', channelId: 'c1', authorId: 'a2', authorName: 'Asha Rao', body: 'see https://x.co/a and ping @Dev Kumar', threadRootId: null, attachments: [], reactions: {}, editedAt: null, deletedAt: null, createdAt: '2026-12-12T10:00:00Z', replyCount: 0, ...over })
const bubble = (over: any = {}, props: any = {}) => render(<MessageBubble m={msg(over)} me="me" members={[{ adminId: 'a3', name: 'Dev Kumar' }]} first showName onReact={vi.fn()} {...props} />)

describe('MessageBubble', () => {
  it('links URLs, highlights known mentions and names the author', () => {
    bubble()
    expect(screen.getByRole('link', { name: 'https://x.co/a' }).getAttribute('href')).toBe('https://x.co/a')
    expect(screen.getByText('@Dev Kumar')).toBeTruthy()
    expect(screen.getByText('Asha Rao')).toBeTruthy()
  })

  it('hides the author on own messages and shows edited', () => {
    bubble({ authorId: 'me', editedAt: 't' }, { onEdit: vi.fn(), onDelete: vi.fn() })
    expect(screen.queryByText('Asha Rao')).toBeNull()
    expect(screen.getByText('edited')).toBeTruthy()
    fireEvent.click(screen.getByLabelText('More'))
    expect(screen.getByLabelText('Edit message')).toBeTruthy()
    expect(screen.getByLabelText('Delete message')).toBeTruthy()
  })

  it('shows images and files, and a deleted placeholder', () => {
    const { unmount } = bubble({ body: '', attachments: [{ url: '/a.png', name: 'a.png', type: 'image/png', size: 10 }, { url: '/b.pdf', name: 'b.pdf', type: 'application/pdf', size: 2048 }] })
    expect(screen.getByAltText('a.png')).toBeTruthy()
    expect(screen.getByText('b.pdf')).toBeTruthy()
    unmount()
    bubble({ deletedAt: 't' })
    expect(screen.getByText('This message was deleted')).toBeTruthy()
    expect(screen.queryByLabelText(/^React /)).toBeNull()
  })

  it('reacts from a chip and opens the thread from the reply count', () => {
    const onReact = vi.fn()
    const onThread = vi.fn()
    bubble({ reactions: { ok: ['me', 'a2'] }, replyCount: 2 }, { onReact, onThread })
    fireEvent.click(screen.getByLabelText('ok 2'))
    expect(onReact).toHaveBeenCalledWith('m1', 'ok')
    fireEvent.click(screen.getByText('2 replies'))
    expect(onThread).toHaveBeenCalled()
  })

  it('cancels an edit with Escape', () => {
    bubble({ authorId: 'me' }, { onEdit: vi.fn(async () => true) })
    fireEvent.click(screen.getByLabelText('More'))
    fireEvent.click(screen.getByLabelText('Edit message'))
    fireEvent.keyDown(screen.getByLabelText('Edit message', { selector: 'input' }), { key: 'Escape' })
    expect(screen.queryByLabelText('Edit message', { selector: 'input' })).toBeNull()
  })

  it('merges by id in time order', () => {
    const a = msg({ id: 'a', createdAt: '2026-12-12T10:01:00Z' })
    const b = msg({ id: 'b', createdAt: '2026-12-12T10:00:00Z' })
    expect(mergeById([a], [b, { ...a, body: 'new' }]).map(x => x.id + x.body.slice(0, 3))).toEqual(['bsee', 'anew'])
  })
})

describe('PaneHeader', () => {
  it('offers back and close', () => {
    const onBack = vi.fn()
    const onClose = vi.fn()
    render(<PaneHeader title="Thread" subtitle="On Asha's message" onBack={onBack} onClose={onClose} closeLabel="Close thread" />)
    fireEvent.click(screen.getByLabelText('Back'))
    fireEvent.click(screen.getByLabelText('Close thread'))
    expect(onBack).toHaveBeenCalled()
    expect(onClose).toHaveBeenCalled()
    expect(screen.getByRole('heading', { name: 'Thread' })).toBeTruthy()
  })
})

describe('TeamAvatar', () => {
  it('marks online teammates and shows a group mark', () => {
    const { container, rerender } = render(<MemberAvatar name="Asha Rao" id="a2" online />)
    expect(container.querySelector('[title="Online"]')).toBeTruthy()
    rerender(<ChannelAvatar channel={{ id: 'g', kind: 'group', name: 'Ops', members: [] }} me="me" />)
    expect(container.querySelector('svg')).toBeTruthy()
    rerender(<ChannelAvatar channel={{ id: 'd', kind: 'dm', name: 'Asha Rao', members: [{ adminId: 'me', name: 'Me' }, { adminId: 'a2', name: 'Asha Rao' }] }} me="me" online={id => id === 'a2'} />)
    expect(container.querySelector('[title="Online"]')).toBeTruthy()
  })
})

describe('shared labels', () => {
  it('reads presence and meeting days', () => {
    expect(seenLabel({ online: true })).toBe('Online')
    expect(seenLabel({ online: false, lastSeenAt: null })).toBe('Offline')
    const now = new Date('2026-12-13T06:00:00Z')
    expect(meetingDay('2026-12-13T09:00:00Z', now)).toBe('Today')
    expect(meetingDay('2026-12-14T09:00:00Z', now)).toBe('Tomorrow')
    expect(meetingDay('2026-12-12T09:00:00Z', now)).toBe('Yesterday')
    expect(meetingDay('2026-12-16T09:00:00Z', now)).toBe('Wednesday')
  })

  it('reads days on the zone it is given, India when none (the controller)', () => {
    // 04:00 on the 14th in India, 23:30 on the 13th in Berlin.
    const now = new Date('2026-12-13T22:30:00Z')
    expect(meetingDay('2026-12-14T08:00:00Z', now)).toBe('Today')
    expect(meetingDay('2026-12-14T08:00:00Z', now, 'Europe/Berlin')).toBe('Tomorrow')
    expect(day('2026-12-13T22:30:00Z')).toBe('14 Dec')
    expect(day('2026-12-13T22:30:00Z', 'Europe/Berlin')).toBe('13 Dec')
    expect(day('2026-12-28', 'America/New_York')).toBe('28 Dec')
    vi.useFakeTimers()
    vi.setSystemTime(now)
    try {
      expect(seenLabel({ lastSeenAt: '2026-12-13T21:00:00Z' })).toMatch(/^Last seen today at 2:30/)
      expect(seenLabel({ lastSeenAt: '2026-12-13T21:00:00Z' }, 'Europe/Berlin')).toMatch(/^Last seen today at 10:00/)
      expect(seenLabel({ lastSeenAt: '2026-12-13T17:00:00Z' })).toBe('Last seen yesterday')
    } finally {
      vi.useRealTimers()
    }
  })
})

describe('MessageBubble: sharing, pins and records', () => {
  const more = () => fireEvent.click(screen.getByLabelText('More'))

  it('labels a forwarded message and marks a pinned one', () => {
    bubble({ forwarded: { authorName: 'Dev Kumar' }, pinnedAt: '2026-12-12T11:00:00Z' })
    expect(screen.getByText(/^Forwarded/)).toBeTruthy()
    expect(screen.getByText('from Dev Kumar')).toBeTruthy()
    expect(screen.getByLabelText('Pinned')).toBeTruthy()
  })

  it('holds pin, forward and make task in the More menu and calls the handlers', () => {
    const onPin = vi.fn()
    const onForward = vi.fn()
    const onTask = vi.fn()
    bubble({}, { onPin, onForward, onTask })
    expect(screen.queryByRole('menu')).toBeNull()
    more()
    fireEvent.click(screen.getByRole('menuitem', { name: 'Pin message' }))
    expect(onPin).toHaveBeenCalledWith(expect.objectContaining({ id: 'm1' }), true)
    more()
    fireEvent.click(screen.getByRole('menuitem', { name: 'Forward message' }))
    expect(onForward).toHaveBeenCalled()
    more()
    fireEvent.click(screen.getByRole('menuitem', { name: 'Make task' }))
    expect(onTask).toHaveBeenCalled()
  })

  it('offers Unpin on a pinned message and closes the menu with Escape', () => {
    bubble({ pinnedAt: 't' }, { onPin: vi.fn() })
    more()
    expect(screen.getByRole('menuitem', { name: 'Unpin message' })).toBeTruthy()
    fireEvent.keyDown(screen.getByRole('menu'), { key: 'Escape' })
    expect(screen.queryByRole('menu')).toBeNull()
  })

  it('leaves out what the host switched off, and the whole menu when nothing is left', () => {
    render(
      <TeamFeaturesContext.Provider value={{ ...ALL_FEATURES, pins: false, forward: false, tasks: false, records: false }}>
        <MessageBubble m={msg({ records: [{ kind: 'order', id: 'o1' }] }) as any} me="me" members={[]} first showName onReact={vi.fn()} onPin={vi.fn()} onForward={vi.fn()} onTask={vi.fn()} />
      </TeamFeaturesContext.Provider>
    )
    expect(screen.queryByLabelText('More')).toBeNull()
    expect(screen.queryByLabelText('Loading order')).toBeNull()
  })

  it('shows a card slot for each shared record', () => {
    bubble({ records: [{ kind: 'order', id: 'o1' }, { kind: 'customer', id: 'c1' }] })
    expect(screen.getByLabelText('Loading order')).toBeTruthy()
    expect(screen.getByLabelText('Loading customer')).toBeTruthy()
  })
})
