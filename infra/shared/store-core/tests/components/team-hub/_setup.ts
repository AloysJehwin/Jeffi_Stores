import { vi } from 'vitest'
import type { TeamFrame } from '@/components/team-hub/shared'

// Same toast stub for every Team hub component test (the real hook needs next-intl).
export const toastStub = { success: vi.fn(), error: vi.fn(), info: vi.fn(), warning: vi.fn(), result: vi.fn() }

/** An events hook the test can fire frames and status changes through. */
export function fakeEvents() {
  const frames = new Set<(f: TeamFrame) => void>()
  const statuses = new Set<(s: any) => void>()
  const events = (fn: (f: TeamFrame) => void, st?: (s: any) => void) => {
    frames.add(fn)
    if (st) statuses.add(st)
    return () => {
      frames.delete(fn)
      if (st) statuses.delete(st)
    }
  }
  return { events, emit: (f: Omit<TeamFrame, 'kind'>) => frames.forEach(fn => fn({ kind: 'team', ...f } as TeamFrame)), status: (s: string) => statuses.forEach(fn => fn(s)) }
}

/** fetch stub: routes by "METHOD path-suffix" substring, in order. */
export function stubFetch(routes: [string, unknown, number?][]) {
  const calls: { url: string; method: string; body: any }[] = []
  vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
    const method = init?.method ?? 'GET'
    calls.push({ url, method, body: init?.body && typeof init.body === 'string' ? JSON.parse(init.body) : init?.body })
    const hit = routes.find(([k]) => `${method} ${url}`.includes(k))
    return new Response(JSON.stringify(hit ? hit[1] : {}), { status: hit?.[2] ?? 200 })
  }))
  return calls
}
