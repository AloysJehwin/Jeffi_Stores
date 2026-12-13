import { describe, it, expect, vi, afterEach } from 'vitest'
import { render, screen, fireEvent, cleanup } from '@testing-library/react'
afterEach(() => cleanup())

import MessageBubble, { mergeById } from '@/components/team-hub/MessageBubble'
import PaneHeader from '@/components/team-hub/PaneHeader'
import { ChannelAvatar, MemberAvatar } from '@/components/team-hub/TeamAvatar'
import { meetingDay, seenLabel } from '@/components/team-hub/shared'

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
    expect(screen.getByLabelText('Edit message')).toBeTruthy()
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
})
