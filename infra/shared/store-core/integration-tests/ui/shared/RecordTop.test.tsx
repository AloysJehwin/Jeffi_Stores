import { describe, it, expect } from 'vitest'
import { render, screen, fireEvent, within } from '@testing-library/react'
import RecordTop from '@/components/shared/RecordTop'

const chip = (text: string) => <span className="ui-badge">{text}</span>

describe('RecordTop', () => {
  it('on phones keeps the first chip and the main action on one line; "+n" opens the facts and the rest', () => {
    render(
      <RecordTop
        title="Order #A-1"
        facts={<p>Placed on 2 Dec</p>}
        icons={<a href="/invoice">Invoice</a>}
        chips={
          <>
            {chip('Shipped')}
            {false}
            {chip('Payment: paid')}
          </>
        }
        actions={<button type="button">Return</button>}
      />,
    )
    expect(screen.getByRole('heading', { name: 'Order #A-1' })).toBeInTheDocument()
    expect(screen.getByText('Placed on 2 Dec').parentElement!.className).toContain('max-md:hidden')
    const line = screen.getByText('Shipped').closest('[data-status-line]') as HTMLElement
    expect(screen.getByText('Payment: paid').parentElement!.className).toContain('max-md:hidden')
    expect(within(line).getByRole('button', { name: 'Return' }).parentElement!.className).toContain('max-md:ms-auto')
    const more = within(line).getByRole('button', { name: 'Details: 1 more' })
    expect(more).toHaveTextContent('+1')
    expect(more.className).toContain('md:hidden')
    fireEvent.click(more)
    expect(more).toHaveAttribute('aria-expanded', 'true')
    const panel = document.getElementById(more.getAttribute('aria-controls')!)!
    expect(panel.className).toContain('md:hidden')
    expect(within(panel).getByText('Placed on 2 Dec')).toBeInTheDocument()
    expect(within(panel).getByText('Payment: paid')).toBeInTheDocument()
    fireEvent.click(more)
    expect(document.getElementById(more.getAttribute('aria-controls')!)).toBeNull()
  })

  it('with facts and one chip the toggle reads "Details"', () => {
    render(<RecordTop title="Quote Q-7" facts={<p>Valid till 9 Jan</p>} chips={chip('Sent')} />)
    expect(screen.getByRole('button', { name: 'Details' })).toHaveAttribute('aria-expanded', 'false')
  })

  it('draws no empty slot for icons, actions or a status line it has nothing for', () => {
    const { container } = render(<RecordTop title="Order #A-2" icons={<>{false}</>} actions={<>{null}</>} />)
    expect(container.querySelector('[data-status-line]')).toBeNull()
    expect(container.querySelectorAll('.shrink-0.items-center.gap-2')).toHaveLength(0)
  })
})
