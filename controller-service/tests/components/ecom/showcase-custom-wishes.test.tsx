import { describe, it, expect, vi, beforeEach } from 'vitest'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import type { CustomWishes } from '@controller/lib/showcase-custom/types'

// The owner's wishes as a phone asks for them: one question after the other with how far along, back and next at the
// foot of the card, looks to tap, colours, sites they like, photos from the camera or the gallery; what was typed kept
// in the browser until it is sent (draft.ts), saved too when the page goes to the background; and the coloured note
// of two lines that closes for good.

const m = vi.hoisted(() => ({ upload: vi.fn() }))
vi.mock('@controller/app/(ecom)/ecom/onboard/showcase/_builder/useShowcaseDetails', () => ({ uploadShowcaseImage: m.upload }))

import WishesForm from '@controller/app/(ecom)/ecom/dashboard/showcase/[siteId]/custom/WishesForm'
import { badLike, LikesStep } from '@controller/app/(ecom)/ecom/dashboard/showcase/[siteId]/custom/WishSteps'
import Note from '@controller/app/(ecom)/ecom/dashboard/showcase/[siteId]/custom/Note'
import StepBar from '@controller/app/(ecom)/ecom/dashboard/showcase/[siteId]/custom/StepBar'
import {
  clearWishesDraft, readChangesDraft, readWishesDraft, writeChangesDraft, writeWishesDraft,
} from '@controller/app/(ecom)/ecom/dashboard/showcase/[siteId]/custom/draft'

const EMPTY: CustomWishes = { text: '', looks: [], colours: [], likes: [], must: '', mustNot: '', photos: [] }
const DRAFT = 'showcase-custom:wishes:s1'
const form = ({ initial = {}, fromCall = false }: { initial?: Partial<CustomWishes>; fromCall?: boolean } = {}) => {
  const onNext = vi.fn()
  const view = render(<WishesForm siteId="s1" siteName="Werkbank Café" initial={{ ...EMPTY, text: 'More bookings', ...initial }} fromCall={fromCall} busy={false} onNext={onNext} />)
  return { onNext, ...view }
}
const next = () => fireEvent.click(screen.getByRole('button', { name: 'Next' }))
const back = () => fireEvent.click(screen.getByRole('button', { name: 'Back' }))
const question = () => document.getElementById('cw-q')!.textContent
const field = (label: string) => screen.getByLabelText(label) as HTMLInputElement | HTMLTextAreaElement

beforeEach(() => {
  vi.clearAllMocks()
  localStorage.clear()
})

