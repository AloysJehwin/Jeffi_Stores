import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'

const auth = vi.hoisted(() => ({ user: null as any }))
vi.mock('@/contexts/AuthContext', () => ({ useAuth: () => auth }))

import WithdrawalClient from '@storefront/app/(marketing)/withdrawal/WithdrawalClient'

// The withdrawal form: name, order, items and an email, no reason; the receipt repeats what was sent and when.

const fetchMock = vi.fn()
const field = (label: string) => screen.getByLabelText(label) as HTMLInputElement
const type = (label: string, value: string) => fireEvent.change(field(label), { target: { value } })
const confirm = () => fireEvent.click(screen.getByRole('button', { name: 'Confirm withdrawal' }))

beforeEach(() => {
  auth.user = null
  fetchMock.mockReset()
  vi.stubGlobal('fetch', fetchMock)
})

describe('WithdrawalClient', () => {
  it('asks for name, order, items and email, and for no reason', () => {
    render(<WithdrawalClient />)
    expect(field('Your name')).toBeRequired()
    expect(field('Order number')).toBeRequired()
    expect(field('Items')).not.toBeRequired()
    expect(field('Email for the confirmation')).toHaveAttribute('type', 'email')
    expect(screen.queryByLabelText(/reason/i)).not.toBeInTheDocument()
    expect(document.querySelectorAll('input, textarea, select')).toHaveLength(4)
  })

  it('fills in a signed-in shopper’s name and email', () => {
    auth.user = { id: 'u1', email: 'asha@example.com', firstName: 'Asha', lastName: 'Rao' }
    render(<WithdrawalClient />)
    expect(field('Your name')).toHaveValue('Asha Rao')
    expect(field('Email for the confirmation')).toHaveValue('asha@example.com')
  })

  it('sends the declaration and shows what was received and when', async () => {
    fetchMock.mockResolvedValue({ ok: true, status: 200, json: async () => ({ ok: true, received: '24 December 2026, 21:30 CET' }) })
    render(<WithdrawalClient />)
    type('Your name', ' Asha Rao ')
    type('Order number', '#1042')
    type('Email for the confirmation', 'asha@example.com')
    confirm()

    expect(await screen.findByText('We received your withdrawal')).toBeInTheDocument()
    const [url, init] = fetchMock.mock.calls[0]
    expect(url).toBe('/api/withdrawal')
    expect(JSON.parse(init.body)).toEqual({ name: 'Asha Rao', order: '#1042', items: '', email: 'asha@example.com', locale: 'en' })
    expect(screen.getByRole('status')).toHaveTextContent('Received on 24 December 2026, 21:30 CET.')
    expect(screen.getByText('The whole order')).toBeInTheDocument()
    expect(screen.getByText('A confirmation of receipt is on its way to asha@example.com.')).toBeInTheDocument()
  })

  it('says so when there were too many attempts, and keeps the form', async () => {
    fetchMock.mockResolvedValue({ ok: false, status: 429, json: async () => ({}) })
    render(<WithdrawalClient />)
    type('Your name', 'Asha')
    type('Order number', '1042')
    type('Email for the confirmation', 'asha@example.com')
    confirm()

    expect(await screen.findByRole('alert')).toHaveTextContent('Too many attempts from this connection.')
    await waitFor(() => expect(screen.getByRole('button', { name: 'Confirm withdrawal' })).not.toBeDisabled())
    expect(field('Order number')).toHaveValue('1042')
  })
})
