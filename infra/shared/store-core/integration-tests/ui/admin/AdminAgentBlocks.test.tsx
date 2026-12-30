import { describe, it, expect, vi } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'

// Surfaces are drawn by A2uiView (tested on its own); here each one shows its text and can answer.
vi.mock('@/components/admin/agent/a2ui/Surface', () => ({
  default: ({ messages, onIntent, locked }: any) => (
    <div data-testid="surface" data-locked={String(!!locked)}>
      {JSON.stringify(messages)}
      <button onClick={() => onIntent({ type: 'send', text: 'from surface' })}>send</button>
      <button onClick={() => onIntent({ type: 'pick', kind: 'customer', id: 'c1', label: 'Asha' })}>pick</button>
      <button onClick={() => onIntent({ type: 'decide', decision: 'approve', actionId: 'a1' })}>decide</button>
    </div>
  ),
}))
vi.mock('@/components/admin/agent/QuotationResolver', () => ({
  default: ({ onSendMessage }: any) => <button onClick={() => onSendMessage?.('resolved')}>quotation-resolver</button>,
}))

import AdminAgentBlocks, { type UiBlock } from '@/components/admin/AdminAgentBlocks'

const r = (blocks: any[], props: Partial<React.ComponentProps<typeof AdminAgentBlocks>> = {}) =>
  render(<AdminAgentBlocks blocks={blocks as UiBlock[]} {...props} />)

const stored = {
  type: 'a2ui',
  surfaceId: 's1',
  messages: [{ version: '1.0', createSurface: { surfaceId: 's1' } }],
}

describe('AdminAgentBlocks', () => {
  it('draws surfaces as they are', () => {
    r([stored])
    expect(screen.getByTestId('surface')).toHaveTextContent('"surfaceId":"s1"')
  })

  it('turns blocks from older chats into surfaces', () => {
    r([
      { type: 'heading', value: 'Orders' },
      { type: 'card', title: 'INV-7' },
      { type: 'document', kind: 'invoice', title: 'DOC-1' },
      { type: 'mystery' },
    ])
    const surfaces = screen.getAllByTestId('surface')
    expect(surfaces).toHaveLength(4)
    expect(surfaces[0]).toHaveTextContent('## Orders')
    expect(surfaces[1]).toHaveTextContent('INV-7')
    expect(surfaces[2]).toHaveTextContent('DOC-1')
    expect(surfaces[3]).toHaveTextContent('Unsupported block: mystery')
    expect(surfaces[0]).toHaveTextContent('"origin":"model"')
  })

  it('routes answers to the chat and never decides a change', () => {
    const send = vi.fn()
    const pick = vi.fn()
    r([stored], { onSendMessage: send, onPickOption: pick })
    fireEvent.click(screen.getByRole('button', { name: 'send' }))
    fireEvent.click(screen.getByRole('button', { name: 'pick' }))
    fireEvent.click(screen.getByRole('button', { name: 'decide' }))
    expect(send.mock.calls).toEqual([['from surface']])
    expect(pick.mock.calls).toEqual([['customer', { id: 'c1', label: 'Asha' }]])
  })

  it('locks surfaces and drops old pickers once answered', () => {
    const picker = { type: 'choice_picker', choice_kind: 'customer', options: [{ id: 'c1', label: 'Asha' }] }
    const open = r([picker])
    expect(screen.getByTestId('surface')).toHaveTextContent('Asha')
    open.unmount()
    r([picker, stored], { pickerResolved: true })
    expect(screen.getAllByTestId('surface')).toHaveLength(1)
    expect(screen.getByTestId('surface')).toHaveAttribute('data-locked', 'true')
  })

  it('keeps the quotation resolver as its own component', () => {
    const send = vi.fn()
    r([{ type: 'quotation_resolver', lines: [] }], { onSendMessage: send })
    fireEvent.click(screen.getByText('quotation-resolver'))
    expect(send).toHaveBeenCalledWith('resolved')
    expect(screen.queryByTestId('surface')).toBeNull()
  })

  it('renders nothing for an empty list', () => {
    const { container } = r([])
    expect(container.querySelector('.space-y-3')!.children).toHaveLength(0)
  })
})
