import { describe, it, expect, vi, afterEach } from 'vitest'
import { render, screen, fireEvent, cleanup, createEvent } from '@testing-library/react'
afterEach(() => cleanup())

import AudioPlayer from '@/components/team-hub/AudioPlayer'
import DropZone from '@/components/team-hub/DropZone'
import FileCard, { middleTruncate } from '@/components/team-hub/FileCard'
import MediaViewer from '@/components/team-hub/MediaViewer'
import MessageAttachments from '@/components/team-hub/MessageAttachments'
import PendingTray from '@/components/team-hub/PendingTray'
import { kindOfFile, precheck, clockTime, toInput } from '@/components/team-hub/upload'

const img = (n: number) => ({ key: `k${n}`, url: `/i${n}.png`, name: `i${n}.png`, type: 'image/png', size: 10, kind: 'image' as const })
const vid = { key: 'v', url: '/v.mp4', name: 'v.mp4', type: 'video/mp4', size: 10, kind: 'video' as const, duration: 65 }

describe('MessageAttachments', () => {
  it('shows one image large and opens the viewer', () => {
    render(<MessageAttachments attachments={[img(1)]} />)
    fireEvent.click(screen.getByRole('button', { name: 'Open i1.png' }))
    expect(screen.getByRole('dialog', { name: 'Media viewer' })).toBeTruthy()
    expect(screen.getByText('1 of 1')).toBeTruthy()
  })

  it('plays a single video inline with controls', () => {
    const { container } = render(<MessageAttachments attachments={[vid]} />)
    expect(container.querySelector('video[controls]')).toBeTruthy()
  })

  it('lays out 2, 3 and 4+ as a grid with a +N tile', () => {
    const { container, rerender } = render(<MessageAttachments attachments={[img(1), img(2)]} />)
    expect(container.querySelectorAll('button')).toHaveLength(2)
    rerender(<MessageAttachments attachments={[img(1), img(2), img(3)]} />)
    expect(container.querySelector('.row-span-2')).toBeTruthy()
    rerender(<MessageAttachments attachments={[img(1), img(2), img(3), img(4), img(5), img(6)]} />)
    expect(container.querySelectorAll('button')).toHaveLength(4)
    expect(screen.getByText('+2')).toBeTruthy()
  })

  it('puts documents and voice notes below the media', () => {
    render(<MessageAttachments attachments={[{ key: 'f', url: '/b.pdf', name: 'b.pdf', type: 'application/pdf', size: 2048, kind: 'file' }, { key: 'a', url: '/a.webm', name: 'a.webm', type: 'audio/webm', size: 5, kind: 'voice', duration: 7 }]} />)
    expect(screen.getByRole('group', { name: 'Voice note' })).toBeTruthy()
    expect(screen.getByRole('link', { name: 'Open b.pdf' }).getAttribute('target')).toBe('_blank')
  })

  it('treats a legacy attachment (no kind) by its type', () => {
    render(<MessageAttachments attachments={[{ url: '/a.png', name: 'a.png', type: 'image/png', size: 1 }]} />)
    expect(screen.getByAltText('a.png')).toBeTruthy()
  })
})

describe('MediaViewer', () => {
  const items = [img(1), img(2), vid]
  const open = (index = 0, extra: any = {}) => {
    const onIndex = vi.fn()
    const onClose = vi.fn()
    render(<MediaViewer items={items} index={index} onIndex={onIndex} onClose={onClose} {...extra} />)
    return { onIndex, onClose }
  }

  it('moves with the buttons and the arrow keys, wrapping round', () => {
    const { onIndex } = open(0)
    fireEvent.click(screen.getByRole('button', { name: 'Next' }))
    expect(onIndex).toHaveBeenLastCalledWith(1)
    fireEvent.keyDown(document, { key: 'ArrowLeft' })
    expect(onIndex).toHaveBeenLastCalledWith(2)
    fireEvent.keyDown(document, { key: 'ArrowRight' })
    expect(onIndex).toHaveBeenLastCalledWith(1)
  })

  it('counts, offers a download and closes on Escape', () => {
    const { onClose } = open(1)
    expect(screen.getByText('2 of 3')).toBeTruthy()
    expect(screen.getByRole('link', { name: 'Download' }).getAttribute('href')).toBe('/i2.png')
    fireEvent.keyDown(document, { key: 'Escape' })
    expect(onClose).toHaveBeenCalled()
  })

  it('plays a video inside and keeps focus in the dialog; focus returns on close', () => {
    const trigger = document.createElement('button')
    document.body.appendChild(trigger)
    trigger.focus()
    const { unmount } = render(<MediaViewer items={items} index={2} onIndex={() => {}} onClose={() => {}} />)
    expect(document.querySelector('video[controls]')).toBeTruthy()
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Close' }))
    fireEvent.keyDown(document, { key: 'Tab', shiftKey: true })
    expect(screen.getByRole('dialog').contains(document.activeElement)).toBe(true)
    unmount()
    expect(document.activeElement).toBe(trigger)
    trigger.remove()
  })

  it('has no arrows for a single item', () => {
    render(<MediaViewer items={[img(1)]} index={0} onIndex={() => {}} onClose={() => {}} />)
    expect(screen.queryByRole('button', { name: 'Next' })).toBeNull()
  })
})

