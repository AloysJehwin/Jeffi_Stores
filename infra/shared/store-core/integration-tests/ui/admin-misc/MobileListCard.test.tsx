import { describe, it, expect, vi } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'
import MobileListCard from '@/components/admin/mobile/MobileListCard'

// A tappable card row for mobile lists: renders children, a chevron, fires onTap on click.

describe('MobileListCard (render + tap)', () => {
  it('renders children and a dialog-opening button', () => {
    render(
      <MobileListCard onTap={() => {}} ariaLabel="Open order #42">
        <span>Order #42</span>
      </MobileListCard>
    )
    const btn = screen.getByRole('button', { name: 'Open order #42' })
    expect(btn).toHaveAttribute('aria-haspopup', 'dialog')
    expect(screen.getByText('Order #42')).toBeInTheDocument()
  })

  it('fires onTap when clicked', () => {
    const onTap = vi.fn<(...a: any[]) => any>()
    render(
      <MobileListCard onTap={onTap} ariaLabel="row">
        <span>row body</span>
      </MobileListCard>
    )
    fireEvent.click(screen.getByRole('button', { name: 'row' }))
    expect(onTap).toHaveBeenCalledTimes(1)
  })

  it('adds the accent border class when accent is set', () => {
    render(
      <MobileListCard onTap={() => {}} accent ariaLabel="r">
        <span>x</span>
      </MobileListCard>
    )
    expect(screen.getByRole('button', { name: 'r' }).className).toMatch(/border-yellow-400/)
  })

  it('uses the default border when accent is absent', () => {
    render(
      <MobileListCard onTap={() => {}} ariaLabel="r">
        <span>x</span>
      </MobileListCard>
    )
    const cls = screen.getByRole('button', { name: 'r' }).className
    expect(cls).toMatch(/border-border-default/)
    expect(cls).not.toMatch(/border-yellow-400/)
  })

  it('appends a passed className', () => {
    render(
      <MobileListCard onTap={() => {}} ariaLabel="r" className="my-extra">
        <span>x</span>
      </MobileListCard>
    )
    expect(screen.getByRole('button', { name: 'r' }).className).toMatch(/my-extra/)
  })

  it('with href, is a link to the page and moves onTap to a named More button', () => {
    const onTap = vi.fn<(...a: any[]) => any>()
    render(
      <MobileListCard onTap={onTap} href="/admin/orders/42/view" name="Order #42" ariaLabel="Open order #42">
        <span>Order #42</span>
      </MobileListCard>
    )
    expect(screen.getByRole('link', { name: 'Open order #42' })).toHaveAttribute('href', '/admin/orders/42/view')
    const more = screen.getByRole('button', { name: 'More actions: Order #42' })
    expect(more).toHaveAttribute('aria-haspopup', 'dialog')
    // globals.css moves it to the edge when the card stands in another card.
    expect(more).toHaveAttribute('data-list-more')
    fireEvent.click(more)
    expect(onTap).toHaveBeenCalledTimes(1)
  })

  it('puts a lead before the body and above the link, and keeps a tap on it to itself', () => {
    const onTap = vi.fn<(...a: any[]) => any>()
    const tick = vi.fn<(...a: any[]) => any>()
    render(
      <MobileListCard onTap={onTap} href="/admin/orders/42/view" name="Order #42" ariaLabel="Open order #42" lead={<input type="checkbox" aria-label="Select order 42" onChange={tick} />}>
        <span>Order #42</span>
      </MobileListCard>
    )
    const box = screen.getByRole('checkbox', { name: 'Select order 42' })
    // Positioned above the card's stretched link, before the body.
    expect(box.parentElement).toHaveClass('relative', 'z-10')
    expect(box.compareDocumentPosition(screen.getByText('Order #42')) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    fireEvent.click(box)
    expect(tick).toHaveBeenCalled()
    expect(onTap).not.toHaveBeenCalled()
  })

  it('without href, a lead makes the card a tap layer, so the tick is no control inside a button', () => {
    const onTap = vi.fn<(...a: any[]) => any>()
    render(
      <MobileListCard onTap={onTap} ariaLabel="Open order #42" lead={<input type="checkbox" aria-label="Select order 42" />}>
        <span>Order #42</span>
      </MobileListCard>
    )
    const box = screen.getByRole('checkbox', { name: 'Select order 42' })
    expect(box.closest('button')).toBeNull()
    fireEvent.click(box)
    expect(onTap).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: 'Open order #42' }))
    expect(onTap).toHaveBeenCalledTimes(1)
  })

  it('with href and no onTap, is the link alone, without a More button', () => {
    render(
      <MobileListCard href="/admin/subscriptions/s1" ariaLabel="Open the subscription">
        <span>Monthly plan</span>
      </MobileListCard>
    )
    expect(screen.getByRole('link', { name: 'Open the subscription' })).toHaveAttribute('href', '/admin/subscriptions/s1')
    expect(screen.queryByRole('button')).toBeNull()
  })
})
