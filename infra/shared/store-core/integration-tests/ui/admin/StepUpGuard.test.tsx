import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'

vi.mock('@/lib/client/webauthn', () => ({
  getPasskeyAssertion: vi.fn(),
  PasskeyCancelled: class PasskeyCancelled extends Error {},
}))

import StepUpGuard from '@/components/admin/security/StepUpGuard'

const EP = '/api/admin/account/security/step-up'
const json = (status: number, data: any) => new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json' } })
let fetchMock: ReturnType<typeof vi.fn<(...a: any[]) => any>>

beforeEach(() => {
  fetchMock = vi.fn<(...a: any[]) => any>()
  vi.stubGlobal('fetch', fetchMock)
})

function route(retryResult: Response) {
  let calls = 0
  fetchMock.mockImplementation(async (url: string, init?: any) => {
    if (url === EP && (!init || !init.method)) return json(200, { methods: ['totp'], passkey: null })
    if (url === EP) return json(200, { ok: true })
    calls++
    return calls === 1 ? json(403, { error: 'Confirm', step_up_required: true, methods: ['totp'] }) : retryResult
  })
}

describe('StepUpGuard', () => {
  it('asks for a code on a step-up 403, then retries and returns the retried response', async () => {
    const final = json(200, { done: true })
    route(final)
    const { unmount } = render(<StepUpGuard endpoint={EP} />)
    const pending = window.fetch('/api/admin/users', { method: 'POST', body: '{}' })
    const input = await screen.findByLabelText(/Authenticator app code/)
    expect(screen.getByRole('dialog')).toBeInTheDocument()
    fireEvent.change(input, { target: { value: '123456' } })
    fireEvent.click(screen.getByRole('button', { name: 'Confirm' }))
    const res = await pending
    expect(res).toBe(final)
    const post = fetchMock.mock.calls.find(c => c[0] === EP && c[1]?.method === 'POST')!
    expect(JSON.parse(post[1].body)).toEqual({ method: 'totp', code: '123456' })
    expect(fetchMock.mock.calls.filter(c => c[0] === '/api/admin/users')).toHaveLength(2)
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    unmount()
  })

  it('returns the original 403 when cancelled', async () => {
    route(json(200, {}))
    const { unmount } = render(<StepUpGuard endpoint={EP} />)
    const pending = window.fetch('/api/admin/users', { method: 'POST' })
    await screen.findByRole('dialog')
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))
    const res = await pending
    expect(res.status).toBe(403)
    expect(fetchMock.mock.calls.filter(c => c[0] === '/api/admin/users')).toHaveLength(1)
    unmount()
  })

  it('leaves other responses alone', async () => {
    fetchMock.mockResolvedValue(json(200, { ok: 1 }))
    const { unmount } = render(<StepUpGuard endpoint={EP} />)
    const res = await window.fetch('/api/admin/things')
    expect(res.status).toBe(200)
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    unmount()
  })
})
