import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { useState } from 'react'
import { render, screen, fireEvent, act, waitFor } from '@testing-library/react'
import { ActionCorner, PageActionsTarget, PrimarySlot } from '@/components/admin/kit/core'

vi.mock('next/link', () => ({
  default: ({ href, children, ...rest }: any) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}))

// Phones (docs/MOBILE_UI.md): two or more actions fold behind "…", a menu you can use by keyboard.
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

describe('choosing from the "…" menu', () => {
  it('runs the action and closes the menu', async () => {
    const onExport = vi.fn()
    corner(onExport)
    fireEvent.click(more(), { detail: 1 })
    fireEvent.click(screen.getByRole('menuitem', { name: 'Export' }))
    expect(onExport).toHaveBeenCalledTimes(1)
    await waitFor(() => expect(more()).toHaveAttribute('aria-expanded', 'false'))
  })

  it('stays open while an action shows a popup of its own, and closes with it', async () => {
    render(
      <ActionCorner className="flex">
        <button type="button">Export</button>
        <Share />
      </ActionCorner>
    )
    fireEvent.click(more(), { detail: 1 })
    fireEvent.click(screen.getByRole('menuitem', { name: 'Share' }))
    await act(() => new Promise(r => setTimeout(r, 20)))
    expect(more()).toHaveAttribute('aria-expanded', 'true')
    fireEvent.click(screen.getByRole('menuitem', { name: 'Share' }))
    await waitFor(() => expect(more()).toHaveAttribute('aria-expanded', 'false'))
  })

  it('closes on a tap outside', () => {
    corner()
    fireEvent.click(more(), { detail: 1 })
    fireEvent.pointerDown(document.body)
    expect(more()).toHaveAttribute('aria-expanded', 'false')
  })
})
