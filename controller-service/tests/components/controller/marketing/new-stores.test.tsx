import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'

const nav = vi.hoisted(() => ({ query: '', write: true, push: vi.fn(), gate: vi.fn(), settings: vi.fn() }))
vi.mock('next/navigation', () => ({
  useSearchParams: () => new URLSearchParams(nav.query),
  usePathname: () => '/marketing/new-stores',
  useRouter: () => ({ push: nav.push, replace: vi.fn(), refresh: vi.fn() }),
}))
vi.mock('@/contexts/AdminScopesContext', () => ({ useCanWrite: () => nav.write }))
vi.mock('@/lib/controller-auth/page', () => ({ controllerPageArea: nav.gate }))
vi.mock('@controller/lib/marketing/new-stores/settings', () => ({ readSettings: nav.settings }))
vi.mock('@/components/ui/DatePicker', () => ({
  default: ({ value, onChange, 'aria-label': label }: { value: string; onChange: (v: string) => void; 'aria-label'?: string }) => (
    <input aria-label={label} value={value} onChange={e => onChange(e.target.value)} />
  ),
}))

import { ConfirmProvider } from '@/contexts/ConfirmContext'
import { ToastProvider } from '@/contexts/ToastContext'
import Loading from '@controller/app/(controller)/controller/marketing/new-stores/loading'
import NewStoresClient from '@controller/app/(controller)/controller/marketing/new-stores/NewStoresClient'
import Page from '@controller/app/(controller)/controller/marketing/new-stores/page'
import { emptyNumbers, goalState, NEW_STORES_API, type Goal, type KeptDay, type NewStoresView } from '@controller/lib/marketing/new-stores/model'

const TODAY = '2033-03-10'
const goal: Goal = { from: '2033-03-01', until: '2033-03-31', least: 5, planned: 20, best: 40, marks: [{ day: '2033-03-08', stores: 3 }, { day: '2033-03-20', stores: 12 }] }
const numbers = () => {
  const n = emptyNumbers()
  Object.assign(n.calls, { contacts: 12, answers: 3, previews: 2, opened: 1, signups: 1, live: 1, paid: 1, cost: { paise: 8500, gaps: ['call_price'] } })
  Object.assign(n.own, { signups: 2 })
  return n
}
const view = (o: Partial<NewStoresView> = {}): NewStoresView => ({
  span: 'today', range: { from: TODAY, to: TODAY }, numbers: numbers(), goal, state: goalState(goal, 2, 0, TODAY), unseen: 0,
  mail: { on: false, to: [] }, team: [{ id: 'a1', name: 'Asha' }, { id: 'b2', name: 'Ravi' }], ...o,
})
const NO_GOAL = { goal: null, state: null }
const days: KeptDay[] = [
  { day: '2033-03-09', closed: false, numbers: numbers() },
  { day: '2033-03-08', closed: true, numbers: emptyNumbers() },
]

const calls: { method: string; url: string; body: any }[] = []
let shown: NewStoresView
let failed: string | null
let kept: { status: number; body: unknown }
let answer: { status: number; body: unknown }

beforeEach(() => {
  calls.length = 0
  nav.query = ''
  nav.write = true
  nav.push.mockReset()
  nav.gate.mockReset()
  nav.settings.mockReset()
  shown = view()
  failed = null
  kept = { status: 200, body: { rows: days, total: 2 } }
  answer = { status: 200, body: { ok: true } }
  Element.prototype.scrollIntoView = vi.fn()
  vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
    const method = init?.method ?? 'GET'
    calls.push({ method, url: String(url), body: init?.body ? JSON.parse(String(init.body)) : null })
    const res = method !== 'GET' ? answer : String(url).includes('?days=') ? kept : failed ? { status: 500, body: { error: failed } } : { status: 200, body: shown }
    return { ok: res.status < 400, status: res.status, json: async () => res.body } as Response
  }))
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

const show = (hasGoal = true) => render(<ToastProvider><ConfirmProvider><NewStoresClient hasGoal={hasGoal} /></ConfirmProvider></ToastProvider>)
const onPhone = () => vi.spyOn(window, 'matchMedia').mockImplementation(query => ({ matches: query.includes('max-width'), media: query, onchange: null, addListener: () => {}, removeListener: () => {}, addEventListener: () => {}, removeEventListener: () => {}, dispatchEvent: () => false }) as MediaQueryList)
const row = (name: string) => screen.getAllByText(name).map(e => e.closest('tr')).find(Boolean)!
const dialog = () => within(screen.getByRole('dialog'))
const settings = async () => {
  show()
  await screen.findByText('2 of 20 stores')
  fireEvent.click(screen.getByRole('button', { name: 'Goal and evening mail' }))
  return dialog()
}
const save = () => fireEvent.click(dialog().getByRole('button', { name: 'Save' }))
const patches = () => calls.filter(c => c.method === 'PATCH')

