import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, fireEvent, within, cleanup } from '@testing-library/react'
import { Plus } from 'lucide-react'
import { LOCALES } from '@jeffi/i18n'
import { loadMessages } from '@jeffi/i18n/load'
import { ActionButton, DetailHeader, CopyValue, type KitAction } from '@/components/admin/kit/actions'

// next/link -> anchor; the confirm + write-scope contexts are mocked so the button logic runs
// without providers. useCanWrite returns `allow` from the module-level flag; useConfirm resolves
// `confirmResult`.
vi.mock('next/link', () => ({
  default: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}))

let allow = true
let confirmResult = true
vi.mock('@/contexts/AdminScopesContext', () => ({ useCanWrite: () => allow }))
vi.mock('@/contexts/ConfirmContext', () => ({ useConfirm: () => () => Promise.resolve(confirmResult) }))

describe('ActionButton (render + branches)', () => {
  it('renders a link when href is set and the action is enabled', () => {
    const action: KitAction = { label: 'New', href: '/admin/x/new', icon: Plus }
    render(<ActionButton action={action} />)
    const link = screen.getByRole('link', { name: /New/ })
    expect(link).toHaveAttribute('href', '/admin/x/new')
  })

  it('fires onClick for a button action', async () => {
    const onClick = vi.fn<(...a: any[]) => any>()
    render(<ActionButton action={{ label: 'Run', onClick }} />)
    fireEvent.click(screen.getByRole('button', { name: 'Run' }))
    await vi.waitFor(() => expect(onClick).toHaveBeenCalledTimes(1))
  })

  it('disables the button (not a link) when scope is denied', () => {
    allow = false
    render(<ActionButton action={{ label: 'Delete', href: '/x', onClick: () => {}, scope: 'orders.write' }} />)
    const btn = screen.getByRole('button', { name: 'Delete' })
    expect(btn).toBeDisabled()
    expect(screen.queryByRole('link')).toBeNull()
    allow = true
  })

  it('skips onClick when the confirm dialog is cancelled', async () => {
    confirmResult = false
    const onClick = vi.fn<(...a: any[]) => any>()
    render(<ActionButton action={{ label: 'Wipe', onClick, confirm: 'Sure?' }} />)
    fireEvent.click(screen.getByRole('button', { name: 'Wipe' }))
    await Promise.resolve()
    await Promise.resolve()
    expect(onClick).not.toHaveBeenCalled()
    confirmResult = true
  })

  it('respects an explicit disabled flag', () => {
    render(<ActionButton action={{ label: 'Nope', onClick: () => {}, disabled: true }} />)
    expect(screen.getByRole('button', { name: 'Nope' })).toBeDisabled()
  })
})

describe('DetailHeader (render)', () => {
  it('renders title, subtitle, back link, identifiers and a primary action', () => {
    render(
      <DetailHeader
        title="Order #42"
        subtitle="Placed today"
        back={{ href: '/admin/orders', label: 'Orders' }}
        identifiers={[{ label: 'Ref', value: 'ORD-42' }]}
        primary={{ label: 'Refund', onClick: () => {} }}
      />
    )
    expect(screen.getByRole('heading', { name: 'Order #42' })).toBeInTheDocument()
    expect(screen.getByText('Placed today')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: /Orders/ })).toHaveAttribute('href', '/admin/orders')
    expect(screen.getByText('ORD-42')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Refund' })).toBeInTheDocument()
  })

  it('lets a plain title and an identifier keep their own direction', () => {
    render(<DetailHeader title="#ORD-1" identifiers={[{ label: 'Phone', value: '+49 1512 3456789' }]} />)
    expect(screen.getByText('#ORD-1').tagName).toBe('BDI')
    expect(screen.getByText('+49 1512 3456789').tagName).toBe('BDI')
  })

  it('renders a copy button for an identifier marked copy', () => {
    render(<DetailHeader title="X" identifiers={[{ label: 'Id', value: 'abc', copy: true }]} />)
    expect(screen.getByRole('button', { name: 'Copy' })).toBeInTheDocument()
  })

  it('puts the states on a line of their own after the actions, at the end side', () => {
    const { container } = render(<DetailHeader title="JS-1" status={<i>Amazon</i>} actions={<button>Generate invoice</button>} states={<><b>Confirmed</b><b>Payment: Paid</b></>} />)
    const line = screen.getByText('Confirmed').parentElement!
    expect(line.textContent).toBe('ConfirmedPayment: Paid')
    expect(line.className).toContain('justify-end')
    expect(screen.getByText('Generate invoice').compareDocumentPosition(line) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    // Where it comes from stays beside the title.
    expect(container.querySelector('h1')!.parentElement!.textContent).toBe('JS-1Amazon')
  })
})

