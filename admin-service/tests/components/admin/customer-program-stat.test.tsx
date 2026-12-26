import { describe, it, expect, afterEach } from 'vitest'
import { render, cleanup } from '@testing-library/react'
import { CardSlotContext } from '@/components/admin/kit/card-slot'
import { Stat } from '@admin/app/(admin)/admin/customer-programs/_components/ProgramStat'

afterEach(cleanup)

describe('customer program Stat', () => {
  it('draws as before outside an area', () => {
    const { container } = render(<Stat label="Members" value="12" hint="All time" />)
    const card = container.firstElementChild as HTMLElement
    expect(card.tagName).toBe('DIV')
    expect(card.hasAttribute('data-widget')).toBe(false)
    expect(card.textContent).toBe('Members12All time')
    expect((container.querySelector('[title="12"]') as HTMLElement).className).toContain('text-lg sm:text-xl')
  })

  it('takes the look chosen in its area', () => {
    const look = { color: 'red', size: 'l' as const, hideSub: true, note: 'Why', href: '/admin/customers' }
    const { container, getByRole } = render(
      <CardSlotContext.Provider value={{ id: 'i0', look }}>
        <Stat label="Members" value="12" hint="All time" />
      </CardSlotContext.Provider>
    )
    const card = container.firstElementChild as HTMLElement
    expect(card.tagName).toBe('A')
    expect(card.getAttribute('data-widget')).toBe('i0')
    expect(card.getAttribute('href')).toBe('/admin/customers')
    expect(card.textContent).not.toContain('All time')
    const value = container.querySelector('[title="12"]') as HTMLElement
    expect(value.className).toContain('sm:text-2xl')
    expect(value.style.color).toBe('red')
    expect(getByRole('img', { name: 'Why' })).toBeTruthy()
  })
})
