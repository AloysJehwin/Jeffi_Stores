import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { fireEvent, render, screen, within } from '@testing-library/react'
import type { CustomView } from '@controller/lib/showcase-custom/types'

// The owner's custom design once there is something to look at: the two openings to choose from, drawn as a phone or
// a computer shows them; the new design next to the site as it is, used, gone back from, used again or set aside;
// and the one round of changes.

const m = vi.hoisted(() => ({ showToast: vi.fn(), confirm: vi.fn(), refresh: vi.fn() }))
vi.mock('@/contexts/ToastContext', () => ({ useToast: () => ({ showToast: m.showToast }) }))
vi.mock('@/contexts/ConfirmContext', () => ({ useConfirm: () => m.confirm }))
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: m.refresh }) }))
vi.mock('@controller/app/(ecom)/ecom/onboard/showcase/_builder/useShowcaseDetails', () => ({ uploadShowcaseImage: vi.fn() }))

import CustomDesign from '@controller/app/(ecom)/ecom/dashboard/showcase/[siteId]/custom/CustomDesign'
import Openings from '@controller/app/(ecom)/ecom/dashboard/showcase/[siteId]/custom/Openings'
import Ready from '@controller/app/(ecom)/ecom/dashboard/showcase/[siteId]/custom/Ready'
import Changes from '@controller/app/(ecom)/ecom/dashboard/showcase/[siteId]/custom/Changes'
import DesignFrame from '@controller/app/(ecom)/ecom/dashboard/showcase/[siteId]/custom/DesignFrame'

const NOW = 'https://werkbank-cafe.example.test/?preview=1'
const OPENINGS = [{ name: 'Warm paper', idea: 'The menu as a chalkboard' }, { name: 'Night market', idea: 'Lanterns over the tables' }]
const view = (o: Partial<CustomView> = {}): CustomView => ({
  id: 'd1', stage: 'ready', working: false, wishes: { text: 'More bookings', looks: [], colours: [], likes: [], must: '', mustNot: '', photos: [] },
  priceInr: 199, paidInr: 199, refunded: false, openings: OPENINGS, chosen: 1, changesLeft: 1, changes: [], live: null, look: null, code: null,
  createdAt: '2026-12-29T09:00:00.000Z', readyAt: '2026-12-29T09:20:00.000Z', ...o,
})
const answer = (body: object, status = 200) => ({ ok: status < 400, status, json: async () => body })
const page = (initial: CustomView, nowUrl: string | null = NOW) =>
  render(<CustomDesign siteId="s1" tenantSlug="werkbank" siteName="Werkbank Café" initial={initial} callWishes={view().wishes} priceInr={199} nowUrl={nowUrl} />)
const posted = (f: ReturnType<typeof vi.fn>) => f.mock.calls.map(([, init]) => JSON.parse(init.body))
const preview = (part = '', frame = false) => `/dashboard/showcase/s1/revision?design=custom${part}&preview=1${frame ? '&frame=1' : ''}&tenant=werkbank`
const frames = () => [...document.querySelectorAll('iframe')].map(f => ({ src: f.getAttribute('src'), width: f.style.width }))

// A box 300 px wide, as a browser would measure it.
class Box {
  constructor(private cb: (entries: { contentRect: { width: number } }[]) => void) {}
  observe() {
    this.cb([{ contentRect: { width: 300 } }])
  }
  disconnect() {}
  unobserve() {}
}

let fetchMock: ReturnType<typeof vi.fn>
beforeEach(() => {
  vi.clearAllMocks()
  m.confirm.mockResolvedValue(true)
  fetchMock = vi.fn()
  vi.stubGlobal('fetch', fetchMock)
  vi.stubGlobal('ResizeObserver', Box)
})
afterEach(() => vi.unstubAllGlobals())

