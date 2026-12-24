import { describe, it, expect, vi } from 'vitest'
import { runInNewContext } from 'node:vm'
import { CALLBACK_HTML, CALLBACK_SCRIPT } from '@/lib/auth/google-callback-html'

function run(hash: string, opener: any = null, origin = 'https://jeffistores.in') {
  const replace = vi.fn(), close = vi.fn(), el = { textContent: '' }, timers: (() => void)[] = []
  const window: any = { opener, close }
  runInNewContext(CALLBACK_SCRIPT, {
    window, location: { origin, hash: `#${hash}`, replace }, document: { getElementById: () => el },
    setTimeout: (f: () => void) => timers.push(f), URL, URLSearchParams, decodeURIComponent,
  })
  return { replace, close, el, flush: () => timers.forEach(f => f()) }
}
const st = (s: string) => `state=${encodeURIComponent(s)}&access_token=tok`

describe('Google callback page', () => {
  it('sends a same-tab sign-in straight back, even when the tab has an opener', () => {
    const opener = { closed: false, postMessage: vi.fn() }
    const r = run(st(`n1|${encodeURIComponent('https://admin.jeffistores.in/admin/login?redirect=/admin')}`), opener)
    expect(opener.postMessage).not.toHaveBeenCalled()
    expect(r.replace).toHaveBeenCalledWith(expect.stringMatching(/^https:\/\/admin\.jeffistores\.in\/admin\/login\?redirect=\/admin#state=.*access_token=tok/))
  })
  it.each([
    ['the root domain', 'https://jeffistores.in', 'https://jeffistores.in/login'],
    ['one of our subdomains', 'https://jeffistores.in', 'https://acme.jeffistores.in/login'],
    ['localhost', 'http://localhost:3000', 'http://acme.localhost:3000/login'],
    ['a store on its own domain', 'https://shop.example.com', 'https://shop.example.com/login?redirect=/cart'],
  ])('posts a popup sign-in to the exact origin of its page and falls back if the window stays open: %s', (_, origin, page) => {
    const opener = { closed: false, postMessage: vi.fn() }
    const r = run(st(`p.n2|${encodeURIComponent(page)}`), opener, origin)
    expect(opener.postMessage).toHaveBeenCalledTimes(1)
    expect(opener.postMessage).toHaveBeenCalledWith({ source: 'jeffi-google-oauth', accessToken: 'tok', error: null }, new URL(page).origin)
    expect(r.close).toHaveBeenCalled(); expect(r.replace).not.toHaveBeenCalled()
    r.flush(); expect(r.replace).toHaveBeenCalledWith(`${page}#${st(`p.n2|${encodeURIComponent(page)}`)}`)
  })
  it.each([
    ['is on another site', 'https://jeffistores.in', '|https://other.example/login'],
    ['is a store domain, on the root page', 'https://jeffistores.in', '|https://shop.example.com/login'],
    ['is on another site, on a store domain', 'https://shop.example.com', '|https://other.example/login'],
    ['has another scheme', 'https://shop.example.com', '|http://shop.example.com/login'],
    ['has another port', 'https://shop.example.com', '|https://shop.example.com:8443/login'],
    ['only starts like ours', 'https://jeffistores.in', '|https://jeffistores.in.example/login'],
    ['only ends like ours', 'https://jeffistores.in', '|https://myjeffistores.in/login'],
    ['has our name before the host', 'https://jeffistores.in', '|https://jeffistores.in@other.example/login'],
    ['is not a web address', 'https://jeffistores.in', '|mailto:owner@jeffistores.in'],
    ['has no host', 'https://jeffistores.in', '|https://'],
    ['cannot be decoded', 'https://jeffistores.in', '|%E0%A4%A'],
    ['is missing', 'https://jeffistores.in', ''],
  ])('shows only the text when the address of a popup sign-in %s', (_, origin, rest) => {
    const opener = { closed: false, postMessage: vi.fn() }
    const r = run(st(`p.n6${rest}`), opener, origin)
    r.flush()
    expect(opener.postMessage).not.toHaveBeenCalled(); expect(r.close).not.toHaveBeenCalled()
    expect(r.replace).not.toHaveBeenCalled(); expect(r.el.textContent).toMatch(/incomplete/)
  })
  it('has the text in place before the script runs', () => {
    const text = CALLBACK_HTML.indexOf('<p id="m">')
    expect(text).toBeGreaterThan(0); expect(CALLBACK_HTML.indexOf('<script>')).toBeGreaterThan(text)
  })
  it('never redirects to a foreign host', () => {
    const r = run(st(`n3|${encodeURIComponent('https://evil.example/login')}`))
    expect(r.replace).not.toHaveBeenCalled(); expect(r.el.textContent).toMatch(/incomplete/)
    expect(run(st('n4|//evil.example')).replace).not.toHaveBeenCalled()
  })
  it.each(['/\t/evil.example', '/\n/evil.example', '/\\evil.example'])('nor to a path a browser reads as one: %j', to => {
    expect(run(st(`n4|${encodeURIComponent(to)}`)).replace).not.toHaveBeenCalled()
  })
  it('keeps a same-site path', () => {
    expect(run(st('n5|/login')).replace).toHaveBeenCalledWith(expect.stringMatching(/^https:\/\/jeffistores\.in\/login#/))
  })
})

describe('Google callback safety net', () => {
  it('retries and offers a Continue link if the tab is still on the page', () => {
    const replace = vi.fn(), assign = vi.fn(), timers: (() => void)[] = []
    const link: any = { setAttribute: vi.fn() }, msg: any = { innerHTML: '', textContent: '' }
    runInNewContext(CALLBACK_SCRIPT, {
      window: { opener: null }, location: { hash: '#state=' + encodeURIComponent('n|' + encodeURIComponent('http://admin-acme.localhost:3000/login')) + '&access_token=t', replace, assign },
      document: { getElementById: (id: string) => (id === 'c' ? link : msg) },
      setTimeout: (f: () => void) => timers.push(f), URL, URLSearchParams, decodeURIComponent,
    })
    expect(replace).toHaveBeenCalledTimes(1)
    timers.forEach(f => f())
    expect(assign).toHaveBeenCalledWith(replace.mock.calls[0][0])
    expect(msg.innerHTML).toMatch(/Continue signing in/)
    expect(link.setAttribute).toHaveBeenCalledWith('href', replace.mock.calls[0][0])
  })
})
