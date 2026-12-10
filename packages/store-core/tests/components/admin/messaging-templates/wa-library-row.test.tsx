import { describe, it, expect, vi, afterEach } from 'vitest'
import { render, screen, cleanup, fireEvent } from '@testing-library/react'
import WaLibraryRow, { type LibItem } from '@/components/admin/messaging-templates/WaLibraryRow'

const item = (over: Partial<LibItem> = {}): LibItem => ({
  slug: 'orders/ready', domain: 'orders', name: 'Order ready', use_case: 'Tell the shopper', audience: 'customer', category: 'MARKETING', lang: 'en',
  body: 'Hi {{1}}, order {{2}} is ready', samples: { '1': 'Priya' }, button_type: 'quick_reply', buttons: ['Yes', 'No'], locales: ['en', 'hi'], added: {}, ...over,
})

afterEach(cleanup)

describe('WaLibraryRow', () => {
  it('shows the name, labels, body variables with their sample, and the buttons', () => {
    render(<ul><WaLibraryRow item={item()} checked={false} onToggle={vi.fn()} /></ul>)
    expect(screen.getByText('Order ready')).toBeTruthy()
    expect(screen.getByText('Marketing')).toBeTruthy()
    expect(screen.getByText('Customer')).toBeTruthy()
    expect(screen.getByText('{{1}}').getAttribute('title')).toBe('Example: Priya')
    expect(screen.getByText('{{2}}').getAttribute('title')).toBeNull()
    expect(screen.getByText('Yes')).toBeTruthy()
    expect(screen.getByText('No')).toBeTruthy()
  })

  it('toggles on its checkbox and marks the row when checked', () => {
    const onToggle = vi.fn()
    const { container } = render(<ul><WaLibraryRow item={item()} checked onToggle={onToggle} /></ul>)
    fireEvent.click(screen.getByLabelText('Select Order ready'))
    expect(onToggle).toHaveBeenCalledTimes(1)
    expect(container.querySelector('li')!.className).toContain('bg-surface-secondary')
  })

  it('chips each added copy, an account-full hold and an unknown state included', () => {
    render(<ul><WaLibraryRow item={item({ added: { en: { state: 'installed' }, hi: { state: 'queued', held: 'account_full' }, ta: { state: 'mystery' } } })} checked={false} onToggle={vi.fn()} /></ul>)
    expect(screen.getByText('EN Added').className).toContain('muted')
    const held = screen.getByText('HI Account full')
    expect(held.className).toContain('amber')
    expect(held.getAttribute('title')).toBe('Hindi: Account full')
    expect(screen.getByText('TA mystery')).toBeTruthy()
  })
})