describe('AudioPlayer', () => {
  it('plays, pauses, seeks and shows elapsed over total', () => {
    window.HTMLMediaElement.prototype.play = vi.fn(async () => {}) as any
    window.HTMLMediaElement.prototype.pause = vi.fn() as any
    const { container } = render(<AudioPlayer src="/a.mp3" name="a.mp3" duration={90} />)
    expect(screen.getByText('0:00 / 1:30')).toBeTruthy()
    expect(screen.queryByRole('button', { name: /Speed/ })).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Play' }))
    expect(window.HTMLMediaElement.prototype.play).toHaveBeenCalled()
    const audio = container.querySelector('audio')!
    fireEvent.play(audio)
    expect(screen.getByRole('button', { name: 'Pause' })).toBeTruthy()
    fireEvent.change(screen.getByLabelText('Seek'), { target: { value: '30' } })
    expect(screen.getByText('0:30 / 1:30')).toBeTruthy()
  })

  it('voice notes get a mic badge and cycle 1x, 1.5x, 2x', () => {
    render(<AudioPlayer src="/v.webm" name="v.webm" duration={5} voice />)
    expect(screen.getByTitle('Voice note')).toBeTruthy()
    const speed = () => screen.getByRole('button', { name: /^Speed/ })
    expect(speed().textContent).toBe('1x')
    fireEvent.click(speed())
    expect(speed().textContent).toBe('1.5x')
    fireEvent.click(speed())
    expect(speed().textContent).toBe('2x')
    fireEvent.click(speed())
    expect(speed().textContent).toBe('1x')
  })
})

describe('FileCard', () => {
  it('truncates the middle of a long name and keeps the extension', () => {
    const long = 'quarterly-stock-reconciliation-report-final-v2.xlsx'
    expect(middleTruncate(long).endsWith('v2.xlsx')).toBe(true)
    expect(middleTruncate(long)).toContain('…')
    expect(middleTruncate('a.pdf')).toBe('a.pdf')
  })

  it('tints by type and opens the link in a new tab', () => {
    const { rerender } = render(<FileCard name="a.pdf" size={2048} url="/a" />)
    const link = screen.getByRole('link', { name: 'Open a.pdf' })
    expect(link.getAttribute('target')).toBe('_blank')
    expect(link.innerHTML).toContain('text-red-600')
    expect(screen.getByText('2 KB · pdf')).toBeTruthy()
    rerender(<FileCard name="a.docx" size={1} url="/a" />)
    expect(screen.getByRole('link').innerHTML).toContain('text-blue-600')
    rerender(<FileCard name="a.csv" size={1} url="/a" />)
    expect(screen.getByRole('link').innerHTML).toContain('text-emerald-600')
    rerender(<FileCard name="a.pptx" size={1} url="/a" />)
    expect(screen.getByRole('link').innerHTML).toContain('text-orange-600')
    rerender(<FileCard name="a.txt" size={1} url="" />)
    expect(screen.queryByRole('link')).toBeNull()
  })
})

