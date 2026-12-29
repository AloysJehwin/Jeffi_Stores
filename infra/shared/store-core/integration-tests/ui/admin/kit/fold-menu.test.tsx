import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { useRef, useState } from 'react'
import { render, screen, fireEvent, act, waitFor } from '@testing-library/react'
import { ActionCorner, PageActionsTarget, PrimarySlot } from '@/components/admin/kit/core'
import { Dialog } from '@/components/admin/kit/dialog'
import Popover from '@/components/ui/Popover'

vi.mock('next/link', () => ({
  default: ({ href, children, ...rest }: any) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}))

// Phones (infra/docs/MOBILE_UI.md): two or more actions fold behind "…", a menu you can use by keyboard.
let phone = true
const realMatchMedia = window.matchMedia
beforeEach(() => {
  phone = true
  window.matchMedia = ((q: string) => ({ matches: q.includes('max-width') ? phone : !phone, media: q, addEventListener() {}, removeEventListener() {} })) as any
  // The DOM here lays nothing out: every element counts as shown.
  vi.spyOn(Element.prototype, 'getClientRects').mockReturnValue([{ width: 1, height: 1 }] as unknown as DOMRectList)
})
afterEach(() => {
  window.matchMedia = realMatchMedia
  vi.restoreAllMocks()
})

function Share() {
  const [open, setOpen] = useState(false)
  return (
    <button type="button" aria-expanded={open} onClick={() => setOpen(o => !o)}>
      Share
    </button>
  )
}

const corner = (onExport = vi.fn()) =>
  render(
    <ActionCorner className="flex">
      <button type="button" onClick={onExport}>
        Export
      </button>
      <button type="button" aria-label="Settings">
        <svg aria-hidden />
      </button>
      <a href="/admin/help">Help</a>
    </ActionCorner>
  )
const more = () => screen.getByRole('button', { name: 'More actions' })
const items = () => screen.getAllByRole('menuitem')

describe('ActionCorner on phones', () => {
  it('folds two or more actions into a menu behind "…"', () => {
    corner()
    expect(more()).toHaveAttribute('aria-haspopup', 'menu')
    expect(more()).toHaveAttribute('aria-expanded', 'false')
    expect(screen.getByRole('menu', { name: 'More actions' })).toHaveAttribute('id', more().getAttribute('aria-controls'))
    expect(items().map(i => i.textContent || i.getAttribute('aria-label'))).toEqual(['Export', 'Settings', 'Help'])
    for (const i of items()) expect(i).toHaveAttribute('tabindex', '-1')
  })

  it('makes a row of each button of a pair', () => {
    const { container } = render(
      <ActionCorner className="flex">
        <button type="button">Export</button>
        <span>
          <a href="/invoice/1">Invoice</a>
          <a href="/invoice/1.pdf" aria-label="Download invoice PDF">
            <svg aria-hidden />
          </a>
        </span>
      </ActionCorner>
    )
    expect(items().map(i => i.textContent || i.getAttribute('aria-label'))).toEqual(['Export', 'Invoice', 'Download invoice PDF'])
    fireEvent.click(more(), { detail: 1 })
    expect(screen.getByRole('menuitem', { name: 'Download invoice PDF' })).toHaveAttribute('data-fold-name', 'Download invoice PDF')
    expect(container.querySelectorAll('[data-fold-box]')).toHaveLength(1)
  })

  it('scrolls into view when it opens near the lower edge', () => {
    corner()
    const menu = screen.getByRole('menu')
    menu.scrollIntoView = vi.fn()
    fireEvent.click(more(), { detail: 1 })
    expect(menu.scrollIntoView).toHaveBeenCalledWith({ block: 'nearest' })
  })

  it('leaves a single action as it is', () => {
    const { container } = render(
      <ActionCorner className="flex">
        <button type="button">Export</button>
      </ActionCorner>
    )
    expect(container.querySelector('.action-corner')).toHaveAttribute('data-fold', 'inline')
    expect(screen.queryByRole('menu')).toBeNull()
    expect(screen.getByRole('button', { name: 'Export' })).not.toHaveAttribute('role')
  })

  it('keeps the main action out of the fold: PrimarySlot puts it in the header primary slot', () => {
    const { container } = render(
      <PageActionsTarget>
        <button type="button">Export</button>
        <Share />
        <PrimarySlot>
          <button type="button">Save</button>
        </PrimarySlot>
      </PageActionsTarget>
    )
    expect(items().map(i => i.textContent)).toEqual(['Export', 'Share'])
    const save = screen.getByRole('button', { name: 'Save' })
    expect(save).not.toHaveAttribute('role')
    expect(save.parentElement).toBe(container.querySelector('[data-fold-primary]'))
  })

  it('folds a customise action even when it stands alone, and only on phones', () => {
    const alone = () => (
      <ActionCorner className="flex">
        <button type="button" data-fold-always="" aria-label="Add KPI cards">
          <svg aria-hidden />
        </button>
      </ActionCorner>
    )
    const { container, rerender } = render(alone())
    expect(container.querySelector('.action-corner')).toHaveAttribute('data-fold', 'menu')
    expect(items().map(i => i.getAttribute('aria-label'))).toEqual(['Add KPI cards'])
    phone = false
    rerender(alone())
    expect(container.querySelector('.action-corner')).toHaveAttribute('data-fold', 'inline')
    expect(screen.queryAllByRole('menuitem')).toHaveLength(0)
  })

  it('folds nothing from 768 px up', () => {
    phone = false
    const { container } = corner()
    expect(container.querySelector('.action-corner')).toHaveAttribute('data-fold', 'inline')
    expect(screen.queryByRole('menu')).toBeNull()
    expect(screen.queryAllByRole('menuitem')).toHaveLength(0)
    expect(screen.getByRole('button', { name: 'Export' })).not.toHaveAttribute('tabindex')
  })

  it('gives the actions back when the page grows past phone width', () => {
    const { container, rerender } = corner()
    expect(items()).toHaveLength(3)
    phone = false
    rerender(
      <ActionCorner className="flex">
        <button type="button">Export</button>
        <button type="button" aria-label="Settings">
          <svg aria-hidden />
        </button>
        <a href="/admin/help">Help</a>
      </ActionCorner>
    )
    expect(container.querySelector('.action-corner')).toHaveAttribute('data-fold', 'inline')
    expect(screen.queryAllByRole('menuitem')).toHaveLength(0)
    expect(screen.getByRole('link', { name: 'Help' })).not.toHaveAttribute('data-fold-item')
  })
})

