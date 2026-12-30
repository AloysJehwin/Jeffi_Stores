import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, cleanup, fireEvent, waitFor } from '@testing-library/react'
import TemplatePicker from '@/components/admin/support/TemplatePicker'
import { resetTemplateCache, fillBody, variableKeys } from '@/components/admin/support/templates'

const TEMPLATES = [
  { slug: 'order/update', name: 'Order update', body: 'Hi {{1}}, order {{2}} is on its way.', variables: ['customer_name', 'order_number'], category: 'UTILITY', header: null, approved: true },
  { slug: 'promo/new', name: 'New arrivals', body: 'Hello {{1}}, see what is new.', variables: ['customer_name'], category: 'UTILITY', header: null, approved: false },
]

beforeEach(() => {
  resetTemplateCache()
  vi.stubGlobal('fetch', vi.fn(() => Promise.resolve(new Response(JSON.stringify({ provider: 'meta', templates: TEMPLATES }), { status: 200 }))))
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

const open = async () => {
  fireEvent.focus(await screen.findByLabelText('Search templates'))
}

describe('TemplatePicker', () => {
  it('lists unapproved templates disabled with the approval hint', async () => {
    render(<TemplatePicker onSend={vi.fn()} />)
    await open()
    expect(await screen.findByText('waiting for Meta approval')).toBeTruthy()
    expect((screen.getByText('New arrivals').closest('button') as HTMLButtonElement).disabled).toBe(true)
    expect((screen.getByText('Order update').closest('button') as HTMLButtonElement).disabled).toBe(false)
  })

  it('prefills {{1}} with the first name, previews, and sends the filled variables by name', async () => {
    const onSend = vi.fn().mockResolvedValue(true)
    render(<TemplatePicker onSend={onSend} customerName="Asha Verma" />)
    await open()
    fireEvent.click(await screen.findByText('Order update'))
    expect((screen.getByLabelText('Variable 1') as HTMLInputElement).value).toBe('Asha')
    expect(screen.getByTestId('template-preview').textContent).toBe('Hi Asha, order {{2}} is on its way.')
    const send = screen.getByText('Send template').closest('button') as HTMLButtonElement
    expect(send.disabled).toBe(true)
    fireEvent.change(screen.getByLabelText('Variable 2'), { target: { value: 'ORD-9' } })
    expect(screen.getByTestId('template-preview').textContent).toBe('Hi Asha, order ORD-9 is on its way.')
    fireEvent.click(send)
    await waitFor(() => expect(onSend).toHaveBeenCalledWith('order/update', { customer_name: 'Asha', order_number: 'ORD-9' }))
  })

  it('preselects an approved initial template with its values, never an unapproved one', async () => {
    const onSend = vi.fn().mockResolvedValue(true)
    render(<TemplatePicker onSend={onSend} initialSlug="order/update" initialValues={{ '1': 'Asha', '2': 'ORD-9' }} />)
    await waitFor(() => expect(screen.getByTestId('template-preview').textContent).toBe('Hi Asha, order ORD-9 is on its way.'))
    fireEvent.click(screen.getByText('Send template'))
    await waitFor(() => expect(onSend).toHaveBeenCalledWith('order/update', { customer_name: 'Asha', order_number: 'ORD-9' }))
    cleanup()
    render(<TemplatePicker onSend={vi.fn()} initialSlug="promo/new" initialValues={{ '1': 'Asha' }} />)
    // The placeholder switches from "loading" to the search label once the list is in.
    const input = screen.getByLabelText('Search templates') as HTMLInputElement
    await waitFor(() => expect(input.placeholder).toBe('Search templates'))
    expect(screen.queryByTestId('template-preview')).toBeNull()
  })

  it('blocks Send with the given reason', async () => {
    render(<TemplatePicker onSend={vi.fn()} blocked="Enter the number first" />)
    expect(await screen.findByText('Enter the number first')).toBeTruthy()
  })
})

describe('TemplatePicker in a support inbox', () => {
  const answer = (templates: unknown[]) =>
    vi.stubGlobal('fetch', vi.fn(() => Promise.resolve(new Response(JSON.stringify({ provider: 'meta', templates }), { status: 200 }))))
  const REPLY = { slug: 'support/reply', name: 'Reply template', body: 'Message from Support: {{1}}', variables: ['message'], category: 'UTILITY', header: null, approved: true }
  const SALE = { slug: 'promo/sale', name: 'Sale offer', body: 'Big sale this week.', variables: [], category: 'MARKETING', header: null, approved: true }

  it('loads its own source and leaves out templates still waiting for approval', async () => {
    const source = '/api/admin/ecom/support/templates?number=team'
    render(<TemplatePicker onSend={vi.fn()} source={source} approvedOnly />)
    await open()
    expect(await screen.findByText('Order update')).toBeTruthy()
    expect(fetch).toHaveBeenCalledWith(source)
    expect(screen.queryByText('New arrivals')).toBeNull()
    expect(screen.queryByText('waiting for Meta approval')).toBeNull()
  })

  it("says why an approved template can't be sent here and keeps it from being picked", async () => {
    answer([...TEMPLATES, SALE])
    render(<TemplatePicker onSend={vi.fn()} unavailable={tpl => (tpl.category === 'MARKETING' ? 'Needs their agreement to marketing' : null)} />)
    await open()
    expect(await screen.findByText('Needs their agreement to marketing')).toBeTruthy()
    expect(screen.getByText('Sale offer').closest('[role="option"]')?.getAttribute('aria-disabled')).toBe('true')
    expect((screen.getByText('Sale offer').closest('button') as HTMLButtonElement).disabled).toBe(true)
    expect(screen.getByText('Order update').closest('[role="option"]')?.getAttribute('aria-disabled')).toBe('false')
    fireEvent.click(screen.getByText('Sale offer'))
    expect(screen.queryByTestId('template-preview')).toBeNull()
  })

  it('lists the free-text entry first and selected, and sends the words through it', async () => {
    answer([REPLY, ...TEMPLATES])
    const onSend = vi.fn()
    const leadSend = vi.fn().mockResolvedValue(true)
    const lead = (value: string) => ({ name: 'Your words', hint: 'Sent in the reply template', value, field: <textarea aria-label="Words" readOnly value={value} />, previewSlug: 'support/reply', onSend: leadSend })
    const { rerender } = render(<TemplatePicker onSend={onSend} lead={lead('')} />)
    const input = (await screen.findByLabelText('Search templates')) as HTMLInputElement
    expect(input.value).toBe('Your words')
    expect(screen.getByLabelText('Words')).toBeTruthy()
    const send = screen.getByText('Send template').closest('button') as HTMLButtonElement
    expect(send.disabled).toBe(true)
    rerender(<TemplatePicker onSend={onSend} lead={lead('The store is back up')} />)
    await waitFor(() => expect(screen.getByTestId('template-preview').textContent).toBe('Message from Support: The store is back up'))
    fireEvent.click(send)
    await waitFor(() => expect(leadSend).toHaveBeenCalledWith('The store is back up'))
    expect(onSend).not.toHaveBeenCalled()
    fireEvent.focus(input)
    const options = screen.getAllByRole('option')
    expect(options[0].textContent).toContain('Your words')
    expect(options[0].getAttribute('aria-selected')).toBe('true')
    // The template the words go out in is not listed again.
    expect(screen.queryByText('Reply template')).toBeNull()
    fireEvent.click(screen.getByText('Order update'))
    expect(screen.queryByLabelText('Words')).toBeNull()
    fireEvent.focus(input)
    fireEvent.click(screen.getByText('Your words'))
    expect(screen.getByLabelText('Words')).toBeTruthy()
    expect(input.value).toBe('Your words')
  })

  it('closes its list on Escape without closing what holds it', async () => {
    const outer = vi.fn()
    render(
      <div onKeyDown={outer}>
        <TemplatePicker onSend={vi.fn()} />
      </div>
    )
    await open()
    const input = screen.getByLabelText('Search templates')
    expect(screen.getByRole('listbox')).toBeTruthy()
    fireEvent.keyDown(input, { key: 'Escape' })
    expect(screen.queryByRole('listbox')).toBeNull()
    expect(outer).not.toHaveBeenCalled()
    // Closed: the next Escape is the holder's.
    fireEvent.keyDown(input, { key: 'Escape' })
    expect(outer).toHaveBeenCalledTimes(1)
  })
})

describe('template helpers', () => {
  it('falls back to placeholder tokens when names do not line up', () => {
    expect(variableKeys({ body: 'a {{1}} b {{2}}', variables: [] })).toEqual(['1', '2'])
    expect(fillBody('a {{1}} b {{2}}', { '1': 'x' })).toBe('a x b {{2}}')
  })
})
