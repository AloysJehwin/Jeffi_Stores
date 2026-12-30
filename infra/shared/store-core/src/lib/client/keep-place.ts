// What a person has on screen, kept over the full load a new release brings (LiveRefresh): how far each area is
// scrolled, the text typed into its fields, and the cursor. Written as the page goes, read once when the same page
// comes back.

const KEY = 'live:place'
/** A place older than this belongs to an earlier visit. */
const FRESH_MS = 20_000
/** Rows and panels load after the page does: keep trying this long. */
const SETTLE_MS = 6000
const STEP_MS = 150
const MAX_FIELDS = 60

type Field = { at: string; label: string; value: string }
type Place = { path: string; when: number; scroll: { at: string; top: number; left: number }[]; fields: Field[]; focus: { at: string; start: number | null; end: number | null } | null }

const TEXT = new Set(['text', 'search', 'email', 'tel', 'url', 'number', ''])
type TextField = HTMLInputElement | HTMLTextAreaElement
export const isTextField = (el: unknown): el is TextField =>
  el instanceof HTMLTextAreaElement || (el instanceof HTMLInputElement && TEXT.has(el.type) && !/^(cc-|one-time-code|current-password|new-password)/.test(el.autocomplete ?? ''))

/** Where an element sits: its steps down from the body. */
function pathOf(el: Element): string {
  const steps: string[] = []
  for (let e: Element | null = el; e && e !== document.body; e = e.parentElement) {
    const tag = e.tagName
    let n = 1
    for (let s = e.previousElementSibling; s; s = s.previousElementSibling) if (s.tagName === tag) n++
    steps.unshift(`${tag.toLowerCase()}:nth-of-type(${n})`)
  }
  return steps.length ? `body > ${steps.join(' > ')}` : 'body'
}

const find = (at: string): Element | null => {
  try {
    return document.querySelector(at)
  } catch {
    return null
  }
}
const labelOf = (el: Element) => [el.getAttribute('name'), el.getAttribute('aria-label'), el.getAttribute('placeholder')].map(v => v ?? '').join('|')

/** Sets a field's text as typing would, so the component that owns it follows. */
function type(el: TextField, value: string) {
  const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype
  Object.getOwnPropertyDescriptor(proto, 'value')?.set?.call(el, value)
  el.dispatchEvent(new Event('input', { bubbles: true }))
}

/** Notes the place; `typed` are the fields the person wrote in. */
export function savePlace(typed: Iterable<Element>): void {
  try {
    const scroll: Place['scroll'] = []
    for (const el of [document.scrollingElement, ...document.querySelectorAll('main, [class*="overflow-"]')]) {
      if (el && (el.scrollTop > 0 || el.scrollLeft > 0)) scroll.push({ at: el === document.scrollingElement ? '' : pathOf(el), top: el.scrollTop, left: el.scrollLeft })
    }
    const fields: Field[] = []
    for (const el of typed) if (isTextField(el) && el.isConnected && fields.length < MAX_FIELDS) fields.push({ at: pathOf(el), label: labelOf(el), value: el.value })
    const on = document.activeElement
    const focus = isTextField(on) ? { at: pathOf(on), start: on.selectionStart, end: on.selectionEnd } : null
    if (!scroll.length && !fields.length && !focus) return sessionStorage.removeItem(KEY)
    const place: Place = { path: window.location.pathname + window.location.search, when: Date.now(), scroll, fields, focus }
    sessionStorage.setItem(KEY, JSON.stringify(place))
  } catch {
    /* storage off or full: the page just starts at the top */
  }
}

/** Loads the page anew, in place. */
export function reloadInPlace(typed: Iterable<Element>): void {
  savePlace(typed)
  window.location.reload()
}

/** Puts the place back once, step by step as the page fills; stops as soon as the person does something. */
export function restorePlace(): () => void {
  let place: Place | null = null
  try {
    place = JSON.parse(sessionStorage.getItem(KEY) ?? 'null')
    sessionStorage.removeItem(KEY)
  } catch {
    /* nothing kept */
  }
  if (!place || place.path !== window.location.pathname + window.location.search || Date.now() - place.when > FRESH_MS) return () => {}
  const until = Date.now() + SETTLE_MS
  const fields = [...place.fields]
  const scroll = [...place.scroll]
  let focus = place.focus
  let timer: ReturnType<typeof setTimeout> | null = null
  const stop = () => {
    if (timer) clearTimeout(timer)
    timer = null
    for (const e of ['pointerdown', 'wheel', 'touchmove', 'keydown']) window.removeEventListener(e, stop, true)
  }
  const step = () => {
    timer = null
    for (let i = fields.length - 1; i >= 0; i--) {
      const el = find(fields[i].at)
      if (!isTextField(el) || labelOf(el) !== fields[i].label) continue
      if (el.value !== fields[i].value) type(el, fields[i].value)
      fields.splice(i, 1)
    }
    if (focus && !fields.length) {
      const el = find(focus.at)
      if (isTextField(el)) {
        el.focus({ preventScroll: true })
        try {
          if (focus.start != null) el.setSelectionRange(focus.start, focus.end)
        } catch {
          /* number and email fields have no caret position */
        }
        focus = null
      }
    }
    for (let i = scroll.length - 1; i >= 0; i--) {
      const s = scroll[i]
      const el = s.at ? find(s.at) : document.scrollingElement
      if (!el) continue
      el.scrollTop = s.top
      el.scrollLeft = s.left
      // A long list comes page by page: scrolled to its end, it loads the next one.
      if (Math.abs(el.scrollTop - s.top) < 2) scroll.splice(i, 1)
    }
    if ((fields.length || scroll.length || focus) && Date.now() < until) timer = setTimeout(step, STEP_MS)
    else stop()
  }
  for (const e of ['pointerdown', 'wheel', 'touchmove', 'keydown']) window.addEventListener(e, stop, { capture: true, passive: true })
  step()
  return stop
}
