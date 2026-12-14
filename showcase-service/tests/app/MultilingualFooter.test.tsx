import { describe, it, expect, vi } from 'vitest'
import { render, screen } from '@testing-library/react'

vi.mock('@/components/i18n/LanguageSwitcher', () => ({ default: ({ tone }: { tone?: string }) => <div data-testid="switcher" data-tone={tone} /> }))

import MultilingualFooter from '@showcase/app/MultilingualFooter'

describe('MultilingualFooter', () => {
  it("names the business and holds the switcher in the site's own tone", () => {
    const { container } = render(<MultilingualFooter name="Latte Cafe" />)
    expect(screen.getByText(/Latte Cafe/)).toBeTruthy()
    expect(screen.getByTestId('switcher').getAttribute('data-tone')).toBe('site')
    expect(container.querySelector('footer')?.className).toContain('bg-primary-50')
  })
})
