import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render } from '@testing-library/react'
import { PageIcon, CurrentPageIcon } from '@/components/admin/kit/page-icon'
import { AdminHostProvider } from '@/contexts/AdminHostContext'

let path: string | null = '/admin/orders/123'
vi.mock('next/navigation', () => ({ usePathname: () => path }))

describe('PageIcon', () => {
  it('draws the glyph on the soft accent tile', () => {
    const { container } = render(<PageIcon><svg data-testid="g" /></PageIcon>)
    expect(container.firstChild).toHaveClass('h-10', 'w-10', 'rounded-xl', 'bg-surface-secondary', 'text-accent-500')
  })
})

describe('CurrentPageIcon', () => {
  beforeEach(() => {
    path = '/admin/orders/123'
  })

  it('shows the sidebar icon of the page being viewed, sized for the tile', () => {
    const { container } = render(<CurrentPageIcon />)
    expect(container.querySelector('span > svg')).toHaveClass('h-5', 'w-5')
  })

  it('resolves routes on an admin host, where /admin is dropped', () => {
    path = '/products'
    const { container } = render(<AdminHostProvider host="admin.example.com"><CurrentPageIcon /></AdminHostProvider>)
    expect(container.querySelector('span > svg')).not.toBeNull()
  })

  it('renders nothing off the admin routes', () => {
    path = '/controller/settings'
    const { container } = render(<CurrentPageIcon />)
    expect(container).toBeEmptyDOMElement()
    path = null
    expect(render(<CurrentPageIcon />).container).toBeEmptyDOMElement()
  })
})
