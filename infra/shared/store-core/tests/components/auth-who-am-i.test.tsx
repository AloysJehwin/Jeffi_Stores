import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, cleanup, act } from '@testing-library/react'

vi.mock('@/lib/client/fp-beacon', () => ({ ensureFingerprintCookie: async () => {} }))

import { AuthProvider, useAuth } from '@/contexts/AuthContext'

const ASHA = { id: 'u1', email: 'asha@example.test', firstName: 'Asha' }
const RAVI = { id: 'u2', email: 'ravi@example.test', firstName: 'Ravi' }

type Answer = { status: number; user?: unknown; retryAfter?: string; garbled?: boolean } | 'offline'

/** What /api/auth/me does, question by question; the last answer repeats. */
let answers: Answer[]
let auth: ReturnType<typeof useAuth>

const respond = async (a: Answer): Promise<any> => {
  if (a === 'offline') throw new TypeError('Failed to fetch')
  return {
    ok: a.status < 300,
    status: a.status,
    headers: new Headers(a.retryAfter ? { 'Retry-After': a.retryAfter } : {}),
    json: async () => {
      if (a.garbled) throw new SyntaxError('Unexpected token <')
      return { user: a.user ?? null }
    },
  }
}

const asked = () => vi.mocked(fetch).mock.calls.filter(([url]) => url === '/api/auth/me').length
const pass = (seconds: number) => act(async () => void (await vi.advanceTimersByTimeAsync(seconds * 1000)))

function Probe() {
  auth = useAuth()
  return null
}

async function openPage(...given: Answer[]) {
  answers = given
  const page = render(
    <AuthProvider>
      <Probe />
    </AuthProvider>
  )
  await pass(0)
  return page
}

beforeEach(() => {
  vi.useFakeTimers()
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) =>
      url === '/api/auth/me' ? respond(answers.length > 1 ? answers.shift()! : answers[0]) : respond({ status: 200, user: RAVI })
    )
  )
})
afterEach(() => {
  cleanup()
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

describe('a signed-in shopper stays signed in', () => {
  it('keeps the user when the server refuses, and asks again when it said', async () => {
    await openPage({ status: 200, user: ASHA }, { status: 429, retryAfter: '7' }, { status: 200, user: { ...ASHA, firstName: 'Asha Rao' } })
    expect(auth).toMatchObject({ user: ASHA, isLoading: false, unsure: false })

    await act(() => auth.refreshUser())
    expect(auth).toMatchObject({ user: ASHA, isLoading: false, unsure: false })
    await pass(6.9)
    expect(asked()).toBe(2)
    await pass(0.1)
    expect(asked()).toBe(3)
    expect(auth.user?.firstName).toBe('Asha Rao')
    await pass(600)
    expect(asked()).toBe(3)
  })

  it.each<[string, Answer]>([
    ['an error of the server', { status: 500 }],
    ['a server that is restarting', { status: 503 }],
    ['no network', 'offline'],
    ['a page instead of an answer', { status: 200, garbled: true }],
  ])('keeps the user through %s', async (_what, failure) => {
    await openPage({ status: 200, user: ASHA }, failure, { status: 200, user: ASHA })
    await act(() => auth.refreshUser())
    expect(auth).toMatchObject({ user: ASHA, isLoading: false })
    await pass(2)
    expect(asked()).toBe(3)
    expect(auth.user).toEqual(ASHA)
  })

  it('still keeps the user after five repeats, and then stops', async () => {
    await openPage({ status: 200, user: ASHA }, { status: 429, retryAfter: '10' })
    await act(() => auth.refreshUser())
    await pass(600)
    expect(asked()).toBe(1 + 1 + 5)
    expect(auth).toMatchObject({ user: ASHA, isLoading: false, unsure: false })
  })

  it.each<[string, Answer]>([
    ['a 401', { status: 401 }],
    ['an answer that names nobody', { status: 200, user: null }],
  ])('is signed out by %s, at once', async (_what, answer) => {
    await openPage({ status: 200, user: ASHA }, answer)
    await act(() => auth.refreshUser())
    expect(auth).toMatchObject({ user: null, isLoading: false, unsure: false })
    await pass(600)
    expect(asked()).toBe(2)
  })
})

describe('the first question of a page', () => {
  it('is loading, and not yet unsure, until the answer is there', async () => {
    let arrive!: (r: unknown) => void
    vi.mocked(fetch).mockImplementationOnce(() => new Promise<any>(r => (arrive = r)))
    await openPage({ status: 200, user: null })
    expect(auth).toMatchObject({ user: null, isLoading: true, unsure: false })
    await act(async () => arrive(await respond({ status: 200, user: ASHA })))
    expect(auth).toMatchObject({ user: ASHA, isLoading: false, unsure: false })
  })

  it('stays loading while it is refused, and says that it is unsure', async () => {
    await openPage({ status: 429, retryAfter: '10' }, { status: 200, user: ASHA })
    expect(auth).toMatchObject({ user: null, isLoading: true, unsure: true })
    await pass(10)
    expect(auth).toMatchObject({ user: ASHA, isLoading: false, unsure: false })
  })

  it('ends the loading after five repeats: the page then counts as signed out', async () => {
    await openPage({ status: 503 })
    // 2, 4, 8, 16 and 32 s when the server names no time.
    for (const [seconds, questions] of [[2, 2], [4, 3], [8, 4], [16, 5]]) {
      await pass(seconds - 0.1)
      expect(asked()).toBe(questions - 1)
      await pass(0.1)
      expect(asked()).toBe(questions)
      expect(auth).toMatchObject({ isLoading: true, unsure: true })
    }
    await pass(32)
    expect(asked()).toBe(6)
    expect(auth).toMatchObject({ user: null, isLoading: false, unsure: false })
    await pass(600)
    expect(asked()).toBe(6)
  })

  it.each([
    ['0', 2],
    ['1', 2],
    ['3600', 60],
    ['Fri, 25 Dec 2026 07:28:00 GMT', 2],
  ])('with Retry-After "%s" waits %i s: never under 2 s or over a minute', async (retryAfter, seconds) => {
    await openPage({ status: 429, retryAfter })
    await pass(seconds - 0.1)
    expect(asked()).toBe(1)
    await pass(0.1)
    expect(asked()).toBe(2)
  })

  it('is not repeated on a host that has no such answer', async () => {
    await openPage({ status: 404 })
    expect(auth).toMatchObject({ user: null, isLoading: false, unsure: false })
    await pass(600)
    expect(asked()).toBe(1)
  })
})

describe('what ends the asking', () => {
  it('the page goes away', async () => {
    const page = await openPage({ status: 429, retryAfter: '10' })
    page.unmount()
    await pass(600)
    expect(asked()).toBe(1)
  })

  it('someone signs in meanwhile', async () => {
    await openPage({ status: 429, retryAfter: '10' })
    await act(() => auth.login('ravi@example.test', '123456'))
    expect(auth).toMatchObject({ user: RAVI, isLoading: false, unsure: false })
    await pass(600)
    expect(asked()).toBe(1)
  })

  it('a sign-in also wins over an older answer that arrives after it', async () => {
    let arrive!: (r: unknown) => void
    vi.mocked(fetch).mockImplementationOnce(() => new Promise<any>(r => (arrive = r)))
    await openPage({ status: 200, user: null })
    await act(() => auth.login('ravi@example.test', '123456'))
    await act(async () => arrive(await respond({ status: 200, user: null })))
    expect(auth.user).toEqual(RAVI)
  })
})
