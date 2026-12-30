import { describe, it, expect, vi } from 'vitest'
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react'

import { NoteDropdown, IncomingRequests, RequestControls, DraftRequestStatusBadge, NOTE_PANEL_ATTR } from '@/components/admin/kit/draft-request'

const req = (o: Record<string, any> = {}): any => ({
  id: 'r1', resourceType: 'product', resourceId: 'p1', requesterId: 'u2', requesterName: 'Asha', holderId: 'u1', holderName: 'Ravi',
  message: null, status: 'pending', response: null, createdAt: new Date().toISOString(), expiresAt: new Date(Date.now() + 5.5 * 3600e3).toISOString(),
  decidedAt: null, ...o,
})

const panel = () => screen.getByRole('dialog')

describe('NoteDropdown', () => {
  const setup = (props: Record<string, any> = {}) => {
    const onSubmit = props.onSubmit ?? vi.fn().mockResolvedValue(true)
    render(<NoteDropdown label="Ask" title="Ask Ravi" submitLabel="Send" onSubmit={onSubmit} {...props} />)
    return onSubmit
  }

  it('opens an attached panel through a portal and closes on a second click of the button', () => {
    const { container } = render(<NoteDropdown label="Ask" title="Ask Ravi" submitLabel="Send" onSubmit={vi.fn()} />)
    const btn = screen.getByRole('button', { name: 'Ask' })
    expect(btn).toHaveAttribute('aria-expanded', 'false')
    expect(screen.queryByRole('dialog')).toBeNull()
    fireEvent.click(btn)
    expect(btn).toHaveAttribute('aria-expanded', 'true')
    expect(panel()).toHaveAttribute('aria-label', 'Ask Ravi')
    expect(panel()).toHaveAttribute(NOTE_PANEL_ATTR)
    expect(container.contains(panel())).toBe(false)
    expect(document.body.contains(panel())).toBe(true)
    fireEvent.click(btn)
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('falls back to the label for the panel name and the submit button', () => {
    render(<NoteDropdown label="Request" onSubmit={vi.fn()} />)
    fireEvent.click(screen.getByRole('button', { name: 'Request' }))
    expect(panel()).toHaveAttribute('aria-label', 'Request')
    expect(within(panel()).getByRole('button', { name: 'Request' })).toBeInTheDocument()
    expect(screen.getByPlaceholderText('Add a note (optional)')).toBeInTheDocument()
  })

  it('closes on Escape', () => {
    setup()
    fireEvent.click(screen.getByRole('button', { name: 'Ask' }))
    fireEvent.keyDown(screen.getByRole('textbox'), { key: 'Escape' })
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('closes on an outside click but not on a click inside the panel', () => {
    setup()
    fireEvent.click(screen.getByRole('button', { name: 'Ask' }))
    fireEvent.pointerDown(panel())
    expect(screen.getByRole('dialog')).toBeInTheDocument()
    fireEvent.pointerDown(document.body)
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('closes on Cancel without submitting', () => {
    const onSubmit = setup()
    fireEvent.click(screen.getByRole('button', { name: 'Ask' }))
    fireEvent.click(within(panel()).getByRole('button', { name: 'Cancel' }))
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(onSubmit).not.toHaveBeenCalled()
  })

  it('submits the trimmed note, then closes and clears it', async () => {
    const onSubmit = setup()
    fireEvent.click(screen.getByRole('button', { name: 'Ask' }))
    fireEvent.change(screen.getByRole('textbox'), { target: { value: '  need it today  ' } })
    fireEvent.click(within(panel()).getByRole('button', { name: 'Send' }))
    await waitFor(() => expect(onSubmit).toHaveBeenCalledWith('need it today'))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    fireEvent.click(screen.getByRole('button', { name: 'Ask' }))
    expect(screen.getByRole('textbox')).toHaveValue('')
  })

  it('submits an empty note when none is typed', async () => {
    const onSubmit = setup()
    fireEvent.click(screen.getByRole('button', { name: 'Ask' }))
    fireEvent.click(within(panel()).getByRole('button', { name: 'Send' }))
    await waitFor(() => expect(onSubmit).toHaveBeenCalledWith(''))
  })

  it('submits on Ctrl+Enter in the note', async () => {
    const onSubmit = setup()
    fireEvent.click(screen.getByRole('button', { name: 'Ask' }))
    fireEvent.change(screen.getByRole('textbox'), { target: { value: 'quick' } })
    fireEvent.keyDown(screen.getByRole('textbox'), { key: 'Enter', ctrlKey: true })
    await waitFor(() => expect(onSubmit).toHaveBeenCalledWith('quick'))
  })

  it('stays open and keeps the note when onSubmit resolves false', async () => {
    const onSubmit = vi.fn().mockResolvedValue(false)
    setup({ onSubmit })
    fireEvent.click(screen.getByRole('button', { name: 'Ask' }))
    fireEvent.change(screen.getByRole('textbox'), { target: { value: 'again' } })
    fireEvent.click(within(panel()).getByRole('button', { name: 'Send' }))
    await waitFor(() => expect(onSubmit).toHaveBeenCalledWith('again'))
    await waitFor(() => expect(within(panel()).getByRole('button', { name: 'Send' })).toBeEnabled())
    expect(screen.getByRole('textbox')).toHaveValue('again')
  })

  it('caps the note at 500 characters', () => {
    setup()
    fireEvent.click(screen.getByRole('button', { name: 'Ask' }))
    expect(screen.getByRole('textbox')).toHaveAttribute('maxlength', '500')
  })

  it('disables the trigger when disabled', () => {
    setup({ disabled: true })
    expect(screen.getByRole('button', { name: 'Ask' })).toBeDisabled()
  })
})

describe('IncomingRequests', () => {
  it('renders nothing without requests', () => {
    const { container } = render(<IncomingRequests requests={[]} onApprove={vi.fn()} onDecline={vi.fn()} />)
    expect(container).toBeEmptyDOMElement()
  })

  it('shows the requester, the note and when it expires', () => {
    render(<IncomingRequests requests={[req({ message: 'Launch is at noon' }), req({ id: 'r2', requesterName: null })]} onApprove={vi.fn()} onDecline={vi.fn()} />)
    expect(screen.getByText('Asha')).toBeInTheDocument()
    expect(screen.getByText('An admin')).toBeInTheDocument()
    expect(screen.getByText('“Launch is at noon”')).toBeInTheDocument()
    expect(screen.getAllByText(/expires in 5h/)).toHaveLength(2)
    expect(screen.getAllByRole('button', { name: 'Approve' })).toHaveLength(2)
  })

  it('Approve calls onApprove with the request id', () => {
    const onApprove = vi.fn().mockResolvedValue(true)
    render(<IncomingRequests requests={[req(), req({ id: 'r2', requesterName: 'Meera' })]} onApprove={onApprove} onDecline={vi.fn()} />)
    fireEvent.click(screen.getAllByRole('button', { name: 'Approve' })[1])
    expect(onApprove).toHaveBeenCalledWith('r2')
  })

  it('Decline opens a reply box and calls onDecline with the id and the trimmed reply', async () => {
    const onDecline = vi.fn().mockResolvedValue(true)
    render(<IncomingRequests requests={[req()]} onApprove={vi.fn()} onDecline={onDecline} />)
    fireEvent.click(screen.getByRole('button', { name: 'Decline' }))
    expect(panel()).toHaveAttribute('aria-label', 'Decline Asha')
    fireEvent.change(screen.getByPlaceholderText('Reply (optional)'), { target: { value: ' still editing ' } })
    fireEvent.click(within(panel()).getByRole('button', { name: 'Decline' }))
    await waitFor(() => expect(onDecline).toHaveBeenCalledWith('r1', 'still editing'))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  })

  it('Decline without a reply sends an empty string', async () => {
    const onDecline = vi.fn().mockResolvedValue(true)
    render(<IncomingRequests requests={[req()]} onApprove={vi.fn()} onDecline={onDecline} />)
    fireEvent.click(screen.getByRole('button', { name: 'Decline' }))
    fireEvent.click(within(panel()).getByRole('button', { name: 'Decline' }))
    await waitFor(() => expect(onDecline).toHaveBeenCalledWith('r1', ''))
  })

  it('disables both actions while busy', () => {
    render(<IncomingRequests requests={[req()]} busy onApprove={vi.fn()} onDecline={vi.fn()} />)
    expect(screen.getByRole('button', { name: 'Approve' })).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Decline' })).toBeDisabled()
  })
})

describe('RequestControls', () => {
  it('with no request, Request access sends the note', async () => {
    const onRequest = vi.fn().mockResolvedValue(true)
    render(<RequestControls mine={null} holderName="Ravi" onRequest={onRequest} onCancel={vi.fn()} />)
    fireEvent.click(screen.getByRole('button', { name: 'Request access' }))
    expect(panel()).toHaveAttribute('aria-label', 'Ask Ravi for this draft')
    fireEvent.change(screen.getByPlaceholderText('Why you need it (optional)'), { target: { value: ' for the sale ' } })
    fireEvent.click(within(panel()).getByRole('button', { name: 'Send request' }))
    await waitFor(() => expect(onRequest).toHaveBeenCalledWith('for the sale'))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  })

  it('names the holder generically when unknown', () => {
    render(<RequestControls mine={null} onRequest={vi.fn()} onCancel={vi.fn()} />)
    fireEvent.click(screen.getByRole('button', { name: 'Request access' }))
    expect(panel()).toHaveAttribute('aria-label', 'Ask the holder for this draft')
  })

  it('a finished request offers Request access again', () => {
    render(<RequestControls mine={req({ status: 'declined' })} onRequest={vi.fn()} onCancel={vi.fn()} />)
    expect(screen.getByRole('button', { name: 'Request access' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Cancel request' })).toBeNull()
  })

  it('a pending request shows when it was made and Cancel request calls onCancel', () => {
    const onCancel = vi.fn().mockResolvedValue(true)
    render(<RequestControls mine={req({ message: 'please' })} onRequest={vi.fn()} onCancel={onCancel} />)
    expect(screen.getByText(/Requested just now · expires in 5h/)).toHaveAttribute('title', 'please')
    expect(screen.queryByRole('button', { name: 'Request access' })).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Cancel request' }))
    expect(onCancel).toHaveBeenCalledTimes(1)
  })

  it('disables the controls while busy', () => {
    const { rerender } = render(<RequestControls mine={null} busy onRequest={vi.fn()} onCancel={vi.fn()} />)
    expect(screen.getByRole('button', { name: 'Request access' })).toBeDisabled()
    rerender(<RequestControls mine={req()} busy onRequest={vi.fn()} onCancel={vi.fn()} />)
    expect(screen.getByRole('button', { name: 'Cancel request' })).toBeDisabled()
  })
})

describe('DraftRequestStatusBadge', () => {
  it.each([
    ['pending', 'Pending'],
    ['approved', 'Approved'],
    ['declined', 'Declined'],
    ['cancelled', 'Withdrawn'],
    ['expired', 'Expired'],
    ['superseded', 'Closed'],
  ])('labels %s as %s', (status, label) => {
    render(<DraftRequestStatusBadge status={status as any} />)
    expect(screen.getByText(label)).toBeInTheDocument()
  })

  it('falls back to Pending for an unknown status', () => {
    render(<DraftRequestStatusBadge status={'weird' as any} />)
    expect(screen.getByText('Pending')).toBeInTheDocument()
  })
})
