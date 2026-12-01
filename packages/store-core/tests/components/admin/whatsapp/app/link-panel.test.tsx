import { describe, it, expect, vi, afterEach } from 'vitest'
import { render, screen, cleanup, fireEvent } from '@testing-library/react'
import { BASE_CONNECTION } from './fixtures'

const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn(), info: vi.fn(), warning: vi.fn(), result: vi.fn() }))
vi.mock('@/components/admin/kit/toast', () => ({ useActionToast: () => toast }))

import LinkPanel from '@/components/admin/whatsapp/app/LinkPanel'

const owner = { adminId: 'a-1', canWrite: true, isOwner: true }
const staff = { adminId: 'a-2', canWrite: true, isOwner: false }

afterEach(() => {
  cleanup()
  vi.clearAllMocks()
})

describe('LinkPanel', () => {
  it('shows the not set up state, with the missing keys for the owner only', () => {
    const conn = { ...BASE_CONNECTION, configured: false, missing: ['META_APP_ID'] }
    const { unmount } = render(<LinkPanel connection={conn} me={owner} onLinked={vi.fn()} />)
    expect(screen.getByText(/isn't set up on this platform yet/)).toBeTruthy()
    expect(screen.getByText('META_APP_ID')).toBeTruthy()
    expect(screen.queryByText('Link WhatsApp')).toBeNull()
    unmount()
    render(<LinkPanel connection={conn} me={staff} onLinked={vi.fn()} />)
    expect(screen.queryByText('META_APP_ID')).toBeNull()
  })

  it('enables Link WhatsApp for the owner and explains the one-minute flow', () => {
    render(<LinkPanel connection={BASE_CONNECTION} me={owner} onLinked={vi.fn()} />)
    expect((screen.getByText('Link WhatsApp') as HTMLButtonElement).disabled).toBe(false)
    expect(screen.getByText('Pick your number')).toBeTruthy()
    expect(screen.getByText('Keep using the WhatsApp Business app')).toBeTruthy()
  })

  it('disables the button for non-owners', () => {
    render(<LinkPanel connection={BASE_CONNECTION} me={staff} onLinked={vi.fn()} />)
    expect((screen.getByText('Link WhatsApp') as HTMLButtonElement).disabled).toBe(true)
    expect(screen.getByText('Only the store owner can link a number.')).toBeTruthy()
  })

  it('asks for a 6-digit PIN before opening Meta for a number that is not on WhatsApp', () => {
    render(<LinkPanel connection={BASE_CONNECTION} me={owner} onLinked={vi.fn()} />)
    fireEvent.click(screen.getByText("Use a number that isn't on WhatsApp"))
    expect(screen.getByLabelText('Choose a 6-digit PIN')).toBeTruthy()
    fireEvent.click(screen.getByText('Link WhatsApp'))
    expect(screen.getByText('Choose a 6-digit PIN for this number first.')).toBeTruthy()
  })

  it('warns when the store already sends from an assigned number', () => {
    render(<LinkPanel connection={{ ...BASE_CONNECTION, otherProvider: { provider: 'twilio', number: '+18722704479' } }} me={owner} onLinked={vi.fn()} />)
    expect(screen.getByText(/\+18722704479/)).toBeTruthy()
  })
})
