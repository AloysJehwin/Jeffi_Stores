import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, render, screen } from '@testing-library/react'

// With `phoneFrame` a phone screen shows the page itself: the box's own width at full size, no phone drawn around it,
// and the page's phone version. Without it, and on a computer, the preview stays as it was.

let phoneWidth: number | null = null
vi.mock('@/components/admin/kit/chart-size', () => ({ usePhoneWidth: () => [() => {}, phoneWidth] }))
// A blank page instead of the preview route, which the test DOM would load; the fragment says which version was asked.
vi.mock('@controller/app/(ecom)/ecom/onboard/_studio/api', () => ({
  previewSrc: (_session: string, _page: string, device: string) => `about:blank#${device}`,
}))

import StudioPreview from '@controller/app/(ecom)/ecom/onboard/_studio/StudioPreview'

afterEach(() => {
  cleanup()
  phoneWidth = null
})

describe('StudioPreview on a phone screen', () => {
  it('shows the page at the width of its box and full size', () => {
    phoneWidth = 343
    render(<StudioPreview sessionId="s-1" page="home" device="desktop" version={0} phoneFrame="h-[44svh]" />)
    const frame = screen.getByTitle('Preview of your site')
    expect(frame.getAttribute('src')).toBe('about:blank#phone')
    expect(frame.getAttribute('style') ?? '').not.toMatch(/scale/)
    expect(frame.className).toMatch(/\bw-full\b/)
    expect(frame.parentElement?.className).toMatch(/h-\[44svh\]/)
  })

  it('keeps the drawn phone without phoneFrame, and the framed page on a computer', () => {
    phoneWidth = 343
    const { container, unmount } = render(<StudioPreview sessionId="s-1" page="home" device="phone" version={0} />)
    expect(container.querySelector('[class*="rounded-[2.4rem]"]')).toBeTruthy()
    unmount()
    phoneWidth = null
    const desk = render(<StudioPreview sessionId="s-1" page="home" device="desktop" version={0} phoneFrame="h-[44svh]" />)
    expect(desk.container.querySelector('[class*="h-[44svh]"]')).toBeNull()
    expect(desk.container.querySelector('.org-chrome')).toBeTruthy()
  })
})
