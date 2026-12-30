import { describe, it, expect } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'
import MapFrame from '@/components/visitor/site/code/parts/showcase/MapFrame'

const base = {
  embedUrl: 'https://www.google.com/maps?q=13.0831%2C80.2712&z=16&output=embed',
  directionsUrl: 'https://www.google.com/maps/dir/?api=1&destination=13.0831%2C80.2712',
  title: 'Map of Latte Cafe',
  showLabel: 'Show the map',
  consentNote: 'Loads Google Maps, which may set cookies.',
  directionsLabel: 'Directions',
}

describe('MapFrame', () => {
  it('frames the map as it scrolls near, sends no referrer, and links to directions', () => {
    const { container } = render(<MapFrame {...base} consent={false} />)
    const frame = container.querySelector('iframe')
    expect(frame).toHaveAttribute('src', base.embedUrl)
    expect(frame).toHaveAttribute('loading', 'lazy')
    expect(frame).toHaveAttribute('referrerpolicy', 'no-referrer')
    expect(frame).toHaveAttribute('title', 'Map of Latte Cafe')
    expect(screen.getByRole('link', { name: 'Directions' })).toHaveAttribute('href', base.directionsUrl)
  })

  it('loads nothing from Google on a site in Europe until the visitor asks', () => {
    const { container } = render(<MapFrame {...base} consent />)
    expect(container.querySelector('iframe')).toBeNull()
    expect(screen.getByText('Loads Google Maps, which may set cookies.')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: /Show the map/ }))
    expect(container.querySelector('iframe')).toHaveAttribute('src', base.embedUrl)
  })
})