describe('WishesForm, one question after the other', () => {
  it('asks one question at a time with how far along, and goes back without losing an answer', () => {
    const { onNext } = form()
    expect(screen.getByText('Question 1 of 6')).toBeTruthy()
    expect(question()).toBe('What should the site bring you?')
    expect(screen.queryByRole('button', { name: 'Back' })).toBeNull()
    expect(screen.getByRole('button', { name: 'Next' }).closest('[data-step-bar]')).toBeTruthy()
    next()
    expect(question()).toBe('Looks you like')
    expect(document.activeElement).toBe(document.getElementById('cw-q'))
    next()
    next()
    expect(question()).toBe('Sites you like')
    fireEvent.change(field('Site you like 1'), { target: { value: 'example.com/menu' } })
    next()
    expect(question()).toBe('What must be on it')
    back()
    expect(screen.getByText('Question 4 of 6')).toBeTruthy()
    expect(field('Site you like 1').value).toBe('example.com/menu')
    next()
    fireEvent.change(field('What must not be on it'), { target: { value: ' Prices ' } })
    next()
    expect(question()).toBe('Your own photos')
    expect(onNext).not.toHaveBeenCalled()
    next()
    expect(onNext).toHaveBeenCalledWith({ ...EMPTY, text: 'More bookings', likes: ['https://example.com/menu'], mustNot: 'Prices' })
  })

  it('takes up to two looks and three colours, and a colour of its own', () => {
    const { onNext } = form()
    next()
    const looks = ['Minimalist', 'Brutalist', 'Editorial'].map(n => screen.getByText(n).closest('button')!)
    looks.forEach(b => fireEvent.click(b))
    expect(looks.map(b => b.getAttribute('aria-pressed'))).toEqual(['true', 'true', 'false'])
    expect((looks[2] as HTMLButtonElement).disabled).toBe(true)
    next()
    for (const c of ['#1d4ed8', '#b91c1c']) fireEvent.click(screen.getByRole('button', { name: c }))
    const own = screen.getByLabelText('Another colour')
    // Dragging through the picker adds nothing; the colour it closes on is added once.
    for (const v of ['#111111', '#222222']) fireEvent.input(own, { target: { value: v } })
    expect(screen.queryByText('#111111')).toBeNull()
    fireEvent.change(own, { target: { value: '#123456' } })
    fireEvent.click(screen.getByRole('button', { name: '#15803d' }))
    expect(screen.getByRole('button', { name: '#15803d' }).getAttribute('aria-pressed')).toBe('false')
    expect(screen.getByText('#123456')).toBeTruthy()
    for (let i = 0; i < 4; i++) next()
    expect(onNext).toHaveBeenCalledWith(expect.objectContaining({ looks: ['minimalist', 'brutalist'], colours: ['#1d4ed8', '#b91c1c', '#123456'] }))
  })

  it('takes a photo with the camera or chooses some from the gallery, and says when one could not be uploaded', async () => {
    m.upload.mockResolvedValueOnce('https://cdn.example.test/a.jpg').mockRejectedValueOnce(new Error('too big'))
    const { onNext } = form()
    for (let i = 0; i < 5; i++) next()
    expect(question()).toBe('Your own photos')
    const camera = document.querySelector('input[type="file"][capture]') as HTMLInputElement
    const gallery = document.querySelector('input[type="file"][multiple]') as HTMLInputElement
    expect(camera.getAttribute('capture')).toBe('environment')
    expect(camera.hasAttribute('multiple')).toBe(false)
    expect([camera, gallery].map(i => i.getAttribute('accept'))).toEqual(['image/jpeg,image/png,image/webp', 'image/jpeg,image/png,image/webp'])
    const shot = vi.spyOn(camera, 'click').mockImplementation(() => {})
    const pick = vi.spyOn(gallery, 'click').mockImplementation(() => {})
    fireEvent.click(screen.getByRole('button', { name: 'Take a photo' }))
    fireEvent.click(screen.getByRole('button', { name: 'Choose photos' }))
    expect([shot.mock.calls.length, pick.mock.calls.length]).toEqual([1, 1])

    const files = [new File(['a'], 'a.jpg', { type: 'image/jpeg' }), new File(['b'], 'b.jpg', { type: 'image/jpeg' })]
    fireEvent.change(gallery, { target: { files } })
    expect((await screen.findByRole('alert')).textContent).toBe('A photo could not be uploaded. Try again or choose another one.')
    expect(m.upload).toHaveBeenCalledWith(files[0], 'work', 's1')
    await waitFor(() => expect(document.querySelectorAll('img[src="https://cdn.example.test/a.jpg"]').length).toBe(1))
    await waitFor(() => expect(screen.queryByRole('status')).toBeNull())
    next()
    expect(onNext).toHaveBeenCalledWith(expect.objectContaining({ photos: ['https://cdn.example.test/a.jpg'] }))
  })
})