describe('the "…" menu by keyboard', () => {
  it('opens on ArrowDown with the first action focused, and moves round with the arrows, Home and End', () => {
    corner()
    fireEvent.keyDown(more(), { key: 'ArrowDown' })
    expect(more()).toHaveAttribute('aria-expanded', 'true')
    const [first, second, last] = items()
    expect(first).toHaveFocus()
    fireEvent.keyDown(first, { key: 'ArrowDown' })
    expect(second).toHaveFocus()
    fireEvent.keyDown(second, { key: 'End' })
    expect(last).toHaveFocus()
    fireEvent.keyDown(last, { key: 'ArrowDown' })
    expect(first).toHaveFocus()
    fireEvent.keyDown(first, { key: 'ArrowUp' })
    expect(last).toHaveFocus()
    fireEvent.keyDown(last, { key: 'Home' })
    expect(first).toHaveFocus()
  })

  it('opens on ArrowUp with the last action focused', () => {
    corner()
    fireEvent.keyDown(more(), { key: 'ArrowUp' })
    expect(items()[2]).toHaveFocus()
  })

  it('closes on Escape and gives focus back to "…"', () => {
    corner()
    fireEvent.keyDown(more(), { key: 'ArrowDown' })
    fireEvent.keyDown(items()[0], { key: 'Escape' })
    expect(more()).toHaveAttribute('aria-expanded', 'false')
    expect(more()).toHaveFocus()
  })

  it('closes on Escape when a tap opened it and the focus stayed on "…"', () => {
    corner()
    act(() => more().focus())
    fireEvent.click(more(), { detail: 1 })
    expect(more()).toHaveAttribute('aria-expanded', 'true')
    fireEvent.keyDown(more(), { key: 'Escape' })
    expect(more()).toHaveAttribute('aria-expanded', 'false')
    expect(more()).toHaveFocus()
  })

  it('closes when Tab leaves it', () => {
    corner()
    fireEvent.keyDown(more(), { key: 'ArrowDown' })
    fireEvent.keyDown(items()[0], { key: 'Tab' })
    expect(more()).toHaveAttribute('aria-expanded', 'false')
  })

  it('moves into the menu on Enter or Space, but a tap leaves focus on "…"', () => {
    corner()
    fireEvent.click(more(), { detail: 0 })
    expect(items()[0]).toHaveFocus()
    fireEvent.click(more(), { detail: 1 })
    expect(more()).toHaveAttribute('aria-expanded', 'false')
    more().focus()
    fireEvent.click(more(), { detail: 1 })
    expect(more()).toHaveAttribute('aria-expanded', 'true')
    expect(more()).toHaveFocus()
  })
})

