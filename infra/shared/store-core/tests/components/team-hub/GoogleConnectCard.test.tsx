import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, fireEvent, waitFor, cleanup } from '@testing-library/react'
vi.mock('@/components/admin/kit/toast', async orig => ({ ...(await orig<any>()), useActionToast: () => (globalThis as any).__toast }))
import { toastStub, fakeEvents, stubFetch } from './_setup'
beforeEach(() => { (globalThis as any).__toast = toastStub; vi.clearAllMocks() })
afterEach(() => { cleanup(); vi.unstubAllGlobals() })

import GoogleConnectCard from '@/components/team-hub/GoogleConnectCard'

const off = { connected: false, email: null, calendar: false, gmail: false, connectedAt: null, lastError: null }
const on = { connected: true, email: 'me@x.co', calendar: true, gmail: false, connectedAt: 't', lastError: null }
beforeEach(() => window.history.replaceState(null, '', '/admin/team-hub'))

describe('GoogleConnectCard', () => {
  it('offers Connect when configured and explains when it is not', () => {
    const { rerender } = render(<GoogleConnectCard apiBase="/api/t" status={off} configured onChanged={() => {}} />)
    expect(screen.getByRole('link', { name: 'Connect Google' }).getAttribute('href')).toBe('/api/t/google/connect')
    rerender(<GoogleConnectCard apiBase="/api/t" status={off} configured={false} onChanged={() => {}} />)
    expect(screen.getByText(/not set up on this platform/)).toBeTruthy()
  })

  it('shows the account and which permissions were granted, and disconnects', async () => {
    const calls = stubFetch([['POST /api/t/google/disconnect', { ok: true }]])
    const onChanged = vi.fn()
    render(<GoogleConnectCard apiBase="/api/t" status={on} configured onChanged={onChanged} />)
    expect(screen.getByText('me@x.co')).toBeTruthy()
    expect(screen.getByText('Calendar')).toBeTruthy()
    expect(screen.getByText('No email access')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Disconnect' }))
    await waitFor(() => expect(onChanged).toHaveBeenCalled())
    expect(calls[0].url).toBe('/api/t/google/disconnect')
  })

  it('finishes a sign-in from the URL fragment and clears it', async () => {
    window.history.replaceState(null, '', '/admin/team-hub?tab=meetings#google_code=abc&google_state=st')
    const calls = stubFetch([['POST /api/t/google/callback', { ok: true }]])
    const onChanged = vi.fn()
    render(<GoogleConnectCard apiBase="/api/t" status={off} configured onChanged={onChanged} />)
    await waitFor(() => expect(onChanged).toHaveBeenCalled())
    expect(calls[0].body).toEqual({ code: 'abc', state: 'st' })
    expect(window.location.hash).toBe('')
    expect(toastStub.success).toHaveBeenCalledWith('Google connected')
  })

  it('reports a failed sign-in without calling the server', () => {
    window.history.replaceState(null, '', '/admin/team-hub#google_error=access_denied')
    const calls = stubFetch([])
    render(<GoogleConnectCard apiBase="/api/t" status={off} configured onChanged={() => {}} />)
    expect(toastStub.error).toHaveBeenCalledWith('Google sign-in failed: access_denied')
    expect(calls).toHaveLength(0)
  })
})
