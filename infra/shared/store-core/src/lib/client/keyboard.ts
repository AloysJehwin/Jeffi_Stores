// The phone's on-screen keyboard: what is typed in stays in sight, in every web app (infra/docs/MOBILE_UI.md).
// Android shrinks the page for it (`interactiveWidget` in app-shell/RootLayout.tsx); iPhones lay it over the page, so
// there the field's own layer and scroll area get the room.

/** Less than this between the page's height and what can be seen is a browser bar, not a keyboard. */
export const KEYBOARD = 120
/** Fields a keyboard opens for. */
export const TYPED =
  'input:not([type=checkbox]):not([type=radio]):not([type=range]):not([type=color]), textarea, select, [contenteditable="true"]'
/** Kept free between a field and what covers the page below it. */
const GAP = 12

const scrolls = (el: Element) => /auto|scroll/.test(getComputedStyle(el).overflowY)
const isFixed = (el: HTMLElement) => getComputedStyle(el).position === 'fixed'
const atEnd = (el: HTMLElement) => el.scrollTop > 0 && el.scrollHeight - el.clientHeight - el.scrollTop < 8

function up(from: Element | null, is: (el: HTMLElement) => boolean): HTMLElement | null {
  for (let el = from; el && el !== document.body && el !== document.documentElement; el = el.parentElement)
    if (el instanceof HTMLElement && is(el)) return el
  return null
}

/** Watches the keyboard until the returned function is called. `html[data-keyboard]` stands while it is open. */
export function watchKeyboard(): () => void {
  const vv = window.visualViewport
  if (!vv || !window.matchMedia?.('(pointer: coarse)').matches) return () => {}
  let width = window.innerWidth
  let tallest = Math.max(window.innerHeight, vv.height)
  let field: HTMLElement | null = null
  let height = 0
  let offset = 0
  let layer: HTMLElement | null = null
  let frame = 0
  const changed: [HTMLElement, string, string][] = []
  let chats: HTMLElement[] = []

  const style = (el: HTMLElement, values: Record<string, string>) => {
    for (const [k, v] of Object.entries(values)) {
      if (!changed.some(c => c[0] === el && c[1] === k)) changed.push([el, k, el.style.getPropertyValue(k)])
      el.style.setProperty(k, v)
    }
  }
  const reset = () => {
    layer = null
    for (const [el, k, was] of changed.splice(0).reverse()) el.style.setProperty(k, was)
  }

  /** Scrolls the field above whatever covers it; the area gets more room where it has come to its end. */
  const reveal = (el: HTMLElement) => {
    const area = up(el.parentElement, scrolls) ?? (document.scrollingElement as HTMLElement | null)
    if (!area) return
    const page = area === document.scrollingElement
    const box = page ? null : area.getBoundingClientRect()
    const top = Math.max(vv.offsetTop, box?.top ?? 0) + GAP
    const seen = vv.offsetTop + vv.height
    let foot = Math.min(seen, box?.bottom ?? Infinity) - GAP
    // What the keyboard covers of this area; nothing once its layer stands above it.
    let cover = Math.max(0, Math.round((box?.bottom ?? window.innerHeight) - seen))
    const move = (): void => {
      const r = el.getBoundingClientRect()
      // A field taller than the room shows its first lines.
      const by = r.height > foot - top ? r.top - top : r.bottom > foot ? r.bottom - foot : r.top < top ? r.top - top : 0
      if (!by) return
      const left = area.scrollHeight - area.clientHeight - area.scrollTop
      if (by > left && cover > 0) {
        style(area, { 'padding-bottom': `${parseFloat(getComputedStyle(area).paddingBottom || '0') + cover}px` })
        cover = 0
        // What is as high as the area has moved up with that already.
        return move()
      }
      area.scrollTop += by
    }
    move()
    // A bar that sticks to the foot of the page (Save, the pager) can still lie on the field.
    const r = el.getBoundingClientRect()
    const hit = document.elementFromPoint?.(r.left + r.width / 2, Math.min(r.bottom, foot) - 2)
    const bar = hit && !el.contains(hit) && !hit.contains(el) ? up(hit, x => /sticky|fixed/.test(getComputedStyle(x).position) && !x.contains(el)) : null
    if (!bar) return
    foot = bar.getBoundingClientRect().top - GAP
    if (foot > top) move()
  }

  /** The layer fills what can be seen. iPhones also push the page up for a field, and a layer fixed to its top with it. */
  const place = () => {
    offset = vv.offsetTop
    if (!layer) return
    const cover = Math.max(0, Math.round(window.innerHeight - vv.height - offset))
    layer.style.setProperty('top', changed.find(c => c[0] === layer && c[1] === 'top')?.[2] ?? layer.style.top)
    style(layer, { bottom: `${cover}px`, 'max-height': `${Math.round(vv.height)}px` })
    if (layer.getBoundingClientRect().top < offset - 1) style(layer, { top: `${Math.round(offset)}px` })
  }

  const fit = () => {
    const el = field
    if (!el?.isConnected) return
    reset()
    if (window.innerHeight - vv.height > KEYBOARD) {
      let outer: HTMLElement | null = null
      for (let x = up(el, isFixed); x; x = up(x.parentElement, isFixed)) outer = x
      // The kit's dialogs stand above the keyboard by themselves (useKeyboardFit).
      const box = outer && !outer.closest('[data-keyboard-fit]') ? outer.getBoundingClientRect() : null
      if (box && box.bottom >= vv.offsetTop + vv.height - 1) layer = outer
    }
    place()
    reveal(el)
    for (const chat of chats) chat.scrollTop = chat.scrollHeight
  }

  const read = () => {
    // Zoomed in, the browser follows the field itself.
    if (vv.scale > 1.01) return
    if (window.innerWidth !== width) {
      width = window.innerWidth
      tallest = 0
    }
    tallest = Math.max(tallest, window.innerHeight, vv.height)
    const el = document.activeElement
    const typing = el instanceof HTMLElement && el.matches(TYPED) ? el : null
    const open = !!typing && tallest - vv.height > KEYBOARD
    if (!open) {
      if (!field) {
        // Chats that show their newest message keep showing it once the keyboard takes its room.
        chats = [...document.querySelectorAll('[role="log"], [data-chat-log]')].flatMap(log => up(log, scrolls) ?? []).filter(atEnd)
        return
      }
      field = null
      height = 0
      cancelAnimationFrame(frame)
      delete document.documentElement.dataset.keyboard
      reset()
      return
    }
    // Only for a new field or a new height: whoever scrolls on while typing is left alone.
    if (typing === field && Math.abs(vv.height - height) < 2) {
      if (Math.abs(vv.offsetTop - offset) >= 1) place()
      return
    }
    field = typing
    height = vv.height
    document.documentElement.dataset.keyboard = ''
    // Two frames: dialogs and bars have answered to the new height by then.
    cancelAnimationFrame(frame)
    frame = requestAnimationFrame(() => (frame = requestAnimationFrame(fit)))
  }
  // Between two fields the focus is nowhere for a moment: read once it has landed.
  const later = () => setTimeout(read, 0)
  read()
  vv.addEventListener('resize', read)
  vv.addEventListener('scroll', read)
  document.addEventListener('focusin', read)
  document.addEventListener('focusout', later)
  return () => {
    vv.removeEventListener('resize', read)
    vv.removeEventListener('scroll', read)
    document.removeEventListener('focusin', read)
    document.removeEventListener('focusout', later)
    cancelAnimationFrame(frame)
    delete document.documentElement.dataset.keyboard
    reset()
  }
}