// As globals.css draws it: a closed menu hides its rows (kept in place, a popup a row rendered stays); "…" sits at the top right.
function layout() {
  vi.spyOn(Element.prototype, 'getClientRects').mockImplementation(function (this: Element) {
    const corner = this.closest('[data-fold-panel]')?.parentElement
    const shut = corner?.getAttribute('data-fold') === 'menu' && !corner.hasAttribute('data-open')
    const hidden = shut && (!corner!.hasAttribute('data-held') || !!this.closest('[data-fold-item]'))
    return (hidden ? [] : [{ width: 1, height: 1 }]) as unknown as DOMRectList
  })
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
    const r = this.hasAttribute('data-fold-more') ? { top: 10, left: 300, width: 32, height: 32 } : { top: 200, left: 20, width: 100, height: 32 }
    return { ...r, right: r.left + r.width, bottom: r.top + r.height, x: r.left, y: r.top, toJSON() {} } as DOMRect
  })
}

function SharePop() {
  const [open, setOpen] = useState(false)
  const btn = useRef<HTMLButtonElement>(null)
  return (
    <>
      <button ref={btn} type="button" aria-expanded={open} onClick={() => setOpen(o => !o)}>
        Share
      </button>
      <Popover open={open} anchor={btn} placement="bottom-end" role="dialog" aria-label="Share panel" onDismiss={() => setOpen(false)}>
        <button type="button">Copy link</button>
      </Popover>
    </>
  )
}

function Settings({ inPlace = false }: { inPlace?: boolean }) {
  const [open, setOpen] = useState(false)
  return (
    <>
      <button type="button" onClick={() => setOpen(true)}>
        Settings
      </button>
      {inPlace ? (
        open && (
          <div className="fixed inset-0">
            <div role="dialog" aria-label="Settings panel">
              <button type="button" onClick={() => setOpen(false)}>
                Done
              </button>
            </div>
          </div>
        )
      ) : (
        <Dialog open={open} onClose={() => setOpen(false)} title="Settings panel">
          <button type="button" onClick={() => setOpen(false)}>
            Done
          </button>
        </Dialog>
      )}
    </>
  )
}

const frame = () => act(() => new Promise(r => setTimeout(r, 20)))