describe('choosing an opening', () => {
  it('draws both openings small, opens each large, and sends the one chosen', async () => {
    fetchMock.mockResolvedValue(answer({ design: view({ stage: 'building', working: true }), priceInr: 199 }))
    page(view({ stage: 'choose', chosen: null }))
    expect(screen.getByText('Choose the opening you like')).toBeTruthy()
    expect(screen.getByText('Opening 2')).toBeTruthy()
    expect(screen.getByText('Lanterns over the tables')).toBeTruthy()
    expect(frames()).toEqual([{ src: preview('&opening=0', true), width: '390px' }, { src: preview('&opening=1', true), width: '390px' }])
    const large = screen.getAllByRole('link', { name: /See it large/ })
    expect(large.map(a => a.getAttribute('href'))).toEqual([preview('&opening=0'), preview('&opening=1')])
    expect(large[0].getAttribute('target')).toBe('_blank')

    fireEvent.click(screen.getByRole('tab', { name: 'Computer' }))
    expect(frames().map(f => f.width)).toEqual(['1280px', '1280px'])

    fireEvent.click(screen.getAllByRole('button', { name: /Choose this one/ })[1])
    await screen.findByText('We are making the whole page')
    expect(posted(fetchMock)).toEqual([{ action: 'choose', index: 1 }])
  })

  it('takes one choice at a time', () => {
    const onChoose = vi.fn()
    render(<Openings siteId="s1" tenantSlug="werkbank" openings={OPENINGS} busy={0} onChoose={onChoose} />)
    for (const b of screen.getAllByRole('button', { name: /Choose this one/ })) expect((b as HTMLButtonElement).disabled).toBe(true)
  })
})

describe('the new design next to the site', () => {
  it('shows the live site next to it, and uses it once the owner says so', async () => {
    fetchMock.mockResolvedValue(answer({ design: view({ stage: 'taken', live: 'new' }), priceInr: 199 }))
    page(view({ look: { checked: 'pictures', repaired: 2 } }))
    expect(screen.getByText(/Look at it next to your site as it is now\. Nothing changes until you use it\. Checked for phones and computers, and 2 parts were improved\./)).toBeTruthy()
    expect(screen.getAllByRole('link', { name: /Open/ }).map(a => a.getAttribute('href'))).toEqual([preview(), NOW])
    expect(frames().map(f => f.src)).toEqual([preview('', true), NOW])
    expect(within(screen.getByText('Your site now')).getByText('On your site')).toBeTruthy()

    fireEvent.click(screen.getByRole('button', { name: 'Use the new design' }))
    await screen.findByText('Your own design')
    expect(m.confirm).toHaveBeenCalledWith(expect.objectContaining({ title: 'Use the new design?' }))
    expect(posted(fetchMock)).toEqual([{ action: 'use' }])
    expect(m.showToast).toHaveBeenCalledWith('Your site now shows the new design.', 'success')
    expect(m.refresh).toHaveBeenCalled()
    expect(screen.getByRole('button', { name: /Go back to the old design/ })).toBeTruthy()
  })

  it('a site that is not live is compared with its page as it is', () => {
    page(view(), null)
    expect(frames().map(f => f.src)).toEqual([preview('', true), preview('&old=1', true)])
  })

  it('goes back to the old design, and uses the new one again', async () => {
    fetchMock
      .mockResolvedValueOnce(answer({ design: view({ stage: 'taken', live: 'old' }), priceInr: 199 }))
      .mockResolvedValueOnce(answer({ design: view({ stage: 'taken', live: 'new' }), priceInr: 199 }))
    page(view({ stage: 'taken', live: 'new' }))
    expect(screen.getByText('Your site shows the new design.')).toBeTruthy()
    expect(within(screen.getByText('New design')).getByText('On your site')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: /Go back to the old design/ }))
    await screen.findByText('Your site shows the design it had before.')
    expect(m.showToast).toHaveBeenCalledWith('Your site shows the design it had before.', 'success')
    expect(within(screen.getByText('Before')).getByText('On your site')).toBeTruthy()
    expect(frames().map(f => f.src)).toEqual([preview('', true), preview('&old=1', true)])
    fireEvent.click(screen.getByRole('button', { name: 'Use the new design' }))
    await screen.findByText('Your site shows the new design.')
    expect(posted(fetchMock)).toEqual([{ action: 'back' }, { action: 'use' }])
  })

  it('sets the design aside only once the owner says so, leaving the site as it is', async () => {
    fetchMock.mockResolvedValue(answer({ design: view({ stage: 'dropped' }), priceInr: 199 }))
    page(view())
    m.confirm.mockResolvedValueOnce(false)
    fireEvent.click(screen.getByRole('button', { name: "Don't use it" }))
    await vi.waitFor(() => expect(m.confirm).toHaveBeenCalledWith(expect.objectContaining({ title: 'Set this design aside?', variant: 'danger' })))
    expect(fetchMock).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: "Don't use it" }))
    await screen.findByText('What should your new site be like?')
    expect(m.showToast).toHaveBeenCalledWith('The design was set aside. Your site has not changed.', 'success')
    expect(m.refresh).not.toHaveBeenCalled()
  })

  it('says what went wrong when the design could not be put on the site', async () => {
    fetchMock.mockResolvedValue(answer({ code: 'apply_failed', design: view(), priceInr: 199 }, 500))
    page(view())
    fireEvent.click(screen.getByRole('button', { name: 'Use the new design' }))
    expect((await screen.findByRole('alert')).textContent).toBe('The design could not be put on your site. Nothing changed. Try again.')
    expect(m.showToast).not.toHaveBeenCalled()
  })
})