describe('what was typed stays in the browser', () => {
  it('brings back the answers and the question the owner was on, over the wishes from the call', () => {
    const first = form({ fromCall: true, initial: { text: 'From the call' } })
    expect(screen.getByText('We filled in what you told us on the call. Change anything you like.')).toBeTruthy()
    fireEvent.change(field('What should the site bring you?'), { target: { value: 'Bookings from tourists' } })
    next()
    fireEvent.click(screen.getByText('Brutalist').closest('button')!)
    expect(readWishesDraft('s1')).toMatchObject({ step: 1, wishes: { text: 'Bookings from tourists', looks: ['brutalist'] } })
    first.unmount()

    form({ fromCall: true, initial: { text: 'From the call' } })
    expect(screen.getByText('Question 2 of 6')).toBeTruthy()
    expect(screen.getByText('Brutalist').closest('button')!.getAttribute('aria-pressed')).toBe('true')
    back()
    expect(field('What should the site bring you?').value).toBe('Bookings from tourists')
    expect(screen.queryByText(/We filled in what you told us/)).toBeNull()
  })

  it('saves when the page goes to the background or away', () => {
    form()
    fireEvent.change(field('What should the site bring you?'), { target: { value: 'Bookings from tourists' } })
    localStorage.removeItem(DRAFT)
    fireEvent(window, new Event('pagehide'))
    expect(readWishesDraft('s1')?.wishes.text).toBe('Bookings from tourists')
    localStorage.removeItem(DRAFT)
    vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden')
    fireEvent(document, new Event('visibilitychange'))
    expect(readWishesDraft('s1')?.wishes.text).toBe('Bookings from tourists')
  })

  it('a draft read back is held to the limits of the wishes, and a broken one is none', () => {
    localStorage.setItem(DRAFT, JSON.stringify({ step: -2, wishes: { text: 'x'.repeat(700), looks: ['a', 'b', 'c'], colours: ['#111111', 3], likes: 'nope', must: 1, mustNot: 'Prices', photos: [] } }))
    expect(readWishesDraft('s1')).toEqual({ step: 0, wishes: { text: 'x'.repeat(600), looks: ['a', 'b'], colours: ['#111111'], likes: [], must: '', mustNot: 'Prices', photos: [] } })
    localStorage.setItem(DRAFT, '{not json')
    expect(readWishesDraft('s1')).toBeNull()
    writeWishesDraft('s1', { step: 2, wishes: EMPTY })
    clearWishesDraft('s1')
    expect(localStorage.getItem(DRAFT)).toBeNull()
    writeChangesDraft('s1', ['One', 'Two', 'Three', 'Four'])
    expect(readChangesDraft('s1')).toEqual(['One', 'Two', 'Three'])
  })
})

describe('the parts on their own', () => {
  it('a site address moves on with Enter, and only a public https address counts', () => {
    const onEnter = vi.fn()
    render(<LikesStep likes={['example.com/menu']} labelledBy="q" onChange={vi.fn()} onEnter={onEnter} />)
    fireEvent.keyDown(screen.getByLabelText('Site you like 1'), { key: 'Enter' })
    expect(onEnter).toHaveBeenCalledTimes(1)
    expect(['', 'example.com/menu', 'not a site', 'http://example.com', 'https://10.0.0.1'].map(badLike)).toEqual([false, false, true, true, true])
  })

  it('Note shows two lines with "more" for the rest, and once closed stays closed', () => {
    vi.spyOn(HTMLElement.prototype, 'scrollHeight', 'get').mockReturnValue(80)
    vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(40)
    const { unmount } = render(<Note id="test-note">A long note</Note>)
    const text = screen.getByText('A long note')
    expect(text.className).toContain('line-clamp-2')
    fireEvent.click(screen.getByRole('button', { name: 'More' }))
    expect(text.className).not.toContain('line-clamp-2')
    expect(screen.queryByRole('button', { name: 'More' })).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Close' }))
    expect(screen.queryByRole('note')).toBeNull()
    unmount()
    render(<Note id="test-note">A long note</Note>)
    expect(screen.queryByRole('note')).toBeNull()
    expect(localStorage.getItem('showcase-custom:note:test-note')).toBe('1')
  })

  it("StepBar keeps a step's buttons at the foot of a phone's screen, above its edge", () => {
    render(<StepBar className="md:hidden"><button type="button">Take this one</button></StepBar>)
    const bar = screen.getByRole('button', { name: 'Take this one' }).parentElement!
    expect(bar.hasAttribute('data-step-bar')).toBe(true)
    for (const cls of ['max-md:sticky', 'max-md:bottom-0', 'env(safe-area-inset-bottom)', 'md:hidden']) expect(bar.className).toContain(cls)
  })
})
