import { useState } from 'react'
import { createPortal } from 'react-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, fireEvent, render, screen } from '@testing-library/react'
import { HOLD_MS } from '@/components/admin/kit/hold'
import { PickHint, TickCard } from '@/components/admin/kit/tick-card'

const opened = vi.fn()
const NAMES = ['Anvil', 'Bolt']

function List() {
  const [picked, setPicked] = useState<string[]>([])
  return (
    <>
      {NAMES.map(n => (
        <TickCard key={n} on={picked.includes(n)} picking={picked.length > 0} onToggle={() => setPicked(p => (p.includes(n) ? p.filter(x => x !== n) : [...p, n]))}>
          <button type="button" onClick={() => opened(n)}>{n}</button>
          <input aria-label={`Price of ${n}`} />
          {createPortal(<button type="button" onClick={() => opened(`menu ${n}`)}>{`Menu of ${n}`}</button>, document.body)}
        </TickCard>
      ))}
    </>
  )
}

const press = (el: Element, more = {}) => fireEvent.pointerDown(el, { pointerType: 'touch', isPrimary: true, clientX: 5, clientY: 5, ...more })
const wait = (ms: number) => act(() => void vi.advanceTimersByTime(ms))
const hold = (el: Element) => {
  press(el)
  wait(HOLD_MS)
  fireEvent.pointerUp(el)
  fireEvent.click(el)
  wait(400)
}
const marks = () => screen.getAllByRole('checkbox').map(b => (b as HTMLInputElement).checked)
const card = (name: string) => screen.getByRole('button', { name })

beforeEach(() => {
  vi.useFakeTimers()
  opened.mockReset()
  localStorage.clear()
})
afterEach(() => vi.useRealTimers())

describe('TickCard', () => {
  it('opens on a tap, is picked when held, and then a tap picks or drops instead of opening', () => {
    render(<List />)
    fireEvent.click(card('Anvil'))
    expect(opened.mock.calls).toEqual([['Anvil']])
    hold(card('Anvil'))
    expect(marks()).toEqual([true, false])
    fireEvent.click(card('Bolt'))
    expect(marks()).toEqual([true, true])
    fireEvent.click(card('Anvil'))
    fireEvent.click(card('Bolt'))
    expect(marks()).toEqual([false, false])
    expect(opened).toHaveBeenCalledTimes(1)
    fireEvent.click(card('Bolt'))
    expect(opened).toHaveBeenLastCalledWith('Bolt')
  })

<<<<<<< HEAD
=======
  it('keeps the click of the lifting finger from listeners on the document too: there React listens on our pages', () => {
    const heard = vi.fn()
    document.addEventListener('click', heard, true)
    render(<List />)
    hold(card('Anvil'))
    expect(heard).not.toHaveBeenCalled()
    fireEvent.click(card('Bolt'))
    expect(heard).toHaveBeenCalledTimes(1)
    document.removeEventListener('click', heard, true)
  })

>>>>>>> claude/long-press-select
  it('takes neither a scroll nor a short press for a hold, nor a press in a field', () => {
    render(<List />)
    press(card('Anvil'))
    fireEvent.pointerMove(card('Anvil'), { clientX: 5, clientY: 40 })
    wait(HOLD_MS)
    press(card('Anvil'))
    wait(HOLD_MS - 50)
    fireEvent.pointerUp(card('Anvil'))
    wait(HOLD_MS)
    press(screen.getByLabelText('Price of Anvil'))
    wait(HOLD_MS)
    expect(marks()).toEqual([false, false])
  })

  it('leaves a field and an open pop-up alone while rows are picked', () => {
    render(<List />)
    hold(card('Anvil'))
    fireEvent.click(screen.getByLabelText('Price of Bolt'))
    fireEvent.click(card('Menu of Bolt'))
    expect(marks()).toEqual([true, false])
    expect(opened).toHaveBeenLastCalledWith('menu Bolt')
  })

  it('a row that brings its own box gets no second one', () => {
    render(<TickCard on picking onToggle={() => {}} inRow><input type="checkbox" aria-label="Own" /></TickCard>)
    expect(screen.getAllByRole('checkbox')).toHaveLength(1)
  })
})

describe('PickHint', () => {
  const touch = (matches: boolean) => vi.stubGlobal('matchMedia', () => ({ matches, addEventListener() {}, removeEventListener() {} }))
  afterEach(() => vi.unstubAllGlobals())

  it('stands on a touch screen until it is closed, for good', () => {
    touch(true)
    const { unmount } = render(<PickHint />)
    expect(screen.getByText('Press and hold an entry to select it.')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Close' }))
    expect(screen.queryByText(/Press and hold/)).toBeNull()
    unmount()
    render(<PickHint />)
    expect(screen.queryByText(/Press and hold/)).toBeNull()
  })

  it('is not said to a mouse, nor once somebody has held a card', () => {
    touch(false)
    const { unmount } = render(<PickHint />)
    expect(screen.queryByText(/Press and hold/)).toBeNull()
    unmount()
    touch(true)
    const list = render(<List />)
    hold(card('Anvil'))
    list.unmount()
    render(<PickHint />)
    expect(screen.queryByText(/Press and hold/)).toBeNull()
  })
})
