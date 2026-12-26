import { beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'

const m = vi.hoisted(() => ({ showToast: vi.fn(), refreshUser: vi.fn(async () => {}) }))
vi.mock('@/contexts/ToastContext', () => ({ useToast: () => ({ showToast: m.showToast }) }))
vi.mock('@/contexts/AuthContext', () => ({ useAuth: () => ({ refreshUser: m.refreshUser }) }))

import OrderUpdatesField from '@storefront/app/(storefront)/account/(home)/OrderUpdatesField'

const updates = { channel: 'email' as const, offered: ['sms' as const, 'whatsapp' as const], reachable: ['sms' as const] }
const answer = (ok: boolean, body: object) => vi.stubGlobal('fetch', vi.fn(async () => ({ ok, json: async () => body })))
const pick = (label: string) => {
  fireEvent.click(screen.getByRole('combobox', { name: /Order updates/ }))
  fireEvent.click(screen.getByRole('option', { name: label }))
}

beforeEach(() => vi.clearAllMocks())

describe('OrderUpdatesField', () => {
  it('offers the channels that reach the shopper, and saves the choice', async () => {
    answer(true, {})
    render(<OrderUpdatesField updates={updates} verified />)
    fireEvent.click(screen.getByRole('combobox', { name: /Order updates/ }))
    expect(screen.getAllByRole('option').map(o => o.textContent)).toEqual(['By email', 'By email and SMS'])
    fireEvent.click(screen.getByRole('option', { name: 'By email and SMS' }))
    await waitFor(() => expect(m.refreshUser).toHaveBeenCalled())
    expect(JSON.parse((vi.mocked(fetch).mock.calls[0][1] as any).body)).toEqual({ notificationChannel: 'sms' })
    expect(m.showToast).toHaveBeenCalledWith(expect.any(String), 'success')
  })

  it('says why a choice was refused', async () => {
    answer(false, { error: 'No SMS to this number' })
    render(<OrderUpdatesField updates={updates} verified />)
    pick('By email and SMS')
    await waitFor(() => expect(m.showToast).toHaveBeenCalledWith('No SMS to this number', 'error'))
    expect(m.refreshUser).not.toHaveBeenCalled()
  })

  it('asks for a verified phone first, or says the store does not reach it', () => {
    const { rerender } = render(<OrderUpdatesField updates={{ ...updates, reachable: [] }} verified={false} />)
    expect(screen.getByText(/by SMS or WhatsApp too, add and verify your phone number/)).toBeInTheDocument()
    expect(screen.getByRole('combobox', { name: /Order updates/ })).toBeDisabled()
    rerender(<OrderUpdatesField updates={{ ...updates, reachable: [] }} verified />)
    expect(screen.getByText(/can't send SMS or WhatsApp messages to your phone number/)).toBeInTheDocument()
  })
})
