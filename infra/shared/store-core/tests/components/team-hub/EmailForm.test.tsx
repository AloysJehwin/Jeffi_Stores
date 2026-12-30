import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, fireEvent, waitFor, cleanup } from '@testing-library/react'
vi.mock('@/components/admin/kit/toast', async orig => ({ ...(await orig<any>()), useActionToast: () => (globalThis as any).__toast }))
import { toastStub, fakeEvents, stubFetch } from './_setup'
beforeEach(() => { (globalThis as any).__toast = toastStub; vi.clearAllMocks() })
afterEach(() => { cleanup(); vi.unstubAllGlobals() })

import EmailForm from '@/components/team-hub/EmailForm'

describe('EmailForm', () => {
  it('blocks an invalid address and shows which one', () => {
    stubFetch([])
    render(<EmailForm apiBase="/api/t" />)
    fireEvent.change(screen.getByLabelText('To'), { target: { value: 'a@b.co, nope' } })
    fireEvent.change(screen.getByLabelText('Subject'), { target: { value: 'Hi' } })
    expect(screen.getByRole('alert').textContent).toContain('nope')
    expect((screen.getByRole('button', { name: 'Send email' }) as HTMLButtonElement).disabled).toBe(true)
  })

  it('sends the recipients, subject and channel digest request, then closes', async () => {
    const calls = stubFetch([['POST /api/t/email', { ok: true }]])
    const onDone = vi.fn()
    render(<EmailForm apiBase="/api/t" channelId="c1" onDone={onDone} />)
    fireEvent.change(screen.getByLabelText('To'), { target: { value: 'a@b.co; c@d.co' } })
    fireEvent.change(screen.getByLabelText('Subject'), { target: { value: 'Update' } })
    fireEvent.click(screen.getByRole('button', { name: 'Send email' }))
    await waitFor(() => expect(onDone).toHaveBeenCalled())
    expect(calls[0].body).toEqual({ to: ['a@b.co', 'c@d.co'], subject: 'Update', body: '', channelId: 'c1' })
  })

  it('shows the server error', async () => {
    stubFetch([['POST', { error: 'Connect Google to send email' }, 409]])
    render(<EmailForm apiBase="/api/t" />)
    fireEvent.change(screen.getByLabelText('To'), { target: { value: 'a@b.co' } })
    fireEvent.change(screen.getByLabelText('Subject'), { target: { value: 'Hi' } })
    fireEvent.click(screen.getByRole('button', { name: 'Send email' }))
    await waitFor(() => expect(toastStub.error).toHaveBeenCalledWith('Connect Google to send email'))
  })
})
