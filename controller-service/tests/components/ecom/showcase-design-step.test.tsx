import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import type { DesignChoice, DesignSectionState, ShowcaseDesignAction, ShowcaseDesignState } from '@/lib/site/themes/showcase/state'
import type { WordKey } from '@/lib/showcase/words'
import { readerLocale } from '../../../../infra/shared/store-core/tests/helpers/next-intl'

// A Showcase's design step: the page at once, designs tried on it before one is used, sections changed one at a time,
// words as fields or clicked in the preview. Only "Write it for me" and "Say what to change" use AI. Behind another
// tab it reads its page again once it is back after a save. On a phone the page stays in sight above the choices.

const showToast = vi.fn()
vi.mock('@/contexts/ToastContext', () => ({ useToast: () => ({ showToast }) }))
const confirm = vi.fn(async (_o: { message: string; confirmLabel?: string }) => true)
vi.mock('@/contexts/ConfirmContext', () => ({ useConfirm: () => confirm }))
// The screen's width when it is a phone's, null from md up (the test DOM is a desktop's).
let phoneWidth: number | null = null
vi.mock('@/components/admin/kit/chart-size', () => ({ usePhoneWidth: () => [() => {}, phoneWidth] }))
// The real frame waits for a measured width; this one says what it would draw (no src: the test DOM would load it).
vi.mock('@controller/app/(ecom)/ecom/onboard/_studio/StudioPreview', async () => {
  const { createElement } = await import('react')
  const { previewSrc } = await import('@controller/app/(ecom)/ecom/onboard/_studio/api')
  return {
    default: (p: { sessionId: string; page: string; version: number; query?: Record<string, string>; picked?: { blockId: string } | null; words?: Record<string, string> | null; phoneFrame?: string }) =>
      createElement('iframe', {
        title: 'preview',
        'data-src': previewSrc(p.sessionId, p.page, 'desktop', p.version, p.query),
        'data-picked': p.picked?.blockId ?? '',
        'data-words': p.words ? Object.keys(p.words).join(' ') : '',
        'data-phone-frame': p.phoneFrame ?? '',
      }),
    DeviceToggle: () => null,
    usePreviewDevice: () => ['desktop', () => {}],
  }
})

import DesignStep from '@controller/app/(ecom)/ecom/onboard/showcase/_design/DesignStep'
import { fieldOf } from '@controller/app/(ecom)/ecom/onboard/showcase/_design/WordFields'
import SectionRows from '@controller/app/(ecom)/ecom/onboard/showcase/_design/SectionRows'
import { doneText } from '@controller/app/(ecom)/ecom/onboard/showcase/_design/api'

const page = (over: Partial<ShowcaseDesignState> = {}): ShowcaseDesignState => ({
  design: { id: 'glass-local', colours: 'mint' },
  sections: [
    { kind: 'header', block: 'b-head', version: 'glass/header.bar', label: 'Bar', hidden: false, others: 0, words: [] },
    { kind: 'opening', block: 'b-open', version: 'glass/opening.photo', label: 'Photo', hidden: false, others: 3, words: ['eyebrow', 'headline', 'lead', 'cta', 'cta2'] },
    { kind: 'services', block: 'b-svc', version: 'glass/services.cards', label: 'Cards', hidden: false, others: 2, words: ['services_title', 'services_lead'] },
    { kind: 'reviews', block: 'b-rev', version: 'glass/reviews.single', label: 'One review', hidden: true, others: 1, words: ['reviews_title'] },
    { kind: 'contact', block: 'b-con', version: 'glass/contact.form', label: 'Form', hidden: false, others: 1, words: ['contact_title', 'cta'] },
    { kind: 'footer', block: 'b-foot', version: 'glass/footer.simple', label: 'Simple', hidden: false, others: 0, words: ['footer_line'] },
  ],
  words: { eyebrow: 'Bakery', headline: 'Bread at six', lead: 'Baked each morning.', cta: 'Call us', cta2: 'See the menu', services_title: 'What we bake', services_lead: 'Daily.', reviews_title: 'Neighbours say', contact_title: 'Order a loaf', footer_line: 'See you soon.' } as Record<WordKey, string>,
  written: ['headline'],
  designs: [
    { id: 'glass-local', name: 'Corner', look: 'glass', fits: true },
    { id: 'glass-trusted', name: 'Trusted', look: 'glass', fits: true },
    { id: 'minimalist-folio', name: 'Folio', look: 'minimalist', fits: false },
  ],
  colours: [
    { id: 'mint', name: 'Mint', primary: '#0f766e', accent: '#f59e0b' },
    { id: 'ocean', name: 'Ocean', primary: '#1d4ed8', accent: '#f97316' },
  ],
  preview: { session: 'sess-1', page: 'home' },
  ai: true,
  ...over,
})