describe('DropZone', () => {
  const files = [new File(['x'], 'a.pdf', { type: 'application/pdf' })]

  it('shows the overlay while files are dragged over and hands them on drop', () => {
    const onFiles = vi.fn()
    const { container } = render(<DropZone onFiles={onFiles}><p>pane</p></DropZone>)
    const zone = container.firstChild as HTMLElement
    fireEvent.dragEnter(zone, { dataTransfer: { types: ['Files'] } })
    expect(screen.getByText('Drop files to send')).toBeTruthy()
    fireEvent.drop(zone, { dataTransfer: { types: ['Files'], files } })
    expect(onFiles).toHaveBeenCalledWith(files)
    expect(screen.queryByText('Drop files to send')).toBeNull()
  })

  it('ignores drags that carry no files', () => {
    const onFiles = vi.fn()
    const { container } = render(<DropZone onFiles={onFiles}><p>pane</p></DropZone>)
    const zone = container.firstChild as HTMLElement
    fireEvent.dragEnter(zone, { dataTransfer: { types: ['text/plain'] } })
    expect(screen.queryByText('Drop files to send')).toBeNull()
    const ev = createEvent.drop(zone, { dataTransfer: { types: ['text/plain'], files: [] } })
    fireEvent(zone, ev)
    expect(onFiles).not.toHaveBeenCalled()
  })

  it('hides the overlay when the drag leaves', () => {
    const { container } = render(<DropZone onFiles={() => {}}><p>pane</p></DropZone>)
    const zone = container.firstChild as HTMLElement
    fireEvent.dragEnter(zone, { dataTransfer: { types: ['Files'] } })
    fireEvent.dragLeave(zone, { dataTransfer: { types: ['Files'] } })
    expect(screen.queryByText('Drop files to send')).toBeNull()
  })
})

describe('PendingTray', () => {
  const file = (name: string) => new File(['abc'], name)
  it('shows progress with a cancel button, then a remove button once done', () => {
    const onCancel = vi.fn()
    const items = [
      { id: '1', file: file('a.pdf'), kind: 'file' as const, status: 'uploading' as const, progress: 0.4, meta: {} },
      { id: '2', file: file('b.mp3'), kind: 'audio' as const, status: 'done' as const, progress: 1, meta: {} },
      { id: '3', file: file('c.png'), kind: 'image' as const, status: 'error' as const, progress: 0, meta: {}, error: 'Too big' },
    ]
    render(<PendingTray items={items} records={[]} onCancel={onCancel} onRemoveRecord={() => {}} />)
    expect(screen.getByRole('progressbar', { name: 'Uploading a.pdf' }).getAttribute('aria-valuenow')).toBe('40')
    fireEvent.click(screen.getByRole('button', { name: 'Cancel upload of a.pdf' }))
    expect(onCancel).toHaveBeenCalledWith('1')
    expect(screen.getByRole('button', { name: 'Remove b.mp3' })).toBeTruthy()
    expect(screen.getByText('Too big')).toBeTruthy()
  })

  it('renders nothing when empty', () => {
    const { container } = render(<PendingTray items={[]} records={[]} onCancel={() => {}} onRemoveRecord={() => {}} />)
    expect(container.firstChild).toBeNull()
  })
})

describe('upload helpers', () => {
  it('derives the kind from type, else extension, and refuses the rest', () => {
    expect(kindOfFile({ name: 'a.png', type: 'image/png' })).toBe('image')
    expect(kindOfFile({ name: 'a.mov', type: '' })).toBe('video')
    expect(kindOfFile({ name: 'a.bin', type: 'application/octet-stream' })).toBeNull()
    expect(kindOfFile({ name: 'v.webm', type: 'audio/webm;codecs=opus' })).toBe('audio')
    expect(kindOfFile({ name: 'a.docx', type: '' })).toBe('file')
    expect(kindOfFile({ name: 'a.svg', type: 'image/svg+xml' })).toBeNull()
  })

  it('checks size per kind', () => {
    expect(precheck({ name: 'a.png', type: 'image/png', size: 11 * 1024 * 1024 })).toContain('10 MB')
    expect(precheck({ name: 'a.mp4', type: 'video/mp4', size: 15 * 1024 * 1024 })).toBeNull()
    expect(precheck({ name: 'a.mp4', type: 'video/mp4', size: 21 * 1024 * 1024 })).toContain('20 MB')
    expect(precheck({ name: 'a.pdf', type: 'application/pdf', size: 0 })).toContain('empty')
  })

  it('formats clocks and builds the post input', () => {
    expect(clockTime(65)).toBe('1:05')
    expect(toInput({ key: 'k' } as any, 'n.png', { width: 4, height: 3 })).toEqual({ key: 'k', name: 'n.png', width: 4, height: 3 })
    expect(toInput({ key: 'k' } as any, 'v.webm', { duration: 9 }, true)).toEqual({ key: 'k', name: 'v.webm', duration: 9, voice: true })
  })
})
