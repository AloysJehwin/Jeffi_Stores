import { describe, it, expect, afterEach, vi } from 'vitest'
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react'
import { mockApi, writes } from './fixtures'

// Stock images (flagship): Pexels and Pixabay keys entered here, stored encrypted, never shown again.

import StockImagesCard, { STOCK_URL } from '@/components/admin/providers/StockImagesCard'

afterEach(() => vi.unstubAllGlobals())

const row = (name: string) => screen.getByText(name).closest('li') as HTMLElement

describe('StockImagesCard', () => {
  it('shows which libraries have a key, with where to get one', async () => {
    mockApi(() => ({ keys: { pexels: false, pixabay: true } }))
    render(<StockImagesCard canWrite />)
    expect(await screen.findByText('No key: stock search skips it')).toBeInTheDocument()
    expect(row('Pixabay')).toHaveTextContent('Key set')
    expect(within(row('Pexels')).getByRole('link', { name: 'pexels.com/api' })).toHaveAttribute('href', 'https://www.pexels.com/api/')
    expect(within(row('Pixabay')).getByRole('button', { name: 'Replace' })).toBeDisabled()
  })

  it('saves a pasted key through the check, then clears the field', async () => {
    const calls = mockApi(() => ({ keys: { pexels: false, pixabay: false } }), {
      [`POST ${STOCK_URL}`]: { body: { ok: true, message: 'Pexels accepted the key.', keys: { pexels: true, pixabay: false } } },
    })
    render(<StockImagesCard canWrite />)
    const input = await screen.findByLabelText('Pexels API key')
    expect(input).toHaveAttribute('type', 'password')
    fireEvent.change(input, { target: { value: ' test-fake-key-1234 ' } })
    fireEvent.click(within(row('Pexels')).getByRole('button', { name: 'Save' }))
    expect(await screen.findByText('Pexels accepted the key.')).toBeInTheDocument()
    expect(writes(calls)).toEqual([{ url: STOCK_URL, method: 'POST', body: { action: 'save', provider: 'pexels', key: 'test-fake-key-1234' } }])
    await waitFor(() => expect(row('Pexels')).toHaveTextContent('Key set'))
    expect(screen.getByLabelText('Pexels API key')).toHaveValue('')
  })

  it('shows the provider rejecting a key', async () => {
    mockApi(() => ({ keys: { pexels: false, pixabay: false } }), { [`POST ${STOCK_URL}`]: { status: 400, body: { error: 'Pexels rejected the key.' } } })
    render(<StockImagesCard canWrite />)
    fireEvent.change(await screen.findByLabelText('Pexels API key'), { target: { value: 'test-fake-bad-key' } })
    fireEvent.click(within(row('Pexels')).getByRole('button', { name: 'Save' }))
    expect(await screen.findByText('Pexels rejected the key.')).toBeInTheDocument()
  })

  it('tests and removes a stored key', async () => {
    const calls = mockApi(() => ({ keys: { pexels: false, pixabay: true } }), {
      [`POST ${STOCK_URL}`]: { body: { ok: true, message: 'Pixabay accepted the key.', keys: { pexels: false, pixabay: true } } },
    })
    render(<StockImagesCard canWrite />)
    fireEvent.click(await within(await screen.findByRole('list', { name: 'Stock photo libraries' })).findByRole('button', { name: 'Test' }))
    expect(await screen.findByText('Pixabay accepted the key.')).toBeInTheDocument()
    fireEvent.click(within(row('Pixabay')).getByRole('button', { name: 'Remove' }))
    await waitFor(() => expect(writes(calls).map(c => c.body)).toEqual([{ action: 'test', provider: 'pixabay' }, { action: 'remove', provider: 'pixabay' }]))
  })

  it('is read-only without settings:write', async () => {
    mockApi(() => ({ keys: { pexels: true, pixabay: false } }))
    render(<StockImagesCard canWrite={false} />)
    expect(await screen.findByText('Key set')).toBeInTheDocument()
    expect(screen.queryByRole('textbox')).toBeNull()
    expect(screen.queryByLabelText('Pexels API key')).toBeNull()
    expect(screen.queryByRole('button')).toBeNull()
  })

  it('says when the keys could not be loaded', async () => {
    mockApi(() => ({}), { [`GET ${STOCK_URL}`]: { status: 403, body: { error: 'Insufficient permissions' } } })
    render(<StockImagesCard canWrite />)
    expect(await screen.findByText('Insufficient permissions')).toBeInTheDocument()
  })
})
