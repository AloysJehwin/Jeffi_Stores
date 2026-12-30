import { describe, it, expect, afterEach } from 'vitest'
import type { ReactNode } from 'react'
import { render, cleanup } from '@testing-library/react'
import { CardSlotContext, type CardSlot } from '@/components/admin/kit/card-slot'
import { Card } from '@/components/admin/kit/card'
import { InnerCards, LabelRow, sizeOf, useOwnCard } from '@/components/admin/kit/own-card'

afterEach(cleanup)

function Tile({ label = 'Orders' }: { label?: string }) {
  const { look, attrs, valueStyle, note } = useOwnCard()
  return (
    <div {...attrs} className="tile">
      <p>
        {label}
        {note}
      </p>
      <p className={sizeOf(look, ['text-base', 'text-lg', 'text-2xl'])} style={valueStyle}>
        3
      </p>
    </div>
  )
}

function Named() {
  const { titleIcon, icon } = useOwnCard()
  return (
    <>
      <h3>
        {titleIcon}
        Orders
      </h3>
      <LabelRow icon={icon}>
        <p>Placed</p>
      </LabelRow>
    </>
  )
}

function Attrs() {
  return <pre>{JSON.stringify(useOwnCard().attrs)}</pre>
}

const inSlot = (slot: CardSlot | null, children: ReactNode) => render(<CardSlotContext.Provider value={slot}>{children}</CardSlotContext.Provider>)

describe('Card', () => {
  it('is named and marked by its area, and lets what it holds stand on its own', () => {
    const { container, getByRole } = inSlot({ id: 'plans', look: { note: 'Paying stores only' } }, <Card title="Plans" hint="This month"><Tile /></Card>)
    expect([...container.querySelectorAll('[data-widget]')].map(el => el.tagName)).toEqual(['SECTION'])
    expect(getByRole('heading').textContent).toContain('Plans')
    expect(getByRole('img', { name: 'Paying stores only' })).toBeTruthy()
  })
})

describe('useOwnCard', () => {
  it('changes nothing outside an area', () => {
    const { container } = inSlot(null, <Tile />)
    const card = container.querySelector('.tile')!
    expect(card.getAttribute('data-widget')).toBeNull()
    expect(card.getAttribute('style')).toBeNull()
    expect(container.querySelector('.text-lg')!.getAttribute('style')).toBeNull()
  })

  it('names the card and draws the look chosen for it', () => {
    const { container, getByRole } = inSlot({ id: 'orders', look: { color: 'rgb(220, 38, 38)', tint: true, size: 'l', note: 'Placed today' } }, <Tile />)
    const card = container.querySelector<HTMLElement>('.tile')!
    expect(card.dataset.widget).toBe('orders')
    const value = container.querySelector<HTMLElement>('.text-2xl')!
    expect(value.style.color).toBe('rgb(220, 38, 38)')
    expect(getByRole('img', { name: 'Placed today' })).toBeTruthy()
  })

  it('tints a card given a colour to tint it with', () => {
    const { container } = inSlot({ id: 'orders', look: { color: 'red', tint: true } }, <Attrs />)
    const attrs = JSON.parse(container.textContent!)
    expect(attrs['data-widget']).toBe('orders')
    expect(attrs.style.backgroundColor).toContain('color-mix(in srgb, red 10%')
  })

  it('keeps the cards inside a card out of its slot', () => {
    const { container } = inSlot(
      { id: 'outer' },
      <InnerCards>
        <Tile />
      </InnerCards>
    )
    expect(container.querySelector('[data-widget]')).toBeNull()
  })

  it('draws a chosen icon before a title and at the end of a KPI name line', () => {
    const { getAllByTestId, container } = inSlot({ id: 'orders', look: { icon: <svg data-testid="icon" /> } }, <Named />)
    expect(getAllByTestId('icon')).toHaveLength(2)
    expect(container.querySelector('h3 [data-testid="icon"]')).toBeTruthy()
  })

  it('draws no icon when it is hidden, nor outside an area', () => {
    expect(inSlot({ id: 'orders', look: { icon: <svg data-testid="icon" />, hideIcon: true } }, <Named />).queryAllByTestId('icon')).toHaveLength(0)
    cleanup()
    const { container } = inSlot(null, <Named />)
    expect(container.querySelector('p')!.parentElement).toBe(container)
  })

  it('steps the value size', () => {
    expect(sizeOf(undefined, ['s', 'm', 'l'])).toBe('m')
    expect(sizeOf({ size: 's' }, ['s', 'm', 'l'])).toBe('s')
  })
})
