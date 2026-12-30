import { describe, it, expect, vi, afterEach } from 'vitest'
import { render, cleanup, screen, fireEvent, waitFor } from '@testing-library/react'
import ApplyClient from '@controller/app/(ecom)/ecom/partners/ApplyClient'

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

function fill(type = 'Chartered accountant or accountant') {
  const set = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } })
  set('Your name', 'Asha Verma')
  set('Email', 'asha@firm.in')
  set('Phone', '9876543210')
  set('Firm or business name', 'Verma and Co')
  if (type) {
    fireEvent.click(screen.getByRole('combobox', { name: 'I am a' }))
    fireEvent.click(screen.getByRole('option', { name: type }))
  }
  set('Businesses you work with', '40')
  set('City', 'Raipur')
  set('State', 'Chhattisgarh')
}

describe('ApplyClient', () => {
  it('sends the application and replaces the form with a thank-you', async () => {
    const fetchMock = vi.fn().mockResolvedValue({ ok: true, status: 200, json: async () => ({ ok: true }) })
    vi.stubGlobal('fetch', fetchMock)
    render(<ApplyClient />)
    fill()
    fireEvent.click(screen.getByRole('button', { name: 'Send application' }))
    await waitFor(() => expect(screen.getByText('Thank you, we have your application')).toBeTruthy())
    expect(fetchMock.mock.calls[0][0]).toBe('/api/ecom/partners/apply')
    expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toMatchObject({ email: 'asha@firm.in', partnerType: 'ca', clientCount: 40, hp: '' })
  })

  it('is not sent before the kind of partner is chosen, and says so', () => {
    const fetchMock = vi.fn()
    vi.stubGlobal('fetch', fetchMock)
    render(<ApplyClient />)
    fill('')
    fireEvent.click(screen.getByRole('button', { name: 'Send application' }))
    expect(fetchMock).not.toHaveBeenCalled()
    expect(screen.getByRole('alert').textContent).toBe('This field is required')
    expect(document.activeElement).toBe(screen.getByRole('combobox', { name: 'I am a' }))
  })

  it('announces the server error and marks the field', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: false, status: 400, json: async () => ({ error: 'invalid', field: 'phone' }) }))
    render(<ApplyClient />)
    fill()
    fireEvent.click(screen.getByRole('button', { name: 'Send application' }))
    await waitFor(() => expect(screen.getByText('Some details need another look. Please check the form and try again.')).toBeTruthy())
    expect(screen.getByText('Please check this field.')).toBeTruthy()
    expect(screen.getByLabelText('Phone').getAttribute('aria-invalid')).toBe('true')
  })

  it('says so when the limit is hit or the request fails', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValueOnce({ ok: false, status: 429, json: async () => ({}) }).mockRejectedValueOnce(new Error('offline')))
    render(<ApplyClient />)
    fill()
    fireEvent.click(screen.getByRole('button', { name: 'Send application' }))
    await waitFor(() => expect(screen.getByText('Too many applications from this connection. Please try again later.')).toBeTruthy())
    fireEvent.click(screen.getByRole('button', { name: 'Send application' }))
    await waitFor(() => expect(screen.getByText('The application could not be sent. Please try again.')).toBeTruthy())
  })
})
