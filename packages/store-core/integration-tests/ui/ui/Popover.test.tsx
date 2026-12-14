import { describe, it, expect, vi, beforeAll, afterAll } from 'vitest'
import { useRef, useState } from 'react'
import { render, screen, fireEvent } from '@testing-library/react'
import Popover from '@/components/ui/Popover'

const point = (top: number, left: number) => ({ getBoundingClientRect: () => ({ top, left, width: 24, height: 24 }) })

// happy-dom lays nothing out: give every element a 200x150 box.
const desc = { w: Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'offsetWidth'), h: Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'offsetHeight') }
beforeAll(() => {
  Object.defineProperty(HTMLElement.prototype, 'offsetWidth', { configurable: true, get: () => 200 })
  Object.defineProperty(HTMLElement.prototype, 'offsetHeight', { configurable: true, get: () => 150 })
})
afterAll(() => {
  if (desc.w) Object.defineProperty(HTMLElement.prototype, 'offsetWidth', desc.w)
  if (desc.h) Object.defineProperty(HTMLElement.prototype, 'offsetHeight', desc.h)
})

describe('Popover', () => {
  it('renders nothing while closed', () => {
    render(<Popover open={false} anchor={point(100, 100)}>Menu</Popover>)
    expect(screen.queryByText('Menu')).toBeNull()
  })

  it('portals out of its parent, below the trigger with the right edges lined up', () => {
    const { container } = render(
      <div>
        <Popover open anchor={point(100, 600)} placement="bottom-end" role="menu">
          Menu
        </Popover>
      </div>
    )
    const menu = screen.getByRole('menu')
    expect(container.contains(menu)).toBe(false)
    expect(menu.style.position).toBe('fixed')
    expect(menu.style.top).toBe('128px')
    expect(menu.style.left).toBe(`${624 - 200}px`)
    expect(menu.dataset.side).toBe('bottom')
    expect(menu.hasAttribute('data-popover')).toBe(true)
    expect(menu.style.visibility).toBe('')
  })

  it('flips above when the trigger is near the bottom of the viewport', () => {
    render(
      <Popover open anchor={point(window.innerHeight - 40, 100)} placement="bottom-start" role="menu">
        Menu
      </Popover>
    )
    const menu = screen.getByRole('menu')
    expect(menu.dataset.side).toBe('top')
    expect(menu.style.top).toBe(`${window.innerHeight - 40 - 4 - 150}px`)
  })

  it('renders in place when portal is off', () => {
    const { container } = render(
      <Popover open portal={false} anchor={point(10, 10)} role="menu">
        Menu
      </Popover>
    )
    expect(container.contains(screen.getByRole('menu'))).toBe(true)
  })

  function Harness({ onDismiss }: { onDismiss: (r: string) => void }) {
    const btn = useRef<HTMLButtonElement>(null)
    const [open, setOpen] = useState(true)
    const [child, setChild] = useState(false)
    const inner = useRef<HTMLButtonElement>(null)
    return (
      <>
        <button ref={btn} onClick={() => setOpen(o => !o)}>Trigger</button>
        <p>Outside</p>
        <Popover
          open={open}
          anchor={btn}
          role="menu"
          onDismiss={r => {
            onDismiss(r)
            setOpen(false)
          }}
        >
          <button ref={inner} onClick={() => setChild(true)}>Item</button>
          <Popover open={child} anchor={inner} role="listbox" onDismiss={() => setChild(false)}>
            <span>Nested option</span>
          </Popover>
        </Popover>
      </>
    )
  }

  it('dismisses on a press outside, not on the popup or its trigger', () => {
    const onDismiss = vi.fn()
    render(<Harness onDismiss={onDismiss} />)
    fireEvent.pointerDown(screen.getByText('Item'))
    fireEvent.pointerDown(screen.getByText('Trigger'))
    expect(onDismiss).not.toHaveBeenCalled()
    fireEvent.pointerDown(screen.getByText('Outside'))
    expect(onDismiss).toHaveBeenCalledWith('outside')
    expect(screen.queryByRole('menu')).toBeNull()
  })

  it('treats a nested popup, portalled elsewhere, as inside its parent', () => {
    const onDismiss = vi.fn()
    render(<Harness onDismiss={onDismiss} />)
    fireEvent.click(screen.getByText('Item'))
    const nested = screen.getByText('Nested option')
    expect(screen.getByRole('menu').contains(nested)).toBe(false)
    fireEvent.pointerDown(nested)
    expect(onDismiss).not.toHaveBeenCalled()
    expect(screen.getByRole('listbox')).toBeInTheDocument()
  })

  it('closes on Escape, the nested popup first', () => {
    const onDismiss = vi.fn()
    render(<Harness onDismiss={onDismiss} />)
    fireEvent.click(screen.getByText('Item'))
    fireEvent.keyDown(screen.getByText('Nested option'), { key: 'Escape' })
    expect(screen.queryByRole('listbox')).toBeNull()
    expect(onDismiss).not.toHaveBeenCalled()
    fireEvent.keyDown(document.body, { key: 'Escape' })
    expect(onDismiss).toHaveBeenCalledWith('escape')
  })
})
