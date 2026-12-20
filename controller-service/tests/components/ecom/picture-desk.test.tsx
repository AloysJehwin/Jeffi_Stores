import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { act, fireEvent, render, renderHook, screen, waitFor } from '@testing-library/react'
import { useState } from 'react'
import { emptyShowcaseContent } from '@/lib/showcase/types'

// A picture place clicked on the page: its button there, and the picture chosen for it going into the details form,
// saved with it.

import { SpotDialog, spotIn, usePictureDesk } from '@controller/app/(ecom)/ecom/onboard/showcase/_builder/usePictureDesk'
import { pictureButtons } from '@controller/app/(studio)/_preview/picture-buttons'

const saved: any[] = []
function desk(ok = true) {
  return renderHook(() => {
    const [form, setForm] = useState({ business: { name: 'Brownie House' }, content: { ...emptyShowcaseContent(), services: [{ title: 'Brownies' }], work: [{ title: 'Cake', image: 'https://cdn.test/w.webp' }] } } as any)
    const d = { form, setForm, site: { id: 's-1' }, saved: 0, saveNow: async () => (saved.push(form.content), ok) } as any
    return { desk: usePictureDesk(d, true), form }
  })
}

beforeEach(() => {
  saved.length = 0
  vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ photos: [] }), { status: 200 })))
})
afterEach(() => {
  vi.unstubAllGlobals()
  document.querySelectorAll('[data-pic]').forEach(el => el.remove())
})

describe('usePictureDesk', () => {
  it('puts the picture in its place and saves the form that has it', async () => {
    const { result } = desk()
    expect(result.current.desk.spot('service:0')).toMatchObject({ subject: 'Brownies', image: null })
    let ok: boolean | undefined
    await act(async () => void (ok = await result.current.desk.put('service:0', { image: 'https://cdn.test/new.webp' })))
    expect(ok).toBe(true)
    expect(result.current.form.content.services[0].image).toBe('https://cdn.test/new.webp')
    // The save ran on the form with the picture, not the one before it.
    expect(saved[0].services[0].image).toBe('https://cdn.test/new.webp')
  })

  it('says so when the save fails', async () => {
    const { result } = desk(false)
    let ok: boolean | undefined
    await act(async () => void (ok = await result.current.desk.put('page:1', { image: 'https://cdn.test/new.webp' })))
    expect(ok).toBe(false)
  })
})

describe('SpotDialog', () => {
  it('searches in the place’s own shape, and takes only a file for the owner’s work', async () => {
    const { result } = desk()
    const { unmount } = render(<SpotDialog desk={result.current.desk} at={{ id: 'page:1', ratio: 1 }} onClose={() => {}} />)
    await waitFor(() => expect(String(vi.mocked(fetch).mock.calls[0][0])).toContain('shape=square'))
    unmount()
    render(<SpotDialog desk={result.current.desk} at={{ id: 'work:0', ratio: 1 }} onClose={() => {}} />)
    expect(screen.queryByRole('tab')).toBeNull()
  })

  it('shows nothing for a place that is not there', () => {
    const { result } = desk()
    const { container } = render(<SpotDialog desk={result.current.desk} at={{ id: 'work:9', ratio: 1 }} onClose={() => {}} />)
    expect(container.innerHTML).toBe('')
  })

  it('reads only a picture message', () => {
    expect(spotIn({ event: 'picture', spot: 'page:0', ratio: 1.5 })).toEqual({ id: 'page:0', ratio: 1.5 })
    expect(spotIn({ event: 'ready' })).toBeNull()
    expect(spotIn({ event: 'picture', spot: 3 })).toBeNull()
  })
})

describe('the buttons on the preview', () => {
  const place = (spot: string, blank: boolean) => {
    const el = document.createElement('div')
    el.dataset.pic = spot
    if (blank) el.setAttribute('data-pic-blank', '')
    el.getBoundingClientRect = () => ({ left: 10, top: 10, right: 410, bottom: 210, width: 400, height: 200 }) as DOMRect
    document.body.appendChild(el)
    return el
  }

  it('shows Add on a blank place, Change on a filled one once pointed at, and says which was clicked', () => {
    place('page:0', true)
    place('service:1', false)
    const pick = vi.fn()
    let on = true
    const b = pictureButtons(() => on, { add: 'Add picture', change: 'Change picture' }, pick)
    b.refresh()
    const add = screen.getByRole('button', { name: 'Add picture' })
    expect(add.style.opacity).toBe('1')
    expect((document.querySelector('[aria-label="Change picture"]') as HTMLElement).style.opacity).toBe('0')
    fireEvent.click(add)
    expect(pick).toHaveBeenCalledWith('page:0', 2)
    on = false
    b.refresh()
    expect(screen.queryByRole('button')).toBeNull()
    b.dispose()
    expect(document.querySelector('[data-e-overlay]')).toBeNull()
  })
})
