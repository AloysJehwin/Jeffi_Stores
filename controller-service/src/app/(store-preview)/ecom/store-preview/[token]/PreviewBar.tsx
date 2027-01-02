'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import { Info, X } from 'lucide-react'
import { Dialog } from '@/components/admin/kit/dialog'
import { useConfirm } from '@/contexts/ConfirmContext'
import { STAFF_VISIT, previewApi, previewPath } from '@controller/lib/store-preview/model'
import { previewPageOf, type MenuLink } from '@controller/lib/store-preview/pages'

// The frame around a store preview: the bar with the one next step, a sheet that says what this is, and what a click in
// the design does. A link to a page the preview has opens it; everything else says that it works in the real store.

/** On the design, not on the photo credits below it: their links leave the site. */
const PREVIEW_PAGE = '[data-preview-page]'
const CARD = '.ui-card'
/** Needs the store: controls the design draws without a function, and the heart, share and add buttons on the built-in product card. */
const NEEDS_STORE = `[role="presentation"], ${CARD} button`

export interface BarWords {
  /** The button that opens the sheet, and the sheet's title. */
  label: string
  about: string
  until: string
  take: string
  later: string
  remove: string
  removeTitle: string
  removeBody: string
  keep: string
  failed: string
  close: string
  /** The design's phone menu button by its label: its own menu needs a cart. */
  openMenu: string
}

const NOTE_MS = 5000
const REFRESH_MS = 8000
const REFRESHES = 12

