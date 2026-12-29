import { describe, it, expect } from 'vitest'
import { render, screen } from '@testing-library/react'
import { expectNoViolations } from '../../../infra/shared/store-core/integration-tests/helpers/axe'

import AccessibilityStatement from '@/components/visitor/AccessibilityStatement'

describe('Showcase accessibility statement', () => {
  it('renders the Showcase wording with the business email and no serious violations', async () => {
    const { container } = render(<AccessibilityStatement name="Latte Cafe" email="hello@latte.test" kind="showcase" />)
    expect(screen.getByText(/this one-page site/)).toBeTruthy()
    expect(screen.getByRole('link', { name: 'hello@latte.test' }).getAttribute('href')).toBe('mailto:hello@latte.test')
    await expectNoViolations(container)
  })
})
