import { describe, it, expect, vi, afterEach } from 'vitest'
import { render, cleanup, screen, fireEvent, waitFor, within } from '@testing-library/react'

vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn() }) }))

import A2uiView from '@/components/admin/agent/a2ui/A2uiView'
import { toDisplayBlocks } from '@/lib/admin-agent/a2ui/from-blocks'
import { isA2uiBlock, type A2uiMessage } from '@/lib/admin-agent/a2ui/protocol'

function messagesOf(block: unknown): A2uiMessage[] {
  const [out] = toDisplayBlocks([block], 'server')
  if (!isA2uiBlock(out)) throw new Error('the block drew no surface')
  return out.messages
}

afterEach(cleanup)

describe('A2uiView', () => {
  it('scrolls a gallery sideways in fixed-width tiles and opens a picture large', async () => {
    const gallery = {
      type: 'gallery',
      title: 'Photos',
      images: [{ url: '/uploads/a.png', caption: 'Front' }, { url: '/uploads/b.png', caption: 'Back', entity: { kind: 'product', id: 'p1' } }],
    }
    const { container } = render(<A2uiView messages={messagesOf(gallery)} />)

    const list = await waitFor(() => {
      const found = container.querySelector('.snap-x') as HTMLElement | null
      expect(found).toBeTruthy()
      return found!
    })
    expect(list.className).toContain('overflow-x-auto')
    const tiles = Array.from(list.children) as HTMLElement[]
    expect(tiles).toHaveLength(2)
    expect(tiles.every(t => t.className.includes('shrink-0') && t.className.includes('snap-start') && t.className.includes('w-40'))).toBe(true)

    // The first tile has no entity, so its picture opens without an Open link.
    fireEvent.click(tiles[0].querySelector('button')!)
    let dialog = await screen.findByRole('dialog')
    expect(within(dialog).getByRole('img').getAttribute('src')).toBe('/uploads/a.png')
    expect(within(dialog).getByText('Front')).toBeTruthy()
    expect(within(dialog).queryByText('Open')).toBeNull()
    fireEvent.keyDown(dialog, { key: 'Escape' })
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())

    fireEvent.click(tiles[1].querySelector('button')!)
    dialog = await screen.findByRole('dialog')
    expect(within(dialog).getByText('Back')).toBeTruthy()
    expect(within(dialog).getByText('Open')).toBeTruthy()
  })

  it('opens a row’s Details in a Modal with its pairs and Open link', async () => {
    const orders = { type: 'order_list', orders: [{ id: 'o1', order_number: 'ORD-1', details: { pairs: [{ key: 'GSTIN', value: '29ABCDE1234F1Z5' }] } }] }
    render(<A2uiView messages={messagesOf(orders)} />)

    const trigger = await screen.findByText('Details')
    expect(screen.queryByRole('dialog')).toBeNull()
    fireEvent.click(trigger)
    const dialog = await screen.findByRole('dialog')
    expect(within(dialog).getByText('GSTIN')).toBeTruthy()
    expect(within(dialog).getByText('29ABCDE1234F1Z5')).toBeTruthy()
    expect(within(dialog).getByText('Open')).toBeTruthy()
  })

  it('sends a checklist once, then locks it', async () => {
    const onIntent = vi.fn(() => true)
    const checklist = { type: 'checklist', title: 'Pack', intent: 'Packing', items: [{ label: 'Invoice inside' }, { label: 'Fragile tape' }] }
    render(<A2uiView messages={messagesOf(checklist)} onIntent={onIntent} />)

    fireEvent.click(await screen.findByLabelText('Invoice inside'))
    const submit = screen.getByRole('button', { name: 'Continue' }) as HTMLButtonElement
    fireEvent.click(submit)
    expect(onIntent).toHaveBeenCalledTimes(1)
    expect(onIntent).toHaveBeenCalledWith({ type: 'send', text: 'Checklist "Packing" filled in:\n- Invoice inside: yes\n- Fragile tape: no' })

    await waitFor(() => expect(submit.disabled).toBe(true))
    fireEvent.click(submit)
    expect(onIntent).toHaveBeenCalledTimes(1)
  })
})
