import { describe, it, expect } from 'vitest'
import { render, screen } from '@testing-library/react'

import { SocialSurfaceProvider, socialPagePath, useSocialSurface } from '@/components/admin/social/surface-context'

const Show = () => <div>{useSocialSurface().kind}</div>

describe('social surface context', () => {
  it('defaults to the store surface', () => {
    render(<Show />)
    expect(screen.getByText('store')).toBeInTheDocument()
  })

  it('lets the provider switch it to ecom', () => {
    render(
      <SocialSurfaceProvider surface={{ kind: 'ecom', services: [] }}>
        <Show />
      </SocialSurfaceProvider>
    )
    expect(screen.getByText('ecom')).toBeInTheDocument()
  })

  it('points ecom at the controller page', () => {
    expect(socialPagePath({ kind: 'ecom', services: [] })).toBe('/marketing/social')
    expect(socialPagePath({ kind: 'store' })).toContain('social-posts')
  })
})