describe('the round of changes', () => {
  it('asks for at least one change, takes up to three, and sends them together', async () => {
    fetchMock.mockResolvedValue(answer({ design: view({ stage: 'changing', working: true, changesLeft: 0, changes: ['Make the first photo larger', 'Warmer colours'] }), priceInr: 199 }))
    page(view())
    fireEvent.click(screen.getByRole('button', { name: /Make these changes/ }))
    expect(screen.getByRole('alert').textContent).toBe('Write at least one change.')
    fireEvent.change(screen.getByLabelText('Change 1'), { target: { value: 'Make the first photo larger' } })
    fireEvent.click(screen.getByRole('button', { name: /Add a change/ }))
    fireEvent.click(screen.getByRole('button', { name: /Add a change/ }))
    expect(screen.queryByRole('button', { name: /Add a change/ })).toBeNull()
    fireEvent.change(screen.getByLabelText('Change 2'), { target: { value: ' Warmer colours ' } })
    fireEvent.change(screen.getByLabelText('Change 3'), { target: { value: 'no' } })
    fireEvent.click(screen.getByRole('button', { name: /Make these changes/ }))
    await screen.findByText('We are making your changes')
    expect(posted(fetchMock)).toEqual([{ action: 'changes', wishes: ['Make the first photo larger', 'Warmer colours'] }])
  })

  it('once used, says what was asked for', () => {
    render(<Changes left={0} asked={['Make the first photo larger', 'Warmer colours']} problem={null} busy={false} onSend={vi.fn()} />)
    expect(screen.getByText('You have used the included round of changes.')).toBeTruthy()
    expect(screen.getByText('You asked for: Make the first photo larger · Warmer colours')).toBeTruthy()
    expect(screen.queryByRole('button')).toBeNull()
  })

  it('changes that could not be made leave the round to send again', () => {
    render(<Ready siteId="s1" tenantSlug="werkbank" design={view({ code: 'changes_failed' })} nowUrl={NOW} busy={null} onAct={vi.fn()} onChanges={vi.fn()} />)
    expect(screen.getByText('Your changes could not be made. Your round of changes is still there: send them again.')).toBeTruthy()
    expect(screen.getByRole('button', { name: /Make these changes/ })).toBeTruthy()
  })

  it('wishes no change of the page meets ask for other words, the round kept', () => {
    render(<Ready siteId="s1" tenantSlug="werkbank" design={view({ code: 'changes_unclear' })} nowUrl={NOW} busy={null} onAct={vi.fn()} onChanges={vi.fn()} />)
    expect(screen.getByText("This page can't be changed that way. Your round of changes is still there: say in other words what should change on the page.")).toBeTruthy()
    expect(screen.queryByText(/could not be made/)).toBeNull()
    expect(screen.getByRole('button', { name: /Make these changes/ })).toBeTruthy()
  })
})

describe('DesignFrame', () => {
  it('draws nothing until it knows its width, and shows the page once it has loaded', () => {
    vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} unobserve() {} })
    const { rerender, container } = render(<DesignFrame src="/a" title="A" />)
    expect(container.querySelector('iframe')).toBeNull()
    vi.stubGlobal('ResizeObserver', Box)
    rerender(<DesignFrame src="/a" title="A" kind="phone" />)
    const frame = container.querySelector('iframe')!
    expect(frame.getAttribute('sandbox')).toBe('allow-scripts allow-same-origin')
    expect(frame.style.transform).toBe(`scale(${300 / 390})`)
    expect(frame.className).toContain('opacity-0')
    fireEvent.load(frame)
    expect(frame.className).toContain('opacity-100')
  })
})