describe('new stores', () => {
  it('shows where the goal stands, the four totals and one row a way', async () => {
    show()
    expect(await screen.findByText('2 of 20 stores')).toBeTruthy()
    expect(calls[0].url).toBe(`${NEW_STORES_API}?span=today`)
    expect(screen.getByRole('meter', { name: 'Goal' }).getAttribute('aria-valuetext')).toBe('2 of 20 stores')
    expect(screen.getByText('21 days left')).toBeTruthy()
    expect(screen.getByText('1 behind the plan: 3 stores by 8 March.')).toBeTruthy()
    expect(screen.getByText('At least 5, planned 20, at best 40')).toBeTruthy()
    expect(screen.getByText('Some costs are missing')).toBeTruthy()
    const cells = [...row('Calls in India').querySelectorAll('td')].map(c => c.textContent)
    expect(cells).toEqual(expect.arrayContaining(['12', '3', '2', '1', 'at least ₹85']))
  })

  it('never shows an uncounted number as nothing', async () => {
    show()
    await screen.findByText('2 of 20 stores')
    expect(within(row('On their own')).getAllByText('Not counted for this way').length).toBeGreaterThan(0)
  })

  it('opens a way with what its numbers mean and which cost is missing', async () => {
    show()
    await screen.findByText('2 of 20 stores')
    fireEvent.click(row('Calls in India'))
    expect(dialog().getByText(/The phone company has not sent the price/)).toBeTruthy()
    expect(dialog().getByText(/Contacts are businesses we called for the first time/)).toBeTruthy()
    expect(dialog().getByText('Previews opened')).toBeTruthy()
  })

  it('says it in one line a way on a phone, and a tap opens the way', async () => {
    onPhone()
    show()
    expect(await screen.findByText('12 contacts, 3 answers, 2 previews, 1 opened, 1 sign-up, 1 live store, 1 first payment, cost at least ₹85')).toBeTruthy()
    expect(screen.getAllByText('Nothing yet').length).toBe(5)
    fireEvent.click(screen.getByText('On their own'))
    expect(dialog().getByText('Sign-ups we cannot tie to any other way.')).toBeTruthy()
  })

  it('takes the period from the address', async () => {
    nav.query = 'span=week'
    show()
    await screen.findByText('2 of 20 stores')
    expect(calls[0].url).toBe(`${NEW_STORES_API}?span=week`)
    fireEvent.click(screen.getByRole('tab', { name: 'Since the start' }))
    expect(nav.push.mock.calls[0][0]).toBe('/marketing/new-stores?span=all')
  })

  it('names stores that left the count or could not be looked into', async () => {
    shown = view({ state: goalState(goal, 4, 1, TODAY), unseen: 2 })
    show()
    expect(await screen.findByText('Next: 12 stores by 20 March.')).toBeTruthy()
    expect(screen.getByText('1 store that counted is closed or paused now.')).toBeTruthy()
    expect(screen.getByText(/2 live stores could not be looked into yet/)).toBeTruthy()
  })

  it('says that the goal is reached, and when its time is over', async () => {
    shown = view({ range: { from: '2033-04-02', to: '2033-04-02' }, state: goalState(goal, 20, 0, '2033-04-02') })
    show()
    expect(await screen.findByText('The planned number is reached.')).toBeTruthy()
    expect(screen.getByText('Ended on 31 March')).toBeTruthy()
  })

  it('without a goal asks for one and looks back thirty days', async () => {
    shown = view(NO_GOAL)
    show(false)
    fireEvent.click(await screen.findByRole('button', { name: 'Set a goal' }))
    expect(dialog().getByText('Goal and evening mail')).toBeTruthy()
    expect(screen.getByRole('tab', { name: 'Last 30 days' })).toBeTruthy()
  })

  it('offers nothing to change to somebody who may only read', async () => {
    nav.write = false
    shown = view(NO_GOAL)
    show(false)
    await screen.findByText('No goal set yet.')
    expect(screen.queryByRole('button', { name: 'Set a goal' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Goal and evening mail' })).toBeNull()
  })

  it('says when the numbers could not be read and tries again', async () => {
    failed = 'The numbers could not be read.'
    show()
    expect(await screen.findByText('The numbers could not be read.')).toBeTruthy()
    failed = null
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }))
    expect(await screen.findByText('2 of 20 stores')).toBeTruthy()
  })
})

describe('evenings', () => {
  const open = async () => {
    show()
    await screen.findByText('2 of 20 stores')
    expect(calls.some(c => c.url.includes('days='))).toBe(false)
    fireEvent.click(screen.getByRole('button', { name: 'Day by day' }))
  }

  it('reads the kept days only once they are opened, and shows one of them', async () => {
    await open()
    await screen.findAllByText('9 March')
    expect(calls.at(-1)!.url).toBe(`${NEW_STORES_API}?days=1`)
    expect(within(row('9 March')).getByText('Not final yet')).toBeTruthy()
    expect(within(row('8 March')).queryByText('Not final yet')).toBeNull()
    fireEvent.click(row('9 March'))
    expect(dialog().getByText('Calls in India')).toBeTruthy()
    expect(dialog().queryByText('Emails abroad')).toBeNull()
  })

  it('says that a day brought nothing', async () => {
    await open()
    await screen.findAllByText('8 March')
    fireEvent.click(row('8 March'))
    expect(dialog().getByText('Nothing happened on this day.')).toBeTruthy()
  })

  it('has words for no evening yet and for a failed read', async () => {
    kept = { status: 200, body: { rows: [], total: 0 } }
    await open()
    expect(await screen.findByText(/No day kept yet/)).toBeTruthy()
    cleanup()
    calls.length = 0
    kept = { status: 500, body: { error: 'x' } }
    await open()
    expect(await screen.findByText('The days could not be loaded.')).toBeTruthy()
  })
})