describe('choosing from the "…" menu', () => {
  it('runs the action and closes the menu', async () => {
    const onExport = vi.fn()
    corner(onExport)
    fireEvent.click(more(), { detail: 1 })
    fireEvent.click(screen.getByRole('menuitem', { name: 'Export' }))
    expect(onExport).toHaveBeenCalledTimes(1)
    await waitFor(() => expect(more()).toHaveAttribute('aria-expanded', 'false'))
  })

  it('closes when an action opens a popup of its own: only the popup stays, hung on "…"', async () => {
    layout()
    render(
      <ActionCorner className="flex">
        <button type="button">Export</button>
        <SharePop />
      </ActionCorner>
    )
    fireEvent.click(more(), { detail: 1 })
    fireEvent.click(screen.getByRole('menuitem', { name: 'Share' }))
    expect(more()).toHaveAttribute('aria-expanded', 'false')
    const panel = screen.getByRole('dialog', { name: 'Share panel' })
    // Below "…" (top 10, height 32, gap 4), its end edge on the end edge of "…".
    expect(panel.style.top).toBe('46px')
    expect(panel.style.left).toBe(`${332 - panel.offsetWidth}px`)
    expect(panel.style.visibility).toBe('')
  })

  it('gives the focus back to "…" when the popup closes on Escape', async () => {
    layout()
    render(
      <ActionCorner className="flex">
        <button type="button">Export</button>
        <SharePop />
      </ActionCorner>
    )
    fireEvent.click(more(), { detail: 1 })
    fireEvent.click(screen.getByRole('menuitem', { name: 'Share' }))
    const copy = screen.getByRole('button', { name: 'Copy link' })
    copy.focus()
    fireEvent.keyDown(copy, { key: 'Escape' })
    await frame()
    expect(screen.queryByRole('dialog', { name: 'Share panel' })).toBeNull()
    expect(more()).toHaveFocus()
  })

  it('closes the popup on a tap outside, and a tap on "…" brings the menu back alone', async () => {
    layout()
    render(
      <>
        <p>Page</p>
        <ActionCorner className="flex">
          <button type="button">Export</button>
          <SharePop />
        </ActionCorner>
      </>
    )
    fireEvent.click(more(), { detail: 1 })
    fireEvent.click(screen.getByRole('menuitem', { name: 'Share' }))
    fireEvent.pointerDown(screen.getByText('Page'))
    expect(screen.queryByRole('dialog', { name: 'Share panel' })).toBeNull()

    fireEvent.click(more(), { detail: 1 })
    fireEvent.click(screen.getByRole('menuitem', { name: 'Share' }))
    fireEvent.pointerDown(more())
    fireEvent.click(more(), { detail: 1 })
    expect(screen.queryByRole('dialog', { name: 'Share panel' })).toBeNull()
    expect(more()).toHaveAttribute('aria-expanded', 'true')
  })

  it('goes when an action opens a dialog, and the dialog closing gives the focus to "…"', async () => {
    layout()
    render(
      <ActionCorner className="flex">
        <button type="button">Export</button>
        <Settings />
      </ActionCorner>
    )
    fireEvent.click(more(), { detail: 1 })
    const row = screen.getByRole('menuitem', { name: 'Settings' })
    row.focus()
    fireEvent.click(row)
    expect(more()).toHaveAttribute('aria-expanded', 'false')
    expect(screen.getByRole('dialog')).toBeInTheDocument()
    await frame()
    fireEvent.click(screen.getByRole('button', { name: 'Done' }))
    await frame()
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(more()).toHaveFocus()
  })

  it('keeps a popup a row renders in place, without the menu, and never makes rows of its buttons', async () => {
    layout()
    const { container } = render(
      <ActionCorner className="flex">
        <button type="button">Export</button>
        <Settings inPlace />
      </ActionCorner>
    )
    fireEvent.click(more(), { detail: 1 })
    fireEvent.click(screen.getByRole('menuitem', { name: 'Settings' }))
    const box = container.querySelector('.action-corner')!
    expect(more()).toHaveAttribute('aria-expanded', 'false')
    expect(box).toHaveAttribute('data-held')
    await frame()
    const done = screen.getByRole('button', { name: 'Done' })
    expect(done.getClientRects()).toHaveLength(1)
    expect(done).not.toHaveAttribute('data-fold-item')
    fireEvent.click(done)
    await frame()
    expect(box).not.toHaveAttribute('data-held')
  })

  it('goes when another pop-up opens elsewhere', () => {
    function Elsewhere() {
      const [open, setOpen] = useState(false)
      const btn = useRef<HTMLButtonElement>(null)
      return (
        <>
          <button ref={btn} type="button" onClick={() => setOpen(true)}>
            Filters
          </button>
          <Popover open={open} anchor={btn} role="listbox" onDismiss={() => setOpen(false)}>
            <span>Option</span>
          </Popover>
        </>
      )
    }
    render(
      <>
        <Elsewhere />
        <ActionCorner className="flex">
          <button type="button">Export</button>
          <button type="button">Print</button>
        </ActionCorner>
      </>
    )
    fireEvent.click(more(), { detail: 0 })
    expect(more()).toHaveAttribute('aria-expanded', 'true')
    // By keyboard, without a press outside the menu.
    fireEvent.click(screen.getByRole('button', { name: 'Filters' }), { detail: 0 })
    expect(screen.getByRole('listbox')).toBeInTheDocument()
    expect(more()).toHaveAttribute('aria-expanded', 'false')
  })

  it('closes on a tap outside', () => {
    corner()
    fireEvent.click(more(), { detail: 1 })
    fireEvent.pointerDown(document.body)
    expect(more()).toHaveAttribute('aria-expanded', 'false')
  })
})