export default function PreviewBar({ token, name, lang, dir, words, menu, filling }: {
  token: string
  name: string
  lang: string
  dir: 'ltr' | 'rtl'
  words: BarWords
  menu: MenuLink[]
  filling: boolean
}) {
  const base = previewPath(token)
  const mark = `store-preview:${token}`
  const router = useRouter()
  const confirm = useConfirm()
  const [note, setNote] = useState('')
  /** What this page is, above the buttons: on the first page of a visit, until it is closed for good. */
  const [intro, setIntro] = useState(false)
  // One pop-up at a time.
  const [open, setOpen] = useState<'about' | 'menu' | null>(null)
  const timer = useRef<ReturnType<typeof setTimeout>>()
  const { later, openMenu } = words

  const say = useCallback((text: string) => {
    setNote(text)
    clearTimeout(timer.current)
    timer.current = setTimeout(() => setNote(''), NOTE_MS)
  }, [])
  useEffect(() => () => clearTimeout(timer.current), [])

  const send = useCallback(
    (action: 'open' | 'remove') =>
      fetch(previewApi(token), { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action }), keepalive: true })
        .then(r => r.ok)
        .catch(() => false),
    [token]
  )

  // Once a visit, from the browser: the robots that fetch a link's card run no scripts.
  useEffect(() => {
    const staff = window.location.hash === STAFF_VISIT
    if (staff) window.history.replaceState(window.history.state, '', window.location.pathname + window.location.search)
    let closed = false
    try {
      if (sessionStorage.getItem(mark)) return
      sessionStorage.setItem(mark, '1')
      closed = !!localStorage.getItem(mark)
    } catch {}
    setIntro(!closed)
    if (!staff) void send('open')
  }, [mark, send])

  const closeLine = () => {
    setNote('')
    setIntro(false)
    try {
      localStorage.setItem(mark, '1')
    } catch {}
  }

  // A preview opened right after it was made gets its pictures while it is looked at.
  useEffect(() => {
    if (!filling) return
    let left = REFRESHES
    const t = setInterval(() => (left-- > 0 ? router.refresh() : clearInterval(t)), REFRESH_MS)
    return () => clearInterval(t)
  }, [filling, router])

  useEffect(() => {
    const go = (href: string) => {
      const anchor = /^#([A-Za-z][\w-]*)$/.exec(href)?.[1]
      if (anchor) return document.getElementById(anchor)?.scrollIntoView({ behavior: 'smooth', block: 'start' })
      let u: URL | null = null
      try {
        u = new URL(href, window.location.origin)
      } catch {}
      // A design's own links already stand under the preview's address; some parts write the store's.
      const path = !u ? '' : u.pathname === base || u.pathname.startsWith(`${base}/`) ? u.pathname.slice(base.length) || '/' : u.pathname
      if (u?.origin !== window.location.origin || !previewPageOf(path, u.searchParams)) return say(later)
      window.location.assign(`${base}${path === '/' ? '' : path}${u.search}`)
    }
    const inPage = (t: EventTarget | null) => (t instanceof Element && t.closest(PREVIEW_PAGE) ? t : null)
    const stop = (e: Event) => {
      e.preventDefault()
      e.stopPropagation()
    }
    const onClick = (e: MouseEvent) => {
      const el = inPage(e.target)
      if (!el) return
      const a = el.closest('a[href]')
      const control = el.closest(NEEDS_STORE)
      const needsStore = !!control && !(a && control.contains(a))
      const menuButton = el.closest('button')?.getAttribute('aria-label') === openMenu
      // Tabs, questions that open, the search field and a carousel's arrows work by themselves.
      if (!needsStore && !menuButton && !a) return
      stop(e)
      if (needsStore) say(later)
      else if (menuButton) setOpen('menu')
      else go(a?.getAttribute('href') ?? '')
    }
    const onSubmit = (e: Event) => {
      const form = inPage(e.target)
      if (!form) return
      stop(e)
      if (form.getAttribute('role') !== 'search') return say(later)
      const q = form.querySelector('input')?.value.trim()
      if (q) go(`/products?search=${encodeURIComponent(q)}`)
    }
    // A long press on the built-in card would open its "add to cart" window.
    const onPress = (e: PointerEvent) => {
      if (e.pointerType === 'touch' && inPage(e.target)?.closest(CARD)) e.stopPropagation()
    }
    window.addEventListener('click', onClick, true)
    window.addEventListener('pointerdown', onPress, true)
    window.addEventListener('submit', onSubmit, true)
    return () => {
      window.removeEventListener('click', onClick, true)
      window.removeEventListener('pointerdown', onPress, true)
      window.removeEventListener('submit', onSubmit, true)
    }
  }, [base, later, openMenu, say])

  const remove = async () => {
    setOpen(null)
    const sure = await confirm({ title: words.removeTitle, message: words.removeBody, confirmLabel: words.remove, cancelLabel: words.keep, variant: 'danger' })
    if (!sure) return
    if (await send('remove')) window.location.replace(base)
    else say(words.failed)
  }

  const line = note || (intro ? words.about : '')
  const close = () => setOpen(null)
  return (
    <>
      <aside
        lang={lang}
        dir={dir}
        data-preview-bar=""
        data-foot-bar=""
        className="fixed inset-x-0 bottom-0 z-[90] border-t border-border-secondary bg-surface-elevated px-4 pb-[max(0.5rem,env(safe-area-inset-bottom))] pt-2 text-foreground shadow-[0_-6px_24px_rgba(0,0,0,0.12)]"
      >
        <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-x-3 gap-y-2">
          <div className={line ? 'flex w-full min-w-0 items-center gap-3 md:order-1 md:w-auto md:flex-1' : 'sr-only'}>
            <p role="status" className="line-clamp-2 min-w-0 flex-1 break-words text-[13px] leading-snug text-foreground-secondary">
              {line}
            </p>
            {line && (
              <button type="button" onClick={closeLine} aria-label={words.close} className="relative hit-44 shrink-0 rounded text-foreground-muted hover:text-foreground">
                <X aria-hidden="true" className="h-4 w-4" />
              </button>
            )}
          </div>
          <button type="button" onClick={() => setOpen('about')} aria-haspopup="dialog" className="control-md shrink-0 border border-border-default font-medium text-foreground hover:bg-surface-secondary">
            <Info aria-hidden="true" className="h-4 w-4 shrink-0" />
            {words.label}
          </button>
          <a href={`${base}/take`} className="control-md flex-1 whitespace-nowrap bg-foreground font-semibold text-surface hover:opacity-90 md:order-2 md:ms-auto md:flex-none">
            {words.take}
          </a>
        </div>
      </aside>
      <Dialog
        open={open === 'about'}
        onClose={close}
        title={<span lang={lang}>{words.label}</span>}
        size="sm"
        footer={
          <a lang={lang} href={`${base}/take`} className="control-md whitespace-nowrap bg-foreground font-semibold text-surface hover:opacity-90">
            {words.take}
          </a>
        }
      >
        <div lang={lang} dir={dir} className="space-y-2 break-words text-sm text-foreground-secondary">
          <p>{words.about}</p>
          <p>{words.until}</p>
          <button type="button" onClick={remove} className="flex min-h-11 items-center text-start font-medium text-foreground underline underline-offset-4 hover:no-underline">
            {words.remove}
          </button>
        </div>
      </Dialog>
      <Dialog open={open === 'menu'} onClose={close} title={name} size="sm">
        <ul className="divide-y divide-border">
          {menu.map(m => (
            <li key={m.href}>
              <a href={`${base}${m.href === '/' ? '' : m.href}`} className="flex min-h-11 items-center break-words py-2 text-sm font-medium text-foreground hover:underline">
                {m.label}
              </a>
            </li>
          ))}
        </ul>
      </Dialog>
    </>
  )
}
