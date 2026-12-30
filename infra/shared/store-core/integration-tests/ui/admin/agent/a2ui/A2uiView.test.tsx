import { describe, it, expect, vi } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'

const push = vi.fn()
vi.mock('next/navigation', () => ({ useRouter: () => ({ push }) }))
vi.mock('@/components/admin/product-preview/ProductPreview', () => ({ useProductPreview: () => null }))
vi.mock('@/components/ui/CopySku', () => ({ default: ({ sku }: any) => <i data-testid="copy">{sku}</i> }))

import A2uiView from '@/components/admin/agent/a2ui/A2uiView'
import { chatCatalog, openSafe, setAppNavigator } from '@/components/admin/agent/a2ui/catalog'
import SimpleMarkdown from '@/components/admin/agent/a2ui/markdown'
import Surface from '@/components/admin/agent/a2ui/Surface'
import { button, event, surface, text } from '@/lib/admin-agent/a2ui/build'
import { confirmationSurface } from '@/lib/admin-agent/a2ui/confirmation'
import { toDisplayBlocks } from '@/lib/admin-agent/a2ui/from-blocks'
import type { A2uiBlock } from '@/lib/admin-agent/a2ui/protocol'
import { COMPONENT_NAMES } from '@/lib/admin-agent/a2ui/validate'

const messagesOf = (block: Record<string, unknown>) => (toDisplayBlocks([block], 'model')[0] as A2uiBlock).messages
const action: any = { id: 'a1', kind: 'create_quotation', payload: {}, confirmation: 'Create this quotation?', status: 'proposed' }

describe('A2uiView', () => {
  it('draws a confirmation and reports the decision for its own change', async () => {
    const onIntent = vi.fn()
    render(<A2uiView messages={confirmationSurface(action, { canDecide: true })} decides="a1" onIntent={onIntent} />)
    expect(await screen.findByText('Create this quotation?')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: /Approve/ }))
    await waitFor(() => expect(onIntent).toHaveBeenCalledWith({ type: 'decide', decision: 'approve', actionId: 'a1' }))
  })

  it('ignores a decision on a surface that was not built for the change', async () => {
    const onIntent = vi.fn()
    render(<A2uiView messages={confirmationSurface(action, { canDecide: true })} onIntent={onIntent} />)
    fireEvent.click(await screen.findByRole('button', { name: /Reject/ }))
    await new Promise(r => setTimeout(r, 20))
    expect(onIntent).not.toHaveBeenCalled()
  })

  it('refuses to draw a model surface that tries to approve', () => {
    const messages = surface({ kind: 't', origin: 'model', root: button('Approve', event('approve_action', { actionId: 'a1' })) })
    render(<A2uiView messages={messages} decides="a1" />)
    expect(screen.getByText('This part of the reply could not be shown.')).toBeInTheDocument()
    expect(screen.queryByRole('button')).toBeNull()
  })

  it('collects a form, sends it once and locks it', async () => {
    const onIntent = vi.fn()
    render(<A2uiView messages={messagesOf({ type: 'form', intent: 'Create a coupon', fields: [{ label: 'Code', input: 'text', required: true }] })} onIntent={onIntent} />)
    const submit = await screen.findByRole('button', { name: 'Continue' })
    expect(submit).toBeDisabled()
    fireEvent.change(screen.getByLabelText('Code'), { target: { value: 'SAVE10' } })
    await waitFor(() => expect(submit).toBeEnabled())
    fireEvent.click(submit)
    await waitFor(() => expect(onIntent).toHaveBeenCalledWith({ type: 'send', text: 'Form "Create a coupon" filled in:\n- Code: SAVE10' }))
    await waitFor(() => expect(submit).toBeDisabled())
  })

  it('opens panel links through the router', async () => {
    render(<A2uiView messages={messagesOf({ type: 'link_button', label: 'Open orders', href: '/admin/orders' })} />)
    const link = await screen.findByRole('link', { name: 'Open orders' })
    expect(link).toHaveAttribute('href', '/admin/orders')
    fireEvent.click(link)
    expect(push).toHaveBeenCalledWith('/admin/orders')
  })

  it('loads on demand through Surface', async () => {
    render(<Surface messages={surface({ kind: 't', origin: 'server', root: text('Loaded surface') })} />)
    expect(await screen.findByText('Loaded surface', undefined, { timeout: 5000 })).toBeInTheDocument()
  })
})

describe('chat catalog', () => {
  it('draws exactly the components the validator allows', () => {
    expect([...chatCatalog.components.keys()].sort()).toEqual([...COMPONENT_NAMES].sort())
  })

  it('opens nothing but panel paths and https', () => {
    const navigate = vi.fn()
    const open = vi.spyOn(window, 'open').mockImplementation(() => null)
    setAppNavigator(navigate)
    openSafe('javascript:alert(1)')
    openSafe('/api/admin/export')
    openSafe('/admin/orders')
    openSafe('https://docs.example/a')
    expect(navigate.mock.calls).toEqual([['/admin/orders']])
    expect(open.mock.calls).toEqual([['https://docs.example/a', '_blank', 'noopener,noreferrer']])
  })
})

describe('SimpleMarkdown', () => {
  it('formats emphasis and code, and leaves links and HTML as text', () => {
    const { container } = render(<SimpleMarkdown text={'**Bold** `SKU-1` [x](javascript:alert(1)) <img src=y>'} />)
    expect(screen.getByText('Bold').tagName).toBe('STRONG')
    expect(screen.getByTestId('copy')).toHaveTextContent('SKU-1')
    expect(container.querySelector('a, img')).toBeNull()
    expect(container).toHaveTextContent('[x](javascript:alert(1))')
  })
})
