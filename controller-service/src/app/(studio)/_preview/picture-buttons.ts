// The studio preview's picture buttons: one on every place a picture from the content fills (`data-pic`, set by the
// page's interpreter in the preview only). A blank place shows "Add picture" all the time, a filled one "Change
// picture" while the pointer is over it (always on a touch screen) or the button has the focus.

const ICON =
  '<svg aria-hidden="true" viewBox="0 0 24 24" width="1.25em" height="1.25em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M16 5h6M19 2v6M21 11.5V19a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h7.5"/><path d="m21 15-3.1-3.1a2 2 0 0 0-2.8 0L6 21"/><circle cx="9" cy="9" r="2"/></svg>'
const MIN_EDGE = 28
/** On-screen width a button with its words needs. */
const LABEL_ROOM = 170

interface Rect {
  left: number
  top: number
  right: number
  bottom: number
}

/** What of an element shows: its box inside the window and every ancestor that clips (a carousel, a rounded frame). */
function shownRect(el: HTMLElement): Rect | null {
  const b = el.getBoundingClientRect()
  const r: Rect = { left: Math.max(0, b.left), top: Math.max(0, b.top), right: Math.min(window.innerWidth, b.right), bottom: Math.min(window.innerHeight, b.bottom) }
  for (let a = el.parentElement; a && a !== document.body; a = a.parentElement) {
    const cs = getComputedStyle(a)
    if (cs.display === 'none' || cs.visibility === 'hidden') return null
    if (cs.overflowX === 'visible' && cs.overflowY === 'visible') continue
    const c = a.getBoundingClientRect()
    if (cs.overflowX !== 'visible') [r.left, r.right] = [Math.max(r.left, c.left), Math.min(r.right, c.right)]
    if (cs.overflowY !== 'visible') [r.top, r.bottom] = [Math.max(r.top, c.top), Math.min(r.bottom, c.bottom)]
  }
  return r.right - r.left >= MIN_EDGE && r.bottom - r.top >= MIN_EDGE ? r : null
}

/** How small the wizard draws this frame, so the buttons stay readable. */
function frameScale(): number {
  try {
    const f = window.frameElement
    return (f && f.getBoundingClientRect().width / window.innerWidth) || 1
  } catch {
    return 1
  }
}

export function pictureButtons(on: () => boolean, words: { add: string; change: string }, pick: (spot: string, ratio: number) => void) {
  const layer = document.createElement('div')
  // The visual editor's canvas leaves clicks in its own overlays alone.
  layer.setAttribute('data-e-overlay', '')
  layer.style.cssText = 'position:fixed;inset:0;pointer-events:none;z-index:2147482000'
  document.body.appendChild(layer)
  const touch = window.matchMedia?.('(hover: none)').matches ?? false
  const buttons = new Map<HTMLElement, HTMLButtonElement>()
  let pointer: { x: number; y: number } | null = null
  let raf = 0
  let timer: ReturnType<typeof setInterval> | null = null

  const make = (el: HTMLElement) => {
    const b = document.createElement('button')
    b.type = 'button'
    b.innerHTML = ICON
    b.appendChild(document.createElement('span'))
    b.addEventListener('click', e => {
      e.preventDefault()
      const r = el.getBoundingClientRect()
      if (el.dataset.pic) pick(el.dataset.pic, r.height ? r.width / r.height : 1)
    })
    b.addEventListener('focus', place)
    b.addEventListener('blur', place)
    layer.appendChild(b)
    buttons.set(el, b)
    return b
  }

  function place() {
    const spots = on() ? [...document.querySelectorAll<HTMLElement>('[data-pic]')] : []
    for (const [el, b] of buttons) {
      if (spots.includes(el)) continue
      b.remove()
      buttons.delete(el)
    }
    if (!spots.length) return
    const scale = frameScale()
    const size = Math.min(26, 12.5 / Math.min(1, scale))
    for (const el of spots) {
      const b = buttons.get(el) ?? make(el)
      const r = shownRect(el)
      if (!r) {
        b.style.display = 'none'
        continue
      }
      const blank = el.hasAttribute('data-pic-blank')
      const word = blank ? words.add : words.change
      const span = b.lastElementChild as HTMLElement
      if (span.textContent !== word) {
        span.textContent = word
        b.setAttribute('aria-label', word)
        b.title = word
      }
      const roomy = (r.right - r.left) * scale >= LABEL_ROOM
      const over = !!pointer && pointer.x >= r.left && pointer.x <= r.right && pointer.y >= r.top && pointer.y <= r.bottom
      const show = blank || touch || over || document.activeElement === b
      b.style.cssText = `position:absolute;display:inline-flex;align-items:center;gap:.4em;border:0;border-radius:999px;cursor:pointer;white-space:nowrap;font:600 ${size}px/1.2 system-ui,sans-serif;padding:${roomy ? '.55em .9em' : '.6em'};color:#fff;background:${blank ? '#b4552f' : 'rgba(27,23,20,.88)'};box-shadow:0 1px 5px rgba(0,0,0,.35);opacity:${show ? 1 : 0};pointer-events:${show ? 'auto' : 'none'}`
      span.style.display = roomy ? '' : 'none'
      const gap = size * 0.8
      b.style.left = `${Math.max(r.left + 4, r.right - b.offsetWidth - gap)}px`
      b.style.top = `${Math.min(r.top + gap, Math.max(r.top + 2, r.bottom - b.offsetHeight - 2))}px`
    }
  }
  const soon = () => {
    if (!raf)
      raf = requestAnimationFrame(() => {
        raf = 0
        place()
      })
  }
  const onMove = (e: PointerEvent) => {
    pointer = { x: e.clientX, y: e.clientY }
    if (buttons.size) soon()
  }
  const onLeave = () => {
    pointer = null
    soon()
  }
  document.addEventListener('pointermove', onMove, { passive: true })
  document.documentElement.addEventListener('pointerleave', onLeave)
  window.addEventListener('scroll', soon, true)
  window.addEventListener('resize', soon)
  return {
    /** Buttons were switched on or off. */
    refresh() {
      place()
      // Pictures load, slides move and sections fade in: the buttons follow.
      if (on() && !timer) timer = setInterval(soon, 700)
      else if (!on() && timer) {
        clearInterval(timer)
        timer = null
      }
    },
    dispose() {
      if (timer) clearInterval(timer)
      cancelAnimationFrame(raf)
      document.removeEventListener('pointermove', onMove)
      document.documentElement.removeEventListener('pointerleave', onLeave)
      window.removeEventListener('scroll', soon, true)
      window.removeEventListener('resize', soon)
      layer.remove()
    },
  }
}
