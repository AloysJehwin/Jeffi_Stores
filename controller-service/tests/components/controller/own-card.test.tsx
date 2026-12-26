import { afterEach, describe, expect, it } from 'vitest'
import { cleanup, render, screen } from '@testing-library/react'
import { CardSlotContext, type CardLook } from '@/components/admin/kit/card-slot'
import { LookIcon, LookNote, NoSlot, iconOf, useOwnCard, valueSize, valueStyle } from '@controller/components/controller/own-card'

// The test DOM drops color-mix(), so the tint is read as handed over.
let tint: React.CSSProperties | undefined
function Probe({ label = 'Revenue' }: { label?: string }) {
  const { look, attrs } = useOwnCard()
  tint = attrs.style
  return (
    <div {...attrs} data-testid={label}>
      {label}
      <LookNote look={look} />
      <span className={valueSize(look, 'own', 'small', 'large')} style={valueStyle(look)}>9</span>
    </div>
  )
}

const inSlot = (look: CardLook | undefined, node: React.ReactNode) => render(<CardSlotContext.Provider value={{ id: 'revenue', look }}>{node}</CardSlotContext.Provider>)

afterEach(cleanup)

describe('own cards', () => {
  it('stay as they are outside an area', () => {
    render(<Probe />)
    const card = screen.getByTestId('Revenue')
    expect(card.dataset.widget).toBeUndefined()
    expect(card.getAttribute('style')).toBeNull()
    expect(screen.getByText('9').className).toBe('own')
  })

  it('carry their name and the look chosen for them', () => {
    inSlot({ color: 'rgb(22, 163, 74)', tint: true, size: 'l', note: 'Paid orders only' }, <Probe />)
    const card = screen.getByTestId('Revenue')
    expect(card.dataset.widget).toBe('revenue')
    expect(tint?.backgroundColor).toContain('color-mix')
    expect(screen.getByText('9').className).toBe('large')
    expect(screen.getByText('9').style.color).toBe('rgb(22, 163, 74)')
    expect(screen.getByRole('img', { name: 'Paid orders only' })).toBeTruthy()
  })

  it('leave what they hold out of their slot', () => {
    inSlot(undefined, <NoSlot><Probe label="Inner" /></NoSlot>)
    expect(screen.getByTestId('Inner').dataset.widget).toBeUndefined()
  })

  it('swap or drop their icon as chosen', () => {
    expect(iconOf(undefined, 'own')).toBe('own')
    expect(iconOf({ icon: 'chosen' }, 'own')).toBe('chosen')
    expect(iconOf({ hideIcon: true, icon: 'chosen' }, 'own')).toBeNull()
    const { container } = render(<LookIcon look={{ hideIcon: true }} own="own" />)
    expect(container.innerHTML).toBe('')
    render(<LookIcon look={{ icon: 'chosen' }} />)
    expect(screen.getByText('chosen')).toBeTruthy()
  })
})
