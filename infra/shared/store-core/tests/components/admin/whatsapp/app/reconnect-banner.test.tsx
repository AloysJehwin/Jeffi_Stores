import { describe, it, expect, vi, afterEach } from 'vitest'
import { render, screen, cleanup } from '@testing-library/react'
import { CONNECTED } from './fixtures'

const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn(), info: vi.fn(), warning: vi.fn(), result: vi.fn() }))
vi.mock('@/components/admin/kit/toast', () => ({ useActionToast: () => toast }))

import ReconnectBanner from '@/components/admin/whatsapp/app/ReconnectBanner'

const owner = { adminId: 'a-1', canWrite: true, isOwner: true }
const staff = { adminId: 'a-2', canWrite: true, isOwner: false }
const withToken = (token: Partial<NonNullable<typeof CONNECTED.connected>['token']>) => ({ ...CONNECTED, connected: { ...CONNECTED.connected!, token: { ...CONNECTED.connected!.token, ...token } } })

afterEach(cleanup)

describe('ReconnectBanner', () => {
  it('shows nothing while the link is fine', () => {
    const { container } = render(<ReconnectBanner connection={CONNECTED} me={owner} onLinked={vi.fn()} />)
    expect(container.innerHTML).toBe('')
  })

  it('a week ahead: the expiry date and Reconnect for the owner', () => {
    render(<ReconnectBanner connection={withToken({ expiringSoon: true, expiresAt: '2026-12-06T00:00:00Z' })} me={owner} onLinked={vi.fn()} />)
    expect(screen.getByRole('alert').textContent).toMatch(/expires on 6 Dec 2026/)
    expect((screen.getByText('Reconnect WhatsApp') as HTMLButtonElement).disabled).toBe(false)
  })

  it('lapsed or rejected: says why; staff are told to ask the owner', () => {
    render(<ReconnectBanner connection={withToken({ needsReconnect: true, reason: 'The link expired' })} me={staff} onLinked={vi.fn()} />)
    expect(screen.getByRole('alert').textContent).toMatch(/disconnected \(The link expired\)/)
    expect(screen.queryByText('Reconnect WhatsApp')).toBeNull()
    expect(screen.getByText('Ask the store owner to reconnect WhatsApp.')).toBeTruthy()
  })
})
