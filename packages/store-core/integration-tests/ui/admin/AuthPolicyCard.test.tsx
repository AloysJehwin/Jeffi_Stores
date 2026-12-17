import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import AuthPolicyCard from '@/components/admin/security/AuthPolicyCard'
import type { AuthPolicy } from '@/lib/auth/factors'

const policy: AuthPolicy = { allowedMethods: ['passkey', 'totp', 'email_otp'], requirePasskeyRoles: [], minFactors: 1, passkeyTwoFactor: true, stepUp: [], stepUpMinutes: 10 }
const fetchMock = vi.fn<(...a: any[]) => any>()

beforeEach(() => {
  fetchMock.mockReset()
  vi.stubGlobal('fetch', fetchMock)
})

describe('AuthPolicyCard', () => {
  it('PUTs the edited policy', async () => {
    fetchMock.mockResolvedValue({ ok: true, json: async () => ({ updatedAt: '2026-12-01T10:00:00Z' }) })
    const onSaved = vi.fn()
    render(<AuthPolicyCard policy={policy} onSaved={onSaved} />)
    fireEvent.click(screen.getByLabelText('Manager'))
    fireEvent.click(screen.getByLabelText('Team changes'))
    fireEvent.click(screen.getByRole('button', { name: '2' }))
    fireEvent.click(screen.getByRole('button', { name: 'Save policy' }))
    await waitFor(() => expect(onSaved).toHaveBeenCalled())
    const [url, init] = fetchMock.mock.calls[0]
    expect(url).toBe('/api/controller/team/sign-in-policy')
    expect(init.method).toBe('PUT')
    expect(JSON.parse(init.body)).toMatchObject({ requirePasskeyRoles: ['admin'], stepUp: ['team'], minFactors: 2, stepUpMinutes: 10 })
    expect(await screen.findByText(/^Saved\./)).toBeInTheDocument()
  })

  it('does not let the last passkey or authenticator factor be unchecked', () => {
    render(<AuthPolicyCard policy={{ ...policy, allowedMethods: ['totp'] }} />)
    expect(screen.getByLabelText('Authenticator app')).toBeDisabled()
    render(<AuthPolicyCard policy={policy} />)
    expect(screen.getAllByLabelText('Authenticator app')[1]).not.toBeDisabled()
  })

  it('shows the server error', async () => {
    fetchMock.mockResolvedValue({ ok: false, json: async () => ({ error: 'Nope' }) })
    render(<AuthPolicyCard policy={policy} />)
    expect(screen.getByRole('button', { name: 'Save policy' })).toBeDisabled()
    fireEvent.click(screen.getByLabelText('Team changes'))
    fireEvent.click(screen.getByRole('button', { name: 'Save policy' }))
    expect(await screen.findByText('Nope')).toBeInTheDocument()
  })
})