let current: ShowcaseDesignState
let posts: ShowcaseDesignAction[]
let refuse: { status: number; code: string } | null
// A site with a page of its own from before (an AI design or a theme): starting keeps that page and wears no design.
let ownPage: boolean
// What "Write it for me" writes, and how many texts it says it wrote (more when it also wrote services or questions).
let writes: { words: Partial<Record<WordKey, string>>; count?: number } | null

function answer(s: ShowcaseDesignState, a: ShowcaseDesignAction): ShowcaseDesignState & { done?: { ok: boolean; noted?: true; said: string } } {
  if (a.action === 'start') return ownPage ? s : { ...s, design: { id: 'glass-local', colours: 'mint' } }
  if (a.action === 'design') return { ...s, design: { id: a.design, colours: a.colours ?? 'mint' } }
  if (a.action === 'hide' || a.action === 'show') return { ...s, sections: s.sections.map(x => (x.kind === a.kind ? { ...x, hidden: a.action === 'hide' } : x)) }
  if (a.action === 'word') return { ...s, words: { ...s.words, [a.key]: a.text }, written: [...s.written, a.key] }
  if (a.action === 'write' && writes) {
    const keys = Object.keys(writes.words) as WordKey[]
    return { ...s, words: { ...s.words, ...writes.words }, written: [...new Set([...s.written, ...keys])], wrote: writes.count ?? keys.length }
  }
  if (a.action === 'change')
    return /custom/.test(a.wish)
      ? { ...s, done: { ok: false, noted: true, said: 'Your wish is noted for a design made just for you.' } }
      : { ...s, done: { ok: true, said: 'The reviews now come first.' } }
  return s
}

const frame = () => document.querySelector('iframe') as HTMLIFrameElement
const drawn = () => frame().getAttribute('data-src') ?? ''