// The phone is the width matchMedia reports: useIsMobile and the "…" fold both ask it.
describe('DetailHeader on a phone', () => {
  const realMatchMedia = window.matchMedia
  beforeEach(() => {
    window.matchMedia = ((q: string) => ({ matches: q.includes('max-width'), media: q, addEventListener() {}, removeEventListener() {} })) as any
    vi.spyOn(Element.prototype, 'getClientRects').mockReturnValue([{ width: 1, height: 1 }] as unknown as DOMRectList)
  })
  afterEach(() => {
    cleanup()
    window.matchMedia = realMatchMedia
    vi.restoreAllMocks()
  })

  it('is the title and one status line, the state that matters now and "+n"; the rest and the facts wait in "Details"', () => {
    render(
      <DetailHeader
        title="JS-1"
        subtitle="Placed today"
        identifiers={[{ label: 'Ref', value: 'ORD-42', copy: true }]}
        status={<i>Amazon</i>}
        states={<><b>Confirmed</b><b>Payment: Paid</b></>}
        primary={{ label: 'Refund', onClick: () => {} }}
        secondary={[{ label: 'Print', onClick: () => {} }]}
      />
    )
    expect(document.querySelector('[data-status-line]')!.textContent).toBe('Confirmed+2')
    expect(screen.queryByText('Payment: Paid')).toBeNull()
    expect(screen.queryByText('Amazon')).toBeNull()
    expect(document.querySelector('h1')!.parentElement!.textContent).toBe('JS-1')
    expect(screen.queryByText('Placed today')).toBeNull()
    expect(screen.queryByText('ORD-42')).toBeNull()
    const corner = document.querySelector('.action-corner')!
    expect(corner.getAttribute('data-fold')).toBe('menu')
    expect(within(corner.querySelector('[data-fold-primary]') as HTMLElement).getByRole('button', { name: 'Refund' })).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'More actions' }))
    // First in the menu, so an action that deletes stays last.
    expect(screen.getAllByRole('menuitem')[0]).toHaveTextContent('Details')
    fireEvent.click(screen.getByRole('menuitem', { name: 'Details' }))
    const sheet = screen.getByRole('dialog', { name: 'Details' })
    expect(within(sheet).getByText('Payment: Paid')).toBeTruthy()
    expect(within(sheet).getByText('Amazon')).toBeTruthy()
    expect(within(sheet).getByText('Placed today')).toBeTruthy()
    expect(within(sheet).getByText('ORD-42')).toBeTruthy()
    expect(within(sheet).getByRole('button', { name: 'Copy' })).toBeTruthy()
  })

  it('"+n" opens the same Details', () => {
    render(<DetailHeader title="X" status={<><i>Amazon</i>{false}<i>Subscription</i></>} />)
    expect(document.querySelector('[data-status-line]')!.textContent).toBe('Amazon+1')
    fireEvent.click(screen.getByRole('button', { name: 'Details: 1 more' }))
    expect(within(screen.getByRole('dialog', { name: 'Details' })).getByText('Subscription')).toBeTruthy()
  })

  it('names "Details" in every shop language', async () => {
    for (const l of LOCALES) {
      const m = (await loadMessages(l, ['admin.kit'])) as { admin: { kit: { actions: { details?: string; moreChipsLabel?: string } } } }
      expect(m.admin.kit.actions.details, l).toMatch(/\S/)
      expect(m.admin.kit.actions.moreChipsLabel, l).toContain('{count}')
    }
  })

  it('draws the letters of an avatar at the size of its small box', () => {
    render(<DetailHeader title="X" media={<div className="h-12 w-12 text-lg">AR</div>} />)
    expect(screen.getByText('AR').parentElement).toHaveClass('max-md:[&>:not(svg)]:!size-7', 'max-md:[&>:not(svg)]:!text-xs')
  })

  it('with only facts "Details" is its own button, and with no status there is no status line', () => {
    render(<DetailHeader title="X" identifiers={[{ label: 'Id', value: 'abc' }]} />)
    expect(document.querySelector('[data-status-line]')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Details' }))
    expect(within(screen.getByRole('dialog', { name: 'Details' })).getByText('abc')).toBeTruthy()
  })
})

describe('CopyValue', () => {
  it('writes the value to the clipboard on click', () => {
    const writeText = vi.fn<(...a: any[]) => any>().mockResolvedValue(undefined)
    // happy-dom may not define clipboard; install a stub.
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true })
    render(<CopyValue value="SKU-9" />)
    fireEvent.click(screen.getByRole('button', { name: 'Copy' }))
    expect(writeText).toHaveBeenCalledWith('SKU-9')
  })
})
