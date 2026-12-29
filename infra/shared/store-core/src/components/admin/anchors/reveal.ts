import { normalizeLabel } from '@/lib/admin/search/anchors'

// Finding and showing a component on the page. Kit sections and fields mark their root with data-anchor; the label
// is matched as text, so the kit needs no key and the same link works in every language. A hand-marked element
// carries its label in data-anchor-label.

const HOST = '[data-anchor]'
const LABEL_TAGS = new Set(['H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'LABEL', 'LEGEND', 'P', 'SPAN', 'DT', 'SUMMARY', 'BUTTON'])

/** The host's own label (not one of a nested host's) reads `label`. */
export function hasLabel(host: Element, label: string): boolean {
  const want = normalizeLabel(label)
  const own = host.getAttribute('data-anchor-label')
  if (own != null) return normalizeLabel(own) === want
  const visit = (el: Element): boolean => {
    for (const child of Array.from(el.children)) {
      if (child.matches(HOST)) continue
      if (LABEL_TAGS.has(child.tagName) && normalizeLabel(child.textContent || '') === want) return true
      if (visit(child)) return true
    }
    return false
  }
  return visit(host)
}

/** The host's own label text (its first heading or label), for a title that isn't a plain string. */
export function ownLabel(host: Element): string {
  const own = host.getAttribute('data-anchor-label')
  if (own != null) return own.trim()
  const visit = (el: Element): string => {
    for (const child of Array.from(el.children)) {
      if (child.matches(HOST)) continue
      if (/^H[1-6]$|^LABEL$|^LEGEND$/.test(child.tagName)) return (child.textContent || '').trim()
      const found = visit(child)
      if (found) return found
    }
    return ''
  }
  return visit(host)
}

const shown = (el: Element) => el.getClientRects().length > 0

/** The first shown host labelled `label`, else the first hidden one (a closed tab or section). */
export function findAnchor(label: string, root: ParentNode = document): HTMLElement | null {
  const hosts = Array.from(root.querySelectorAll<HTMLElement>(HOST)).filter(h => hasLabel(h, label))
  return hosts.find(shown) ?? hosts[0] ?? null
}

/** Opens what hides the host: closed <details> around it, or its own collapsed toggle. True when it changed something. */
export function openAround(host: HTMLElement): boolean {
  let changed = false
  for (let el: HTMLElement | null = host; el; el = el.parentElement) {
    if (el instanceof HTMLDetailsElement && !el.open) {
      el.open = true
      changed = true
    }
  }
  const toggle = host.querySelector<HTMLElement>('[data-anchor-toggle][aria-expanded="false"]')
  if (toggle && toggle.closest(HOST) === host) {
    toggle.click()
    changed = true
  }
  return changed
}

export const reducedMotion = () => typeof window !== 'undefined' && !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches

const RING_MS = 2600

/** Scrolls the host into view, rings it for a moment and moves focus to it (screen readers read its label). */
export function showAnchor(host: HTMLElement): void {
  const reduced = reducedMotion()
  host.scrollIntoView({ block: 'center', behavior: reduced ? 'auto' : 'smooth' })
  const before = { outline: host.style.outline, outlineOffset: host.style.outlineOffset, transition: host.style.transition }
  host.setAttribute('data-anchor-hit', '')
  host.style.outline = '2px solid var(--accent-500, #2563eb)'
  host.style.outlineOffset = host.getAttribute('data-anchor') === 'field' ? '6px' : '3px'
  if (!reduced) host.style.transition = 'outline-color 600ms ease-out'
  window.setTimeout(() => {
    if (!reduced) host.style.outlineColor = 'transparent'
    window.setTimeout(
      () => {
        host.removeAttribute('data-anchor-hit')
        Object.assign(host.style, before)
      },
      reduced ? 0 : 600
    )
  }, RING_MS)
  if (!host.hasAttribute('tabindex')) {
    host.setAttribute('tabindex', '-1')
    host.addEventListener('blur', () => host.removeAttribute('tabindex'), { once: true })
  }
  host.focus({ preventScroll: true })
}
