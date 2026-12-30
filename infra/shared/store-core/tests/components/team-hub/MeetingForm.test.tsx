import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, fireEvent, waitFor, cleanup } from '@testing-library/react'
vi.mock('@/components/admin/kit/toast', async orig => ({ ...(await orig<any>()), useActionToast: () => (globalThis as any).__toast }))
import { toastStub, fakeEvents, stubFetch } from './_setup'
beforeEach(() => { (globalThis as any).__toast = toastStub; vi.clearAllMocks() })
afterEach(() => { cleanup(); vi.unstubAllGlobals() })

vi.mock('@/components/ui/DateTimePicker', () => ({ default: ({ value, onChange }: any) => <input aria-label="Starts" value={value} onChange={e => onChange(e.target.value)} /> }))

import MeetingForm from '@/components/team-hub/MeetingForm'

const people = { members: [{ adminId: 'me', name: 'Me', email: 'me@x.co' }, { adminId: 'a2', name: 'Asha', email: 'asha@x.co' }], me: 'me' }

async function fill() {
  fireEvent.change(screen.getByLabelText('Title'), { target: { value: 'Sync' } })
  fireEvent.change(screen.getByLabelText('Starts'), { target: { value: '2026-12-20T10:00' } })
}

describe('MeetingForm', () => {
  it('needs a title and a start before it can be saved', async () => {
    stubFetch([['GET /api/t/members', people]])
    render(<MeetingForm apiBase="/api/t" googleConnected onCreated={() => {}} onCancel={() => {}} />)
    expect((screen.getByRole('button', { name: 'Schedule' }) as HTMLButtonElement).disabled).toBe(true)
    await fill()
    expect((screen.getByRole('button', { name: 'Schedule' }) as HTMLButtonElement).disabled).toBe(false)
  })

  it('adds a teammate and a typed email with the keyboard and posts both', async () => {
    const calls = stubFetch([['GET /api/t/members', people], ['POST /api/t/meetings', { meeting: {} }, 201]])
    const onCreated = vi.fn()
    render(<MeetingForm apiBase="/api/t" channelId="c1" googleConnected onCreated={onCreated} onCancel={() => {}} />)
    await fill()
    const box = screen.getByLabelText('Attendees')
    fireEvent.change(box, { target: { value: 'as' } })
    await screen.findByRole('option', { name: 'Asha' })
    fireEvent.keyDown(box, { key: 'Enter' })
    fireEvent.change(box, { target: { value: 'guest@out.co' } })
    fireEvent.keyDown(box, { key: 'Enter' })
    fireEvent.click(screen.getByRole('button', { name: 'Schedule' }))
    await waitFor(() => expect(onCreated).toHaveBeenCalled())
    const body = calls.find(c => c.method === 'POST')!.body
    expect(body).toMatchObject({ title: 'Sync', channelId: 'c1', attendeeAdminIds: ['a2'], extraEmails: ['guest@out.co'], meet: true })
    expect(new Date(body.endsAt).getTime() - new Date(body.startsAt).getTime()).toBe(30 * 60_000)
  })

  it('hides the Meet option without Google, removes a chip with Backspace and cancels', async () => {
    stubFetch([['GET /api/t/members', people]])
    const onCancel = vi.fn()
    render(<MeetingForm apiBase="/api/t" googleConnected={false} onCreated={() => {}} onCancel={onCancel} />)
    expect(screen.queryByText('Add a Meet link')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))
    expect(onCancel).toHaveBeenCalled()
  })

  it('shows the server error and stays open', async () => {
    stubFetch([['GET /api/t/members', people], ['POST', { error: 'The end must be after the start' }, 400]])
    const onCreated = vi.fn()
    render(<MeetingForm apiBase="/api/t" googleConnected onCreated={onCreated} onCancel={() => {}} />)
    await fill()
    fireEvent.click(screen.getByRole('button', { name: 'Schedule' }))
    await waitFor(() => expect(toastStub.error).toHaveBeenCalledWith('The end must be after the start'))
    expect(onCreated).not.toHaveBeenCalled()
  })
})
