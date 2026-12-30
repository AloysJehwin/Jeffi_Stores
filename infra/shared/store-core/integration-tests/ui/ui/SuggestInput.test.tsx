import { describe, it, expect, vi } from 'vitest'
import { useState } from 'react'
import { act, fireEvent, render, screen } from '@testing-library/react'
import SuggestInput from '@/components/ui/SuggestInput'
import { Dialog } from '@/components/admin/kit/dialog'

function Field({ start = '', disabled, suggestions = ['Apple', 'Banana', 'Pineapple'] }: { start?: string; disabled?: boolean; suggestions?: string[] }) {
  const [value, setValue] = useState(start)
  return (
    <>
      <label htmlFor="fruit">Fruit</label>
      <SuggestInput id="fruit" value={value} onChange={setValue} suggestions={suggestions} disabled={disabled} />
      <button>Next</button>
    </>
  )
}
const field = () => screen.getByRole('combobox', { name: 'Fruit' })
const list = () => screen.queryByRole('listbox', { name: 'Fruit' })
const options = () => screen.queryAllByRole('option').map(o => o.textContent)
const type = (value: string) => fireEvent.change(field(), { target: { value } })
const press = (key: string) => fireEvent.keyDown(field(), { key })

describe('SuggestInput', () => {
  it('opens on a click, not on focus, and a pick fills the field', () => {
    render(<Field />)
    act(() => field().focus())
    expect(list()).toBeNull()
    fireEvent.click(field())
    expect(list()).toBeInTheDocument()
    expect(field()).toHaveAttribute('aria-expanded', 'true')
    expect(options()).toEqual(['Apple', 'Banana', 'Pineapple'])
    const banana = screen.getByRole('option', { name: 'Banana' })
    // The press leaves the focus, and a phone's keyboard, where they are.
    expect(fireEvent.mouseDown(banana)).toBe(false)
    fireEvent.click(banana)
    expect(field()).toHaveValue('Banana')
    expect(list()).toBeNull()
  })

  it('narrows the list while typing and keeps any other text', () => {
    render(<Field />)
    type('APP')
    expect(options()).toEqual(['Apple', 'Pineapple'])
    type('Papaya')
    expect(list()).toBeNull()
    expect(field()).toHaveAttribute('aria-expanded', 'false')
    expect(field()).toHaveValue('Papaya')
  })

  it('offers everything on a filled field and marks its value', () => {
    render(<Field start="Banana" />)
    fireEvent.click(field())
    expect(options()).toHaveLength(3)
    expect(screen.getByRole('option', { selected: true })).toHaveTextContent('Banana')
  })

  it('picks with the arrow keys and Enter', () => {
    render(<Field />)
    press('ArrowDown')
    expect(field()).toHaveAttribute('aria-activedescendant', screen.getByRole('option', { name: 'Apple' }).id)
    press('ArrowDown')
    press('ArrowDown')
    press('ArrowDown')
    press('ArrowUp')
    expect(press('Enter')).toBe(false)
    expect(field()).toHaveValue('Banana')
    expect(list()).toBeNull()
  })

  it('Enter keeps the typed text and goes on to the form, also with the mouse resting on the list', () => {
    render(<Field />)
    type('app')
    fireEvent.mouseEnter(screen.getByRole('option', { name: 'Apple' }))
    expect(press('Enter')).toBe(true)
    expect(field()).toHaveValue('app')
    expect(list()).toBeNull()
  })

  it("opens above the field when a phone's keyboard takes the room below", () => {
    const vv = Object.assign(new EventTarget(), { height: 400, offsetTop: 0, scale: 1 })
    Object.defineProperty(window, 'visualViewport', { configurable: true, value: vv })
    vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockReturnValue(150)
    try {
      render(<Field />)
      vi.spyOn(field(), 'getBoundingClientRect').mockReturnValue({ top: 340, bottom: 372, left: 20, right: 320, width: 300, height: 32 } as DOMRect)
      fireEvent.click(field())
      const top = parseFloat(list()!.parentElement!.style.top)
      expect(top).toBeGreaterThan(0)
      expect(top + 150).toBeLessThanOrEqual(340)
    } finally {
      vi.restoreAllMocks()
      delete (window as unknown as Record<string, unknown>).visualViewport
    }
  })

  it('Escape closes the list first, then the dialog around it', () => {
    const onClose = vi.fn()
    render(
      <Dialog open onClose={onClose} title="Basket">
        <Field />
      </Dialog>
    )
    fireEvent.click(field())
    press('Escape')
    expect(list()).toBeNull()
    expect(onClose).not.toHaveBeenCalled()
    press('Escape')
    expect(onClose).toHaveBeenCalledTimes(1)
  })

  it('closes when another control takes the focus, not when a phone puts its keyboard away', () => {
    render(<Field />)
    act(() => field().focus())
    fireEvent.click(field())
    act(() => field().blur())
    expect(list()).toBeInTheDocument()
    act(() => field().focus())
    act(() => screen.getByRole('button', { name: 'Next' }).focus())
    expect(list()).toBeNull()
  })

  it('never opens while disabled', () => {
    render(<Field disabled />)
    expect(field()).toBeDisabled()
    fireEvent.click(field())
    press('ArrowDown')
    expect(list()).toBeNull()
  })

  it('is a plain text field without suggestions', () => {
    render(<Field suggestions={[]} />)
    fireEvent.click(field())
    type('Mango')
    expect(list()).toBeNull()
    expect(field()).toHaveValue('Mango')
  })
})
