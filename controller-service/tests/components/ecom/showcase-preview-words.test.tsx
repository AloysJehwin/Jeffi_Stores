import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render } from '@testing-library/react'
import PreviewBridge from '@controller/app/(studio)/_preview/PreviewBridge'

// Inside the design step's preview: a text that shows one of the page's words is marked with its key, once and only in
// the page itself, and a click on it names the key instead of following the link it sits in. A design being tried
// sends no words, so nothing is marked.

const parent = () => window.parent ?? window
const tell = (data: object) =>
  window.dispatchEvent(new MessageEvent('message', { data: { type: 'studio-preview', ...data }, origin: window.location.origin, source: parent() }))
const said = () => vi.mocked(parent().postMessage).mock.calls.map(([m]) => m as Record<string, unknown>)
const marked = () => [...document.querySelectorAll<HTMLElement>('[data-studio-word]')].map(el => `${el.tagName.toLowerCase()}:${el.dataset.studioWord}`)

beforeEach(() => {
  vi.spyOn(parent(), 'postMessage').mockImplementation(() => {})
  document.body.innerHTML = `
    <main>
      <section><h1>Fresh bread, every morning</h1><a href="#contact"><span>Book a table</span></a></section>
      <section><p>Fresh   bread, every
        morning</p><p>Open daily</p></section>
    </main>
    <footer><p>Book a table</p></footer>`
})

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  document.body.innerHTML = ''
})

describe('PreviewBridge words', () => {
  it('marks the texts that show a word, the outermost element and only inside the page', () => {
    render(<PreviewBridge audience="store" pages={['store:showcase']} />)
    expect(said()).toContainEqual({ type: 'studio-preview', event: 'ready' })
    tell({ words: { headline: 'Fresh bread, every morning', cta: 'Book a table', eyebrow: ' ', copy: 'Fresh bread, every morning' } })
    expect(marked()).toEqual(['h1:headline', 'a:cta', 'p:headline'])
  })

  it('names the key of a clicked text and does not follow its link', () => {
    render(<PreviewBridge audience="store" pages={['store:showcase']} />)
    tell({ words: { cta: 'Book a table' } })
    const followed = fireEvent.click(document.querySelector('main span')!)
    expect(followed).toBe(false)
    expect(said()).toContainEqual({ type: 'studio-preview', event: 'word', key: 'cta' })
    fireEvent.click(document.querySelector('main section:nth-of-type(2) p:last-child')!)
    expect(said().filter(m => m.event === 'word')).toHaveLength(1)
  })

  it('unmarks every text when the step sends none, and when it closes', () => {
    const { unmount } = render(<PreviewBridge audience="store" pages={['store:showcase']} />)
    tell({ words: { cta: 'Book a table' } })
    expect(marked()).toEqual(['a:cta'])
    tell({ words: null })
    expect(marked()).toEqual([])
    tell({ words: { cta: 'Book a table' } })
    unmount()
    expect(marked()).toEqual([])
    expect([...document.head.querySelectorAll('style')].some(s => s.textContent?.includes('data-studio-word'))).toBe(false)
  })

  it('takes words only from its own page on the same origin', () => {
    render(<PreviewBridge audience="store" pages={['store:showcase']} />)
    window.dispatchEvent(new MessageEvent('message', { data: { type: 'studio-preview', words: { cta: 'Book a table' } }, origin: 'https://elsewhere.example', source: parent() }))
    expect(marked()).toEqual([])
  })
})
