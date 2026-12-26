import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { useState, type ComponentProps } from 'react'

import MediaChoices, { type MediaChoice } from '@/components/admin/ai/MediaChoices'
import MediaFooter from '@/components/admin/ai/MediaFooter'

const items: MediaChoice[] = ['a', 'b', 'c'].map(id => ({ id, url: `https://cdn/${id}.png`, alt: `The ${id}` }))
const words = { group: 'Pictures', earlier: 'Earlier', nth: (n: number, of: number) => `Picture ${n} of ${of}`, size: (w: number, h: number) => `${w} by ${h}` }

function Choices(props: Partial<ComponentProps<typeof MediaChoices>>) {
  const [chosen, setChosen] = useState<string[]>(props.chosen ?? ['a'])
  return <MediaChoices items={items} fresh={3} words={words} {...props} chosen={chosen} onChosen={setChosen} />
}
const radio = (n: number) => screen.getByRole('radio', { name: `Picture ${n} of 3` })
const box = (n: number) => screen.getByRole('checkbox', { name: `Picture ${n} of 3` })
const checked = (role: 'radio' | 'checkbox') => screen.queryAllByRole(role, { checked: true }).map(e => e.getAttribute('aria-label'))

afterEach(cleanup)

describe('MediaChoices', () => {
  it('is one tab stop, and the arrow keys, Home and End choose', () => {
    render(<Choices />)
    expect(screen.getAllByRole('radio').map(r => r.tabIndex)).toEqual([0, -1, -1])
    radio(1).focus()
    const steps = [
      ['ArrowRight', 2],
      ['ArrowDown', 3],
      ['ArrowRight', 1],
      ['ArrowUp', 3],
      ['Home', 1],
      ['End', 3],
      ['ArrowLeft', 2],
    ] as const
    for (const [key, to] of steps) {
      fireEvent.keyDown(document.activeElement!, { key })
      expect(document.activeElement).toBe(radio(to))
      expect(checked('radio')).toEqual([`Picture ${to} of 3`])
    }
    screen.getByRole('radiogroup').style.direction = 'rtl'
    fireEvent.keyDown(document.activeElement!, { key: 'ArrowLeft' })
    expect(document.activeElement).toBe(radio(3))
  })

  it('shows the chosen one large, with the size of the file when its maker doesn’t say', () => {
    render(<Choices />)
    fireEvent.click(radio(2))
    const large = screen.getByAltText('The b') as HTMLImageElement
    Object.defineProperties(large, { naturalWidth: { value: 800 }, naturalHeight: { value: 600 } })
    fireEvent.load(large)
    expect(screen.getByText('800 by 600')).toBeTruthy()
  })

  it('ticks several in order and stops at the limit', () => {
    render(<Choices max={2} chosen={[]} />)
    fireEvent.click(box(3))
    fireEvent.click(box(1))
    expect(box(3).textContent).toBe('1')
    expect(box(1).textContent).toBe('2')
    expect((box(2) as HTMLButtonElement).disabled).toBe(true)
    fireEvent.click(box(3))
    expect(checked('checkbox')).toEqual(['Picture 1 of 3'])
    expect((box(2) as HTMLButtonElement).disabled).toBe(false)
  })

  it('puts all it has under Earlier while a round runs, and keeps it choosable', () => {
    render(<Choices making={{ places: 2, ratio: 1, note: 'Queued' }} />)
    expect(screen.getByRole('group', { name: 'Earlier' }).querySelectorAll('[role=radio]')).toHaveLength(3)
    expect(screen.getByText('Queued')).toBeTruthy()
    fireEvent.click(radio(3))
    expect(checked('radio')).toEqual(['Picture 3 of 3'])
  })
})

describe('MediaFooter', () => {
  const generate = vi.fn()
  const use = vi.fn()
  const names = () => screen.getAllByRole('button').map(b => `${b.textContent}${(b as HTMLButtonElement).disabled ? ' (waits)' : ''}`)

  it('is Close and one main button until there is something to use, then the paid round is the quiet one', () => {
    const footer = { closeLabel: 'Close', onClose: vi.fn() }
    const { rerender } = render(<MediaFooter {...footer} main={{ label: 'Generate', onClick: generate }} />)
    expect(names()).toEqual(['Close', 'Generate'])
    rerender(<MediaFooter {...footer} running="Generating" main={{ label: 'Generate', onClick: generate }} />)
    expect(names()).toEqual(['Close', 'Generating (waits)'])
    rerender(<MediaFooter {...footer} again={{ label: 'Again for 2', onClick: generate }} main={{ label: 'Use', onClick: use }} />)
    expect(names()).toEqual(['Again for 2', 'Use'])
    // The press that started the round lost the focus; the next Enter uses what came.
    expect(document.activeElement?.textContent).toBe('Use')
    fireEvent.click(document.activeElement!)
    expect(use).toHaveBeenCalledTimes(1)
    expect(generate).not.toHaveBeenCalled()
    rerender(<MediaFooter {...footer} running="Generating" again={{ label: 'Again for 2', onClick: generate }} main={{ label: 'Use', onClick: use }} />)
    expect(names()).toEqual(['Generating (waits)', 'Use (waits)'])
  })
})
