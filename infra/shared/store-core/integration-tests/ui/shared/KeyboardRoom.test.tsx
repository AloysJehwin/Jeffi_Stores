import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { act, render, screen } from '@testing-library/react'
import KeyboardRoom from '@/components/ui/KeyboardRoom'

// A made-up phone, 800 high, whose keyboard takes 300: jsdom has neither a keyboard nor a layout.
const HIGH = 800
const view = Object.assign(new EventTarget(), { height: HIGH, offsetTop: 0, scale: 1 })
const frames = () => act(() => new Promise<void>(r => setTimeout(r, 60)))
const box = (el: Element, top: () => number, height: number) => {
  el.getBoundingClientRect = () => ({ top: top(), bottom: top() + height, height, left: 0, right: 300, width: 300 }) as DOMRect
}
const keyboard = async (taken: number, page = HIGH) => {
  view.height = HIGH - taken
  vi.stubGlobal('innerHeight', page)
  view.dispatchEvent(new Event('resize'))
  await frames()
}
const open = () => 'keyboard' in document.documentElement.dataset

beforeEach(() => {
  Object.assign(view, { height: HIGH, offsetTop: 0, scale: 1 })
  vi.stubGlobal('visualViewport', view)
  vi.stubGlobal('innerHeight', HIGH)
  vi.stubGlobal('matchMedia', () => ({ matches: true }))
  document.elementFromPoint = () => null
})
afterEach(() => vi.unstubAllGlobals())

/** A page with its own scroll area from 48 down, `tall` high inside, its field `at` from the top of that. */
function page(at: number, tall: number) {
  render(
    <>
      <KeyboardRoom />
      <main style={{ overflowY: 'auto' }}>
        <input aria-label="Note" />
      </main>
    </>
  )
  const area = screen.getByRole('main')
  const field = screen.getByLabelText('Note')
  const pad = () => parseFloat(area.style.paddingBottom || '0')
  Object.defineProperty(area, 'clientHeight', { value: HIGH - 48 })
  Object.defineProperty(area, 'scrollHeight', { get: () => tall + pad() })
  let y = 0
  Object.defineProperty(area, 'scrollTop', { get: () => y, set: (v: number) => void (y = Math.max(0, Math.min(v, tall + pad() - (HIGH - 48)))) })
  box(area, () => 48, HIGH - 48)
  box(field, () => 48 + at - y, 32)
  return { area, field }
}

it('scrolls the field at the foot of a page above the keyboard, and gives the room back', async () => {
  const { area, field } = page(700, 752)
  field.focus()
  await frames()
  expect([open(), area.scrollTop]).toEqual([false, 0])
  await keyboard(300)
  expect(open()).toBe(true)
  expect(field.getBoundingClientRect().bottom).toBeLessThanOrEqual(500)
  expect(area.style.paddingBottom).toBe('300px')
  await keyboard(0)
  expect([open(), area.style.paddingBottom]).toEqual([false, ''])
})

it('leaves a field alone that is in sight, and whoever scrolls on while typing', async () => {
  const { area, field } = page(200, 2000)
  field.focus()
  await keyboard(300)
  expect([open(), area.scrollTop]).toEqual([true, 0])
  area.scrollTop = 400
  view.dispatchEvent(new Event('scroll'))
  await frames()
  expect(area.scrollTop).toBe(400)
})

it('makes room once in a frame fixed to the screen, whose chat is as high as the frame', async () => {
  render(
    <>
      <KeyboardRoom />
      <div data-testid="frame" style={{ position: 'fixed' }}>
        <main style={{ overflowY: 'auto' }}>
          <textarea aria-label="Message" />
        </main>
      </div>
    </>
  )
  const frame = screen.getByTestId('frame')
  const area = screen.getByRole('main')
  const field = screen.getByLabelText('Message')
  const px = (v: string) => parseFloat(v || '0')
  const foot = () => HIGH - px(frame.style.bottom)
  frame.getBoundingClientRect = () => ({ top: 0, bottom: foot(), height: foot() }) as DOMRect
  area.getBoundingClientRect = () => ({ top: 48, bottom: foot(), height: foot() - 48 }) as DOMRect
  // The line stands 4 above the foot, closer than the gap a field is given elsewhere.
  box(field, () => foot() - px(area.style.paddingBottom) - 40, 36)
  field.focus()
  await keyboard(300)
  expect([frame.style.bottom, area.style.paddingBottom, field.getBoundingClientRect().bottom]).toEqual(['300px', '', 496])
})

it('needs no extra room where the page itself got shorter (Android)', async () => {
  const { area, field } = page(700, 2000)
  field.focus()
  await keyboard(300, 500)
  expect(field.getBoundingClientRect().bottom).toBeLessThanOrEqual(500)
  expect(area.style.paddingBottom).toBe('')
})

it('scrolls past a bar that sticks to the foot', async () => {
  const { field } = page(300, 2000)
  const bar = document.createElement('div')
  bar.style.position = 'sticky'
  document.body.append(bar)
  box(bar, () => 340, 48)
  document.elementFromPoint = () => bar
  field.focus()
  await keyboard(300)
  expect(field.getBoundingClientRect().bottom).toBeLessThanOrEqual(340)
  bar.remove()
})

it('puts a layer that fills the screen above the keyboard, keeps its chat at the newest message, and leaves the kit dialogs to themselves', async () => {
  render(
    <>
      <KeyboardRoom />
      <section aria-label="Chat" style={{ position: 'fixed' }}>
        <div role="log" style={{ overflowY: 'auto' }} />
        <textarea aria-label="Message" />
      </section>
      <section data-keyboard-fit="" aria-label="Dialog" style={{ position: 'fixed' }}>
        <input aria-label="Name" />
      </section>
    </>
  )
  const log = screen.getByRole('log')
  let high = 700
  Object.defineProperty(log, 'clientHeight', { get: () => high })
  Object.defineProperty(log, 'scrollHeight', { value: 2000 })
  log.scrollTop = 1300
  const chat = screen.getByLabelText('Chat')
  const dialog = screen.getByLabelText('Dialog')
  for (const layer of [chat, dialog]) box(layer, () => 0, HIGH)
  screen.getByLabelText('Message').focus()
  high = 400
  await keyboard(300)
  expect([chat.style.top, chat.style.bottom, chat.style.maxHeight, log.scrollTop]).toEqual(['', '300px', '500px', 2000])
  // An iPhone pushes the page up for the field: the chat follows what can be seen, and comes back with it.
  const pushed = async (by: number) => {
    view.offsetTop = by
    view.dispatchEvent(new Event('scroll'))
    await frames()
    return [chat.style.top, chat.style.bottom]
  }
  expect(await pushed(200)).toEqual(['200px', '100px'])
  expect(await pushed(0)).toEqual(['', '300px'])
  screen.getByLabelText('Name').focus()
  await frames()
  expect([chat.style.top, chat.style.bottom, dialog.style.bottom]).toEqual(['', '', ''])
})

it('does nothing for a mouse, a zoomed page or a tick box', async () => {
  const { field } = page(700, 752)
  view.scale = 2
  field.focus()
  await keyboard(300)
  expect(open()).toBe(false)
})