describe('goal and evening mail', () => {
  it('saves the goal with its marks and leaves the mail off', async () => {
    const d = await settings()
    expect((d.getByLabelText('Planned') as HTMLInputElement).value).toBe('20')
    fireEvent.change(d.getByLabelText('Planned'), { target: { value: '25' } })
    fireEvent.click(d.getByRole('button', { name: 'Remove the mark of 8 March' }))
    fireEvent.click(d.getByRole('button', { name: 'Add a mark' }))
    fireEvent.change(d.getAllByLabelText('Day')[1], { target: { value: '2033-03-25' } })
    fireEvent.change(d.getAllByLabelText('Stores')[1], { target: { value: '18' } })
    save()
    await waitFor(() => expect(patches()).toHaveLength(1))
    expect(patches()[0].body).toEqual({
      goal: { from: '2033-03-01', until: '2033-03-31', least: 5, planned: 25, best: 40, marks: [{ day: '2033-03-20', stores: 12 }, { day: '2033-03-25', stores: 18 }] },
      mail: { on: false, to: [] },
    })
    expect(await screen.findByText('Saved')).toBeTruthy()
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('switches the mail on for the people chosen, and only for them', async () => {
    const d = await settings()
    expect(d.queryByRole('checkbox', { name: 'Asha' })).toBeNull()
    fireEvent.click(d.getByRole('button', { name: 'On' }))
    fireEvent.click(d.getByRole('checkbox', { name: 'Asha' }))
    fireEvent.click(d.getByRole('checkbox', { name: 'Ravi' }))
    fireEvent.click(d.getByRole('checkbox', { name: 'Asha' }))
    save()
    await waitFor(() => expect(patches()).toHaveLength(1))
    expect(patches()[0].body.mail).toEqual({ on: true, to: ['b2'] })
  })

  it('names what is missing before it asks the server', async () => {
    const d = await settings()
    fireEvent.change(d.getByLabelText('First day'), { target: { value: '' } })
    save()
    expect(d.getByText('The last day has to come after the first day.')).toBeTruthy()
    fireEvent.change(d.getByLabelText('First day'), { target: { value: '2033-03-01' } })
    fireEvent.change(d.getByLabelText('At best'), { target: { value: '0' } })
    save()
    expect(d.getByText('A number from 1 to 10,000')).toBeTruthy()
    fireEvent.change(d.getByLabelText('At best'), { target: { value: '40' } })
    fireEvent.click(d.getByRole('button', { name: 'Add a mark' }))
    save()
    expect(d.getByText(/Each mark needs a day of its own/)).toBeTruthy()
    expect(patches()).toHaveLength(0)
  })

  it('puts a refusal of the server beside its field', async () => {
    const d = await settings()
    answer = { status: 409, body: { error: 'x', code: 'order' } }
    save()
    expect(await d.findByText('At least, planned and at best have to rise in this order.')).toBeTruthy()
    answer = { status: 500, body: null }
    save()
    expect(await d.findByText('This could not be saved. Try again.')).toBeTruthy()
  })

  it('removes the goal', async () => {
    const d = await settings()
    fireEvent.click(d.getByRole('button', { name: 'Remove the goal' }))
    save()
    await waitFor(() => expect(patches()).toHaveLength(1))
    expect(patches()[0].body.goal).toBeNull()
  })

  it('says so when nobody can get the mail', async () => {
    shown = view({ team: [] })
    const d = await settings()
    fireEvent.click(d.getByRole('button', { name: 'On' }))
    expect(d.getByText('Nobody in the team can get it yet.')).toBeTruthy()
  })
})

describe('the page itself', () => {
  it('holds its area and knows whether there is a goal, even when the settings cannot be read', async () => {
    nav.settings.mockResolvedValueOnce({ goal })
    const page = async () => (await Page()).props.children.props.hasGoal
    expect(await page()).toBe(true)
    expect(nav.gate).toHaveBeenCalledWith('marketing')
    nav.settings.mockRejectedValueOnce(new Error('no table yet'))
    expect(await page()).toBe(false)
  })

  it('loads in the shape of the page', () => {
    render(<Loading />)
    expect(screen.getByText('New stores')).toBeTruthy()
    expect(screen.getAllByText('First payments').length).toBeGreaterThan(0)
  })
})
