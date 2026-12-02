import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, fireEvent, waitFor, cleanup } from '@testing-library/react'

const refresh = vi.fn()
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh }) }))

import { ExtendTrial, ResendEmail, RetryProvisioning } from '@controller/components/controller/support/Tenant360Actions'

const fetchMock = vi.fn<(...a: any[]) => any>()
const reply = (status: number, body: unknown) => new Response(JSON.stringify(body), { status })
const posted = () => {
  const [url, init] = fetchMock.mock.calls[0]
  return { url, method: init.method, body: JSON.parse(init.body) }
}

beforeEach(() => {
  refresh.mockReset()
  fetchMock.mockReset().mockResolvedValue(reply(200, { ok: true, message: 'Done for you.' }))
  vi.stubGlobal('fetch', fetchMock)
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

describe('ResendEmail', () => {
  it('asks first, posts the email, shows the message and refreshes', async () => {
    render(<ResendEmail tenantId="t1" email="welcome" available reason={null} />)
    fireEvent.click(screen.getByRole('button', { name: /Resend/ }))
    expect(fetchMock).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: 'Confirm' }))
    await screen.findByText('Done for you.')
    expect(posted()).toEqual({ url: '/api/admin/ecom/support/tenants/t1/actions', method: 'POST', body: { action: 'resend_email', email: 'welcome' } })
    expect(refresh).toHaveBeenCalledTimes(1)
  })

  it('shows the server message on a refusal and does not refresh', async () => {
    fetchMock.mockResolvedValue(reply(409, { ok: false, message: 'Already sent today.' }))
    render(<ResendEmail tenantId="t1" email="verification" available reason={null} />)
    fireEvent.click(screen.getByRole('button', { name: /Resend/ }))
    fireEvent.click(screen.getByRole('button', { name: 'Confirm' }))
    expect((await screen.findByRole('alert')).textContent).toBe('Already sent today.')
    expect(refresh).not.toHaveBeenCalled()
  })

  it('can be cancelled at the confirmation', () => {
    render(<ResendEmail tenantId="t1" email="welcome" available reason={null} />)
    fireEvent.click(screen.getByRole('button', { name: /Resend/ }))
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))
    expect(screen.queryByRole('button', { name: 'Confirm' })).toBeNull()
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('reports a network failure', async () => {
    fetchMock.mockRejectedValue(new Error('offline'))
    render(<ResendEmail tenantId="t1" email="welcome" available reason={null} />)
    fireEvent.click(screen.getByRole('button', { name: /Resend/ }))
    fireEvent.click(screen.getByRole('button', { name: 'Confirm' }))
    expect((await screen.findByRole('alert')).textContent).toContain("Couldn't reach the server")
  })
})

describe('RetryProvisioning', () => {
  const steps = [
    { id: 'db', label: 'Create database' },
    { id: 'dns', label: 'Point DNS' },
  ]

  it('posts the chosen step', async () => {
    render(<RetryProvisioning tenantId="t1" steps={steps} />)
    fireEvent.click(screen.getByLabelText('Retry from step'))
    fireEvent.click(screen.getByRole('option', { name: 'Point DNS' }))
    fireEvent.click(screen.getByRole('button', { name: 'Retry provisioning' }))
    fireEvent.click(screen.getByRole('button', { name: 'Confirm' }))
    await waitFor(() => expect(refresh).toHaveBeenCalled())
    expect(posted().body).toEqual({ action: 'retry_provisioning', fromStep: 'dns' })
  })

  it('posts no step by default', async () => {
    render(<RetryProvisioning tenantId="t1" steps={steps} />)
    fireEvent.click(screen.getByRole('button', { name: 'Retry provisioning' }))
    fireEvent.click(screen.getByRole('button', { name: 'Confirm' }))
    await waitFor(() => expect(refresh).toHaveBeenCalled())
    expect(posted().body).toEqual({ action: 'retry_provisioning' })
  })
})

describe('ExtendTrial', () => {
  const line = { id: 'l2', kind: 'service', label: 'Messaging trial', trialEndsAt: '2026-12-01T00:00:00Z', onSubscription: false }

  it('needs a reason, confirms, then posts days and reason', async () => {
    render(<ExtendTrial tenantId="t1" line={line} />)
    fireEvent.click(screen.getByRole('button', { name: 'Extend trial' }))
    const review = screen.getByRole('button', { name: 'Review' }) as HTMLButtonElement
    expect(review.disabled).toBe(true)
    fireEvent.change(screen.getByLabelText('Days'), { target: { value: '10' } })
    fireEvent.change(screen.getByLabelText(/Reason/), { target: { value: 'Customer asked' } })
    expect(review.disabled).toBe(false)
    fireEvent.click(review)
    expect(fetchMock).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: 'Confirm' }))
    await waitFor(() => expect(refresh).toHaveBeenCalled())
    expect(posted().body).toEqual({ action: 'extend_trial', lineId: 'l2', days: 10, reason: 'Customer asked' })
  })

  it('rejects days out of range', () => {
    render(<ExtendTrial tenantId="t1" line={line} />)
    fireEvent.click(screen.getByRole('button', { name: 'Extend trial' }))
    fireEvent.change(screen.getByLabelText('Days'), { target: { value: '99' } })
    fireEvent.change(screen.getByLabelText(/Reason/), { target: { value: 'Customer asked' } })
    expect((screen.getByRole('button', { name: 'Review' }) as HTMLButtonElement).disabled).toBe(true)
    expect(screen.getByText('Enter 1 to 30.')).toBeTruthy()
  })

  it('shows the server message on a refusal', async () => {
    fetchMock.mockResolvedValue(reply(409, { ok: false, message: 'Trial already ended.' }))
    render(<ExtendTrial tenantId="t1" line={line} />)
    fireEvent.click(screen.getByRole('button', { name: 'Extend trial' }))
    fireEvent.change(screen.getByLabelText(/Reason/), { target: { value: 'Customer asked' } })
    fireEvent.click(screen.getByRole('button', { name: 'Review' }))
    fireEvent.click(screen.getByRole('button', { name: 'Confirm' }))
    expect((await screen.findByRole('alert')).textContent).toBe('Trial already ended.')
    expect(posted().body.days).toBe(7)
    expect(refresh).not.toHaveBeenCalled()
  })

  it('is disabled on autopay', () => {
    render(<ExtendTrial tenantId="t1" line={{ ...line, onSubscription: true }} />)
    expect((screen.getByRole('button', { name: 'Extend trial' }) as HTMLButtonElement).disabled).toBe(true)
  })
})
