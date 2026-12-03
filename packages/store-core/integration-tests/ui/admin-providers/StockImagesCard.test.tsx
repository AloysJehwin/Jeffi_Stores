import { describe, it, expect, afterEach, vi } from 'vitest'
import { render, screen, fireEvent, within } from '@testing-library/react'
import { mockApi, writes } from './fixtures'

// Stock images (flagship): which Pexels and Pixabay secrets are set, and a test. No key is typed here.

import StockImagesCard, { STOCK_URL } from '@/components/admin/providers/StockImagesCard'

afterEach(() => vi.unstubAllGlobals())

const row = (name: string) => screen.getByText(name).closest('li') as HTMLElement

describe('StockImagesCard', () => {
  it('shows which libraries have a key, its secret name and where to get one', async () => {
    mockApi(() => ({ keys: { pexels: false, pixabay: true } }))
    render(<StockImagesCard canWrite />)
    expect(await screen.findByText('No key: stock search skips it')).toBeInTheDocument()
    expect(row('Pixabay')).toHaveTextContent('Key set')
    expect(row('Pixabay')).toHaveTextContent('PIXABAY_API_KEY')
    expect(within(row('Pexels')).getByRole('link', { name: 'pexels.com/api' })).toHaveAttribute('href', 'https://www.pexels.com/api/')
    expect(within(row('Pexels')).queryByRole('button')).toBeNull()
    expect(screen.queryByRole('textbox')).toBeNull()
    expect(screen.queryByLabelText('Pexels API key')).toBeNull()
  })

  it('tests the key in the secrets', async () => {
    const calls = mockApi(() => ({ keys: { pexels: false, pixabay: true } }), {
      [`POST ${STOCK_URL}`]: { body: { ok: true, message: 'Pixabay accepted the key.' } },
    })
    render(<StockImagesCard canWrite />)
    fireEvent.click(await screen.findByRole('button', { name: 'Test' }))
    expect(await screen.findByText('Pixabay accepted the key.')).toBeInTheDocument()
    expect(writes(calls)).toEqual([{ url: STOCK_URL, method: 'POST', body: { action: 'test', provider: 'pixabay' } }])
  })

  it('has no test button without settings:write', async () => {
    mockApi(() => ({ keys: { pexels: true, pixabay: false } }))
    render(<StockImagesCard canWrite={false} />)
    expect(await screen.findByText('Key set')).toBeInTheDocument()
    expect(screen.queryByRole('button')).toBeNull()
  })

  it('says when the keys could not be loaded', async () => {
    mockApi(() => ({}), { [`GET ${STOCK_URL}`]: { status: 403, body: { error: 'Insufficient permissions' } } })
    render(<StockImagesCard canWrite />)
    expect(await screen.findByText('Insufficient permissions')).toBeInTheDocument()
  })
})