beforeEach(() => {
  window.history.replaceState({}, '', '/onboard/showcase?site=11111111-1111-4111-8111-111111111111')
  current = page()
  posts = []
  refuse = null
  ownPage = false
  writes = null
  phoneWidth = null
  showToast.mockClear()
  confirm.mockReset()
  confirm.mockResolvedValue(true)
  vi.stubGlobal(
    'fetch',
    vi.fn(async (_url: string, init?: RequestInit) => {
      if (init?.method !== 'POST') return new Response(JSON.stringify(current), { status: 200 })
      const body = JSON.parse(String(init.body)) as ShowcaseDesignAction
      posts.push(body)
      if (refuse) return new Response(JSON.stringify({ error: 'No', code: refuse.code }), { status: refuse.status })
      current = answer(current, body)
      return new Response(JSON.stringify(current), { status: 200 })
    })
  )
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

describe('DesignStep', () => {
  it('starts a page that has no design yet, with no AI, and asks this site', async () => {
    current = page({ design: null })
    const onReady = vi.fn()
    render(<DesignStep onReady={onReady} />)
    await waitFor(() => expect(posts).toEqual([{ action: 'start' }]))
    expect(String(vi.mocked(fetch).mock.calls[0][0])).toBe('/api/ecom/onboard/studio/showcase?product=showcase&site=11111111-1111-4111-8111-111111111111')
    await screen.findByText('Design: Corner')
    expect(drawn()).toContain('/onboard/studio/preview/sess-1/home')
    expect(onReady).toHaveBeenLastCalledWith(true)
  })

  it('leaves the publishing to the site while it wears an older page of its own', async () => {
    current = page({ design: null, sections: [] })
    ownPage = true
    const onReady = vi.fn()
    render(<DesignStep onReady={onReady} />)
    await waitFor(() => expect(posts).toEqual([{ action: 'start' }]))
    await waitFor(() => expect(onReady).toHaveBeenCalledTimes(1))
    expect(onReady).toHaveBeenLastCalledWith(null)
  })

  it('reads its page again when it is shown after the details were saved behind another tab', async () => {
    const gets = () => vi.mocked(fetch).mock.calls.filter(([, init]) => (init as RequestInit | undefined)?.method !== 'POST').length
    const { rerender } = render(<DesignStep active saved={0} />)
    await screen.findByText('Design: Corner')
    expect(gets()).toBe(1)
    rerender(<DesignStep active={false} saved={1} />)
    rerender(<DesignStep active={false} saved={2} />)
    expect(gets()).toBe(1)
    rerender(<DesignStep active saved={2} />)
    await waitFor(() => expect(gets()).toBe(2))
    rerender(<DesignStep active saved={2} />)
    expect(gets()).toBe(2)
    expect(posts).toEqual([])
  })

  it('tries a design on the page before using it, keeping the colours within a look', async () => {
    render(<DesignStep />)
    await screen.findByText('Design: Corner')
    expect(frame().getAttribute('data-words')).toContain('headline')
    fireEvent.click(screen.getByRole('radio', { name: 'Trusted' }))
    expect(drawn()).toContain('design=glass-trusted')
    expect(drawn()).toContain('colours=mint')
    // A design being tried is only looked at: its texts are not clicked to change them.
    expect(frame().getAttribute('data-words')).toBe('')
    expect(posts).toEqual([])
    fireEvent.click(screen.getByRole('radio', { name: /Folio/ }))
    expect(screen.getByText('Best with more details')).toBeTruthy()
    expect(drawn()).toContain('design=minimalist-folio')
    expect(drawn()).not.toContain('colours=')
    fireEvent.click(screen.getByRole('button', { name: 'Keep mine' }))
    expect(drawn()).not.toContain('design=')
    fireEvent.click(screen.getByRole('radio', { name: 'Trusted' }))
    // On a computer the choice stands under the page it is about.
    expect(frame().parentElement?.contains(screen.getByRole('button', { name: 'Use this design' }))).toBe(true)
    fireEvent.click(screen.getByRole('button', { name: 'Use this design' }))
    await waitFor(() => expect(posts).toEqual([{ action: 'design', design: 'glass-trusted', colours: 'mint' }]))
    await screen.findByText('Design: Trusted')
  })

  it('names the site\'s own paid design as such, with its day when there are several', async () => {
    const own: DesignChoice = { id: 'custom:rev-1', name: 'Own', look: 'glass', fits: true, own: { at: null } }
    current = page({ design: { id: 'custom:rev-1', colours: '' }, designs: [own, ...page().designs] })
    const { unmount } = render(<DesignStep />)
    await screen.findByText('Design: Your own design')
    expect(screen.getByRole('radio', { name: /^Your own design/ })).toBeTruthy()
    unmount()
    const at = (id: string, day: string): DesignChoice => ({ ...own, id, own: { at: day } })
    current = page({ designs: [at('custom:rev-1', '2026-12-20T10:00:00.000Z'), at('custom:rev-0', '2026-12-10T10:00:00.000Z'), ...page().designs] })
    render(<DesignStep />)
    await screen.findByText('Design: Corner')
    expect(screen.getByRole('radio', { name: /Your own design · .*20.*2026/ })).toBeTruthy()
    expect(screen.getByRole('radio', { name: /Your own design · .*10.*2026/ })).toBeTruthy()
  })

  it('on a phone keeps the page in sight above the choices and "Use this design" at the bottom', async () => {
    phoneWidth = 360
    render(<DesignStep />)
    await screen.findByText('Design: Corner')
    expect(frame().getAttribute('data-phone-frame')).toMatch(/svh/)
    const pinned = () => frame().closest('[data-pinned]')
    expect(pinned()).toBeTruthy()
    fireEvent.click(screen.getByRole('radio', { name: 'Trusted' }))
    const bar = screen.getByRole('button', { name: 'Use this design' }).parentElement as HTMLElement
    expect(pinned()?.contains(bar)).toBe(false)
    expect(bar.parentElement?.lastElementChild).toBe(bar)
    expect(bar.contains(screen.getByRole('button', { name: 'Keep mine' }))).toBe(true)
    fireEvent.click(screen.getByRole('button', { name: 'Keep mine' }))
    // While a field is typed in, the page lets go so the keyboard leaves room for it.
    const wish = screen.getByLabelText('Say what to change')
    fireEvent.focus(wish)
    expect(pinned()).toBeNull()
    fireEvent.blur(wish)
    expect(pinned()).toBeTruthy()
  })

  it('takes a colour set at once', async () => {
    render(<DesignStep />)
    fireEvent.click(await screen.findByRole('radio', { name: 'Colour set Ocean' }))
    await waitFor(() => expect(posts).toEqual([{ action: 'design', design: 'glass-local', colours: 'ocean' }]))
  })

  it('changes one section at a time and keeps the header first and the footer last', async () => {
    render(<DesignStep />)
    fireEvent.click(await screen.findByRole('tab', { name: 'Sections' }))
    for (const kept of ['Header', 'Opening', 'Contact']) expect(screen.queryByRole('button', { name: `Hide ${kept}` })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Move Header up' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Move Footer down' })).toBeNull()
    expect((screen.getByRole('button', { name: 'Move Opening up' }) as HTMLButtonElement).disabled).toBe(true)
    expect((screen.getByRole('button', { name: 'Move Contact down' }) as HTMLButtonElement).disabled).toBe(true)
    expect(screen.queryByRole('button', { name: 'Another version of Footer' })).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Another version of Services' }))
    await waitFor(() => expect(posts).toEqual([{ action: 'section', kind: 'services', version: 'next' }]))
    fireEvent.click(screen.getByRole('button', { name: 'Show Reviews' }))
    await waitFor(() => expect(posts.at(-1)).toEqual({ action: 'show', kind: 'reviews' }))
    await screen.findByRole('button', { name: 'Hide Reviews' })
    fireEvent.click(screen.getByRole('button', { name: 'Move Services down' }))
    await waitFor(() => expect(posts.at(-1)).toEqual({ action: 'move', kind: 'services', by: 1 }))
    fireEvent.click(screen.getByRole('button', { name: /^Services/ }))
    expect(frame().getAttribute('data-picked')).toBe('b-svc')
  })

  it('saves a word when its field is left, shows each word once, and none of a hidden section', async () => {
    render(<DesignStep />)
    fireEvent.click(await screen.findByRole('tab', { name: 'Texts' }))
    expect(screen.getAllByLabelText('Main button')).toHaveLength(1)
    expect(screen.queryByRole('group', { name: 'Reviews' })).toBeNull()
    // Every word but the one written for this business is still its starting text.
    expect(screen.getAllByText('Starting text')).toHaveLength(8)
    const headline = screen.getByLabelText('Headline')
    fireEvent.change(headline, { target: { value: 'Warm bread at six' } })
    fireEvent.blur(headline)
    await waitFor(() => expect(posts).toEqual([{ action: 'word', key: 'headline', text: 'Warm bread at six' }]))
    // Left as it was: nothing to save.
    fireEvent.blur(screen.getByLabelText('Short line'))
    expect(posts).toHaveLength(1)
  })

  // The texts tab is free again: the last request has come back.
  const idle = () => waitFor(() => expect((screen.getByRole('button', { name: 'Write it for me' }) as HTMLButtonElement).disabled).toBe(false))

  it('asks before writing every text again, and says how many it wrote', async () => {
    render(<DesignStep />)
    fireEvent.click(await screen.findByRole('tab', { name: 'Texts' }))
    refuse = { status: 409, code: 'all_written' }
    confirm.mockImplementationOnce(async () => ((refuse = null), true))
    writes = { words: { lead: 'Fresh from our oven.', cta: 'Order today' } }
    fireEvent.click(screen.getByRole('button', { name: 'Write it for me' }))
    await waitFor(() => expect(posts).toEqual([{ action: 'write' }, { action: 'write', fresh: true }]))
    expect(confirm.mock.calls[0][0]).toMatchObject({ message: expect.stringContaining('The texts you typed yourself stay'), confirmLabel: 'Write again' })
    await waitFor(() => expect(showToast).toHaveBeenCalledWith('2 texts written.', 'success'))
    // Said no: nothing is written.
    await idle()
    refuse = { status: 409, code: 'all_written' }
    confirm.mockResolvedValueOnce(false)
    fireEvent.click(screen.getByRole('button', { name: 'Write it for me' }))
    await waitFor(() => expect(confirm).toHaveBeenCalledTimes(2))
    expect(posts).toHaveLength(3)
  })

  it('takes the last text change back: one word, or all that "Write it for me" wrote and nothing else', async () => {
    render(<DesignStep />)
    fireEvent.click(await screen.findByRole('tab', { name: 'Texts' }))
    expect(screen.queryByRole('button', { name: 'Undo' })).toBeNull()
    const headline = screen.getByLabelText('Headline')
    fireEvent.change(headline, { target: { value: 'Warm bread at six' } })
    fireEvent.blur(headline)
    fireEvent.click(await screen.findByRole('button', { name: 'Undo' }))
    await waitFor(() => expect(posts.at(-1)).toEqual({ action: 'word', key: 'headline', text: 'Bread at six' }))
    await idle()
    expect(screen.queryByRole('button', { name: 'Undo' })).toBeNull()
    // Words written over their starting texts go back to them.
    writes = { words: { lead: 'Fresh from our oven.', cta: 'Order today' } }
    fireEvent.click(screen.getByRole('button', { name: 'Write it for me' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Undo' }))
    await waitFor(() => expect(posts.slice(-2)).toEqual([{ action: 'word', key: 'lead', text: '' }, { action: 'word', key: 'cta', text: '' }]))
    await idle()
    // Service texts or questions written too cannot go back through the words: no Undo then.
    writes = { words: { eyebrow: 'Since 1990' }, count: 3 }
    fireEvent.click(screen.getByRole('button', { name: 'Write it for me' }))
    await waitFor(() => expect(showToast).toHaveBeenCalledWith('3 texts written.', 'success'))
    expect(screen.queryByRole('button', { name: 'Undo' })).toBeNull()
  })

  it('says on a live site that texts show to visitors soon and the rest waits for Publish', async () => {
    const { unmount } = render(<DesignStep />)
    fireEvent.click(await screen.findByRole('tab', { name: 'Texts' }))
    expect(screen.queryByText(/show to visitors/)).toBeNull()
    unmount()
    current = page({ live: true })
    render(<DesignStep />)
    fireEvent.click(await screen.findByRole('tab', { name: 'Texts' }))
    expect(screen.getByText(/texts you change here show to visitors within a minute/)).toBeTruthy()
  })

  it('opens the field of a word clicked in the preview, and only for the preview', async () => {
    render(<DesignStep />)
    await screen.findByText('Design: Corner')
    // The frame's own window, which the test DOM does not load.
    const peer = {} as Window
    Object.defineProperty(frame(), 'contentWindow', { configurable: true, get: () => peer })
    const say = (source: MessageEventSource | null) =>
      act(() => window.dispatchEvent(new MessageEvent('message', { data: { type: 'studio-preview', event: 'word', key: 'lead' }, origin: window.location.origin, source })))
    say(null)
    expect(screen.queryByLabelText('Opening text')).toBeNull()
    say(peer)
    await waitFor(() => expect(document.activeElement).toBe(screen.getByLabelText('Opening text')))
  })

  it('writes the words or makes a change only with AI left, and says when it is spent', async () => {
    current = page({ ai: false })
    const { unmount } = render(<DesignStep />)
    fireEvent.click(await screen.findByRole('tab', { name: 'Texts' }))
    expect(screen.queryByRole('button', { name: 'Write it for me' })).toBeNull()
    expect(screen.queryByLabelText('Say what to change')).toBeNull()
    unmount()

    current = page()
    const onSiteChanged = vi.fn()
    render(<DesignStep onSiteChanged={onSiteChanged} />)
    fireEvent.change(await screen.findByLabelText('Say what to change'), { target: { value: 'Reviews first' } })
    fireEvent.click(screen.getByRole('button', { name: 'Send' }))
    await waitFor(() => expect(showToast).toHaveBeenCalledWith('The reviews now come first.', 'success'))
    expect(posts).toEqual([{ action: 'change', wish: 'Reviews first' }])
    expect(onSiteChanged).toHaveBeenCalledTimes(1)
    // A wish no ready-made design can meet is kept for a custom one: said as it is, nothing on the site changed.
    fireEvent.change(screen.getByLabelText('Say what to change'), { target: { value: 'A custom animated header' } })
    fireEvent.click(screen.getByRole('button', { name: 'Send' }))
    await waitFor(() => expect(showToast).toHaveBeenLastCalledWith('Your wish is noted for a design made just for you.', 'info'))
    expect(onSiteChanged).toHaveBeenCalledTimes(1)

    // What "Write it for me" wrote comes into the forms at once, so their next save does not erase it.
    fireEvent.click(screen.getByRole('tab', { name: 'Texts' }))
    fireEvent.click(screen.getByRole('button', { name: 'Write it for me' }))
    await waitFor(() => expect(onSiteChanged).toHaveBeenCalledTimes(2))

    refuse = { status: 402, code: 'budget' }
    fireEvent.click(screen.getByRole('button', { name: 'Write it for me' }))
    await waitFor(() => expect(showToast).toHaveBeenLastCalledWith('The AI allowance for this site is used up. You can still change every text yourself.', 'error'))
    expect(posts.at(-1)).toEqual({ action: 'write' })
    expect(onSiteChanged).toHaveBeenCalledTimes(2)
  })

  it('says when the page cannot be loaded, and tries again', async () => {
    vi.mocked(fetch).mockImplementationOnce(async () => new Response('{}', { status: 500 }))
    render(<DesignStep />)
    fireEvent.click(await screen.findByRole('button', { name: /Try again/ }))
    await screen.findByText('Design: Corner')
  })
})

describe('fieldOf', () => {
  it('names a word by what it is', () => {
    expect(fieldOf('why2_title')).toEqual({ id: 'pointTitle', n: 2 })
    expect(fieldOf('step3_text')).toEqual({ id: 'stepText', n: 3 })
    expect(fieldOf('footer_line')).toEqual({ id: 'footer' })
    expect(fieldOf('story_text')).toEqual({ id: 'text' })
    expect(fieldOf('services_lead')).toEqual({ id: 'intro' })
    expect(fieldOf('steps_title')).toEqual({ id: 'title' })
    expect(fieldOf('cta2')).toEqual({ id: 'cta2' })
  })
})

describe('SectionRows', () => {
  const row = (kind: DesignSectionState['kind'], block: string, hidden = false): DesignSectionState => ({ kind, block, version: `glass/${kind}.one`, label: `The ${kind} as cards`, hidden, others: 0, words: [] })
  const rows = (sections: DesignSectionState[]) => <SectionRows sections={sections} busy={false} picked={null} onPick={() => {}} onAct={() => {}} />
  const names = () => screen.getAllByRole('listitem').map(li => li.querySelector('span')?.textContent)
  afterEach(() => readerLocale())

  it('keeps one row per section while hidden ones are moved and shown again', () => {
    const { rerender } = render(rows([row('header', 'h'), row('services', 's'), row('reviews', '', true), row('questions', '', true), row('footer', 'f')]))
    rerender(rows([row('reviews', '', true), row('header', 'h'), row('services', 's'), row('questions', '', true), row('footer', 'f')]))
    rerender(rows([row('header', 'h'), row('services', 's'), row('questions', 'q'), row('reviews', 'r'), row('footer', 'f')]))
    expect(names()).toEqual(['Header', 'Services', 'Questions', 'Reviews', 'Footer'])
  })

  it('shows a version\'s English label only in an English portal', () => {
    const { unmount } = render(rows([row('header', 'h'), row('services', 's')]))
    expect(screen.getByText('The services as cards')).toBeTruthy()
    unmount()
    readerLocale('ta')
    render(rows([row('header', 'h'), row('services', 's'), row('reviews', '', true)]))
    expect(screen.queryByText('The services as cards')).toBeNull()
    expect(screen.getByText('Hidden')).toBeTruthy()
  })
})

describe('doneText', () => {
  const known = new Set(['showcase.design.done.needs', 'showcase.design.done.sectionMoved', 'showcase.design.kinds.services'])
  const KINDS: Record<string, string> = { 'showcase.design.kinds.services': 'Leistungen', 'showcase.design.kinds.reviews': 'Bewertungen' }
  const t = Object.assign((key: string, v?: Record<string, string | number>) => KINDS[key] ?? `${key}:${JSON.stringify(v ?? {})}`, { has: (key: string) => known.has(key) })

  it('says the sentence in the portal\'s language, the section in it too, and the English one when it has none', () => {
    expect(doneText(t, { ok: false, said: 'The services can show once the site has three services.', message: { key: 'needs', values: { section: 'services', count: 3 } } })).toBe('showcase.design.done.needs:{"section":"Leistungen","count":3}')
    expect(doneText(t, { ok: true, said: 'The services are before the reviews now.', message: { key: 'sectionMoved', values: { section: 'services', place: 'before', other: 'reviews' } } })).toBe('showcase.design.done.sectionMoved:{"section":"Leistungen","place":"before","other":"Bewertungen"}')
    expect(doneText(t, { ok: true, said: 'The reviews now come first.', message: { key: 'unknown' } })).toBe('The reviews now come first.')
    expect(doneText(t, { ok: true, said: 'The reviews now come first.' })).toBe('The reviews now come first.')
  })
})
