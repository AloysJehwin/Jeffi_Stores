import { describe, it, expect, afterEach } from 'vitest'
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { useState } from 'react'

// Reviews in the Showcase details form: a new one has no stars chosen, and one the owner takes off is hidden, kept
// folded under the list and can come back. Services are still removed outright.

import ContentFields from '@controller/app/(ecom)/ecom/onboard/showcase/_builder/ContentFields'
import { formFromSite, type DetailsForm } from '@controller/app/(ecom)/ecom/onboard/showcase/_builder/model'
import type { ShowcaseReview, ShowcaseService } from '@/lib/showcase/types'

type Review = ShowcaseReview & { hidden?: boolean }

let latest: DetailsForm
function Form({ start }: { start: DetailsForm }) {
  const [form, setForm] = useState(start)
  latest = form
  return <ContentFields form={form} setForm={setForm} siteId="s-1" />
}

const open = (reviews: Review[], services: ShowcaseService[] = []) => {
  const base = formFromSite(null)
  render(<Form start={{ ...base, content: { ...base.content, reviews, services } }} />)
}
const shownNames = () => [...document.querySelectorAll<HTMLInputElement>('input[id^="rv-name-"]')].map(i => i.value)
const reviews = () => latest.content.reviews as Review[]

afterEach(cleanup)

describe('reviews in the details form', () => {
  it('hides a review the owner takes off and shows it again', () => {
    open([{ name: 'Asha', quote: 'Lovely work', rating: 5 }, { name: 'Ravi', quote: 'Kind and quick', hidden: true }])
    expect(shownNames()).toEqual(['Asha'])
    expect(screen.getByText('Hidden reviews (1)')).toBeTruthy()

    fireEvent.click(screen.getByRole('button', { name: 'Hide this review' }))
    expect(shownNames()).toEqual([])
    expect(screen.getByText('Hidden reviews (2)')).toBeTruthy()
    expect(reviews().map(r => r.hidden)).toEqual([true, true])

    fireEvent.click(within(screen.getByText('Ravi').closest('li')!).getByRole('button', { name: 'Show again' }))
    expect(shownNames()).toEqual(['Ravi'])
    expect(reviews()).toHaveLength(2)
    expect('hidden' in reviews()[1]).toBe(false)
  })

  it('moves a review past the hidden ones to its visible neighbour', () => {
    open([{ name: 'Asha', quote: 'a' }, { name: 'Ravi', quote: 'b', hidden: true }, { name: 'Meera', quote: 'c' }])
    const up = screen.getAllByRole('button', { name: 'Move up' }) as HTMLButtonElement[]
    const down = screen.getAllByRole('button', { name: 'Move down' }) as HTMLButtonElement[]
    expect([up[0].disabled, down[1].disabled]).toEqual([true, true])
    fireEvent.click(down[0])
    expect(shownNames()).toEqual(['Meera', 'Asha'])
    expect(reviews().map(r => r.name)).toEqual(['Ravi', 'Meera', 'Asha'])
  })

  it('adds a review with no stars chosen', () => {
    open([])
    fireEvent.click(screen.getByRole('button', { name: 'Add a review' }))
    expect(reviews()).toHaveLength(1)
    expect('rating' in reviews()[0]).toBe(false)
    const item = document.querySelector('input[id^="rv-name-"]')!.closest('li')!
    expect(within(item).getAllByRole('radio').map(r => r.getAttribute('aria-checked'))).toEqual(['false', 'false', 'false', 'false', 'false'])
  })

  it('still removes a service outright', () => {
    open([], [{ title: 'Haircut' }])
    fireEvent.click(screen.getByRole('button', { name: 'Remove' }))
    expect(latest.content.services).toEqual([])
    expect(screen.queryByText(/Hidden reviews/)).toBeNull()
  })
})
