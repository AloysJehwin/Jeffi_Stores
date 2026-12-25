import { describe, it, expect, vi, afterEach } from 'vitest'
import { render, cleanup, screen, fireEvent, within } from '@testing-library/react'
import { createFormatters } from '@jeffi/i18n'
import OwnerMessageRow from '@controller/components/controller/support/OwnerMessageRow'
import { ownerMsg } from './support-fixtures'

afterEach(cleanup)

const AT = '2026-12-20T09:30:00Z'

describe('OwnerMessageRow', () => {
  it("shows the owner's message with its channel mark and time, and no author", () => {
    render(<OwnerMessageRow m={ownerMsg({ body: 'My store is slow', createdAt: AT })} me="u1" mark={<span role="img" aria-label="Help chat" />} />)
    expect(screen.getByText('My store is slow')).toBeTruthy()
    expect(screen.getByRole('img', { name: 'Help chat' })).toBeTruthy()
    expect(screen.getByTitle(AT).textContent).toBe(createFormatters('en').date(AT, { hour: 'numeric', minute: '2-digit', hour12: true }))
    expect(screen.queryByText('You')).toBeNull()
    expect(screen.queryByText('Team')).toBeNull()
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('names who wrote a team reply or note, with its badges, files and state', () => {
    const { rerender } = render(<OwnerMessageRow m={ownerMsg({ sender: 'admin', authorId: 'u1', authorName: 'Test Agent', body: 'Restarted it', status: 'sent' })} me="u1" />)
    expect(screen.getByText('You')).toBeTruthy()
    expect(screen.getByText('Sent')).toBeTruthy()
    rerender(
      <OwnerMessageRow
        m={ownerMsg({ sender: 'admin', authorId: 'u2', authorName: 'Other Agent', body: 'Here is the log', status: 'captured', aiDrafted: true, viaTemplate: true, attachments: [{ name: 'log.txt', mime: 'text/plain', size: 12 }, { name: null, mime: null, size: null }] })}
        me="u1"
      />
    )
    expect(screen.getByText('Other Agent')).toBeTruthy()
    expect(screen.getByText('AI draft')).toBeTruthy()
    expect(screen.getByText('Template')).toBeTruthy()
    expect(screen.getByText('log.txt')).toBeTruthy()
    expect(screen.getByText('Attachment')).toBeTruthy()
    expect(screen.getByText('Captured (not sent)')).toBeTruthy()
    rerender(<OwnerMessageRow m={ownerMsg({ sender: 'admin', kind: 'note', status: 'internal', body: 'Check their billing' })} me="u1" />)
    expect(screen.getByText('Internal note')).toBeTruthy()
    expect(screen.getByText('Team')).toBeTruthy()
    expect(screen.queryByText('Sent')).toBeNull()
  })

  it('offers a retry on a failed reply and shows why the last retry failed', () => {
    const onRetry = vi.fn()
    const m = ownerMsg({ sender: 'admin', body: 'On it', status: 'failed', error: 'Template rejected' })
    const { rerender } = render(<OwnerMessageRow m={m} me="u1" retryError="Retry failed: Provider down" onRetry={onRetry} />)
    const alert = screen.getByRole('alert')
    expect(within(alert).getByText("Couldn't send")).toBeTruthy()
    expect(within(alert).getByText('Template rejected')).toBeTruthy()
    expect(within(alert).getByText('Retry failed: Provider down')).toBeTruthy()
    fireEvent.click(within(alert).getByRole('button', { name: 'Retry' }))
    expect(onRetry).toHaveBeenCalledWith(m)
    // Without a handler there is nothing to retry with.
    rerender(<OwnerMessageRow m={m} me="u1" />)
    expect(screen.getByRole('alert')).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Retry' })).toBeNull()
  })

  it('shows a system line on its own', () => {
    render(<OwnerMessageRow m={ownerMsg({ sender: 'system', body: 'Marked resolved', createdAt: AT })} me="u1" />)
    expect(screen.getByText('Marked resolved').tagName).toBe('P')
    expect(screen.queryByTitle(AT)).toBeNull()
  })
})
