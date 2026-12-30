import { describe, it, expect, vi, beforeAll, afterAll } from 'vitest'
import { useRef, useState, type ReactNode } from 'react'
import { render, screen, fireEvent } from '@testing-library/react'
import Popover from '@/components/ui/Popover'
import { Dialog } from '@/components/admin/kit/dialog'
import { useOnePopup } from '@/hooks/useOnePopup'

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

  it("keeps one that is typed in clear of a phone's keyboard", () => {
    const vv = Object.assign(new EventTarget(), { height: 400, offsetTop: 100, scale: 1 })
    Object.defineProperty(window, 'visualViewport', { configurable: true, value: vv })
    const top = (aboveKeyboard?: boolean) => {
      const { unmount } = render(
        <Popover open anchor={point(500, 100)} placement="bottom-start" aboveKeyboard={aboveKeyboard} role="menu">
          Menu
        </Popover>
      )
      const at = screen.getByRole('menu').style.top
      unmount()
      return at
    }
    try {
      expect(top()).toBe('528px')
      // Up to the last 8 px of the 400 that show, which start at 100.
      expect(top(true)).toBe(`${100 + 400 - 8 - 150}px`)
      // Zoomed in with two fingers, not a keyboard.
      vv.scale = 2
      expect(top(true)).toBe('528px')
    } finally {
      delete (window as unknown as Record<string, unknown>).visualViewport
    }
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

// One pop-up at a time (infra/docs/MOBILE_UI.md): opening one closes the others, except those it sits in; dialogs close them too.
describe('one pop-up at a time', () => {
  function Pop({ name, children, dismissible = true }: { name: string; children?: ReactNode; dismissible?: boolean }) {
    const btn = useRef<HTMLButtonElement>(null)
    const [open, setOpen] = useState(false)
    return (
      <>
        <button ref={btn} onClick={() => setOpen(true)}>
          {`Open ${name}`}
        </button>
        <Popover open={open} anchor={btn} role="menu" aria-label={name} onDismiss={dismissible ? () => setOpen(false) : undefined}>
          {children}
        </Popover>
      </>
    )
  }
  const open = (name: string) => fireEvent.click(screen.getByText(`Open ${name}`), { detail: 0 })
  const shown = (name: string) => screen.queryByRole('menu', { name })

  it('closes the one shown when another opens', () => {
    render(
      <>
        <Pop name="Status" />
        <Pop name="Columns" />
      </>
    )
    open('Status')
    open('Columns')
    expect(shown('Status')).toBeNull()
    expect(shown('Columns')).not.toBeNull()
  })

  it('keeps the pop-up a list sits in', () => {
    render(
      <Pop name="Share">
        <Pop name="Send to" />
      </Pop>
    )
    open('Share')
    open('Send to')
    expect(shown('Share')).not.toBeNull()
    expect(shown('Send to')).not.toBeNull()
  })

  it('closes pop-ups when a dialog opens, but a pop-up inside the dialog leaves it open', () => {
    function WithDialog() {
      const [open, setOpen] = useState(false)
      return (
        <>
          <button onClick={() => setOpen(true)}>Ask</button>
          <Dialog open={open} onClose={() => setOpen(false)} title="Sure?">
            <Pop name="Reason" />
          </Dialog>
        </>
      )
    }
    render(
      <>
        <Pop name="Row actions" />
        <WithDialog />
      </>
    )
    open('Row actions')
    fireEvent.click(screen.getByText('Ask'))
    expect(shown('Row actions')).toBeNull()
    open('Reason')
    expect(shown('Reason')).not.toBeNull()
    expect(screen.getByRole('dialog')).toBeInTheDocument()
  })

  it('leaves out pop-ups that close themselves (tooltips, lists that close on blur)', () => {
    render(
      <>
        <Pop name="Hint" dismissible={false} />
        <Pop name="Status" />
      </>
    )
    open('Hint')
    open('Status')
    expect(shown('Hint')).not.toBeNull()
    expect(shown('Status')).not.toBeNull()
  })

  it('puts the focus back on the trigger after Escape when the popup could not', async () => {
    render(
      <Pop name="Status">
        <button>Done</button>
      </Pop>
    )
    open('Status')
    const done = screen.getByText('Done')
    done.focus()
    fireEvent.keyDown(done, { key: 'Escape' })
    await new Promise(r => setTimeout(r, 10))
    expect(shown('Status')).toBeNull()
    expect(screen.getByText('Open Status')).toHaveFocus()
  })

  it('counts a pop-up as open only while shown', () => {
    function Probe() {
      const one = useOnePopup(true, () => {})
      return <span data-dialog={String(one.dialog)}>probe</span>
    }
    render(<Probe />)
    expect(screen.getByText('probe')).toHaveAttribute('data-dialog', 'false')
  })
})
