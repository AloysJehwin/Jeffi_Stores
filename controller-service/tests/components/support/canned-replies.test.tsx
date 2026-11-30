import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest'
import { render, cleanup, waitFor, screen, fireEvent } from '@testing-library/react'
import CannedReplies from '@controller/components/controller/support/CannedReplies'

const fetchMock = vi.fn<(...a: any[]) => any>()
const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status })
const R = { id: 'k1', title: 'Restart steps', body: 'Please restart the store.', updatedAt: '2026-11-29T00:00:00Z' }

beforeEach(() => {
  fetchMock.mockReset().mockImplementation(async (url: string, init?: RequestInit) => {
    const m = init?.method ?? 'GET'
    if (m === 'POST') return json({ reply: { ...R, id: 'k2', ...JSON.parse(String(init?.body)) } }, 201)
    if (m === 'PATCH') return json({ reply: { ...R, ...JSON.parse(String(init?.body)) } })
    if (m === 'DELETE') return json({ ok: true })
    return json({ replies: [R] })
  })
  vi.stubGlobal('fetch', fetchMock)
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

describe('CannedReplies', () => {
  it('lists replies', async () => {
    render(<CannedReplies />)
    expect(await screen.findByText('Restart steps')).toBeTruthy()
    expect(screen.getByText('Please restart the store.')).toBeTruthy()
  })

  it('shows the empty state', async () => {
    fetchMock.mockImplementation(async () => json({ replies: [] }))
    render(<CannedReplies />)
    expect(await screen.findByText('No canned replies yet')).toBeTruthy()
  })

  it('adds a reply', async () => {
    render(<CannedReplies />)
    await screen.findByText('Restart steps')
    fireEvent.click(screen.getByRole('button', { name: /Add reply/ }))
    fireEvent.change(await screen.findByLabelText('Title'), { target: { value: 'Billing' } })
    fireEvent.change(screen.getByLabelText('Reply'), { target: { value: 'Billing info.' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    const post = await waitFor(() => {
      const c = fetchMock.mock.calls.find(([, i]) => i?.method === 'POST')
      expect(c).toBeTruthy()
      return c!
    })
    expect(post[0]).toBe('/api/admin/ecom/support/canned')
    expect(JSON.parse(post[1].body)).toEqual({ title: 'Billing', body: 'Billing info.' })
    expect(await screen.findByText('Billing info.')).toBeTruthy()
  })

  it('edits a reply', async () => {
    render(<CannedReplies />)
    fireEvent.click(await screen.findByRole('button', { name: 'Edit Restart steps' }))
    fireEvent.change(await screen.findByLabelText('Title'), { target: { value: 'Restart v2' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(fetchMock.mock.calls.some(([u, i]) => i?.method === 'PATCH' && String(u).endsWith('/canned/k1'))).toBe(true))
    expect(await screen.findByText('Restart v2')).toBeTruthy()
  })

  it('deletes after confirming', async () => {
    render(<CannedReplies />)
    fireEvent.click(await screen.findByRole('button', { name: 'Delete Restart steps' }))
    expect(fetchMock.mock.calls.some(([, i]) => i?.method === 'DELETE')).toBe(false)
    fireEvent.click(screen.getByRole('button', { name: 'Confirm delete' }))
    await waitFor(() => expect(fetchMock.mock.calls.some(([u, i]) => i?.method === 'DELETE' && String(u).endsWith('/canned/k1'))).toBe(true))
    await waitFor(() => expect(screen.queryByText('Restart steps')).toBeNull())
  })

  it('shows a save error in the dialog', async () => {
    render(<CannedReplies />)
    fireEvent.click(await screen.findByRole('button', { name: 'Edit Restart steps' }))
    fetchMock.mockImplementationOnce(async () => json({ error: 'Title taken' }, 400))
    fireEvent.click(await screen.findByRole('button', { name: 'Save' }))
    expect(await screen.findByText('Title taken')).toBeTruthy()
  })
})
