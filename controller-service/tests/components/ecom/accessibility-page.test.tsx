import { describe, it, expect, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import { expectNoViolations } from '../../../../infra/shared/store-core/integration-tests/helpers/axe'

vi.mock('next-intl/server', () => ({ getTranslations: async () => (key: string) => key }))
vi.mock('@controller/lib/ecom/seo', () => ({ ecomMetadata: async (o: { path: string; title?: string }) => ({ alternates: { canonical: o.path }, title: o.title }) }))

import Page, { generateMetadata } from '@controller/app/(ecom)/ecom/accessibility/page'

describe('ecom accessibility page', () => {
  it('canonicalises /accessibility', async () => {
    expect(await generateMetadata()).toMatchObject({ alternates: { canonical: '/accessibility' } })
  })

  it('shows the platform support address and has no serious violations', async () => {
    const { container } = render(<Page />)
    expect(screen.getByRole('link', { name: 'support@jeffistores.in' }).getAttribute('href')).toBe('mailto:support@jeffistores.in')
    await expectNoViolations(container)
  })
})
