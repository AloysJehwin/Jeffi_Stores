import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'

vi.mock('@/components/admin/translations/TranslationsPanel', () => ({
  default: ({ entity, id, title, header }: any) => (
    <section data-testid="panel" data-entity={entity} data-id={id}>
      <h2>{title}</h2>
      {header}
    </section>
  ),
}))
const targets = vi.fn()
vi.mock('@/lib/i18n/content/site-content', () => ({ siteTranslationTargets: (scope: string) => targets(scope) }))

import SiteTranslations from '@/components/admin/translations/SiteTranslations'
import SiteTranslationsCard from '@/components/admin/translations/SiteTranslationsCard'

const openPicker = () => fireEvent.click(screen.getByRole('combobox', { name: 'Text to translate' }))

const items = [
  { entity: 'site_page' as const, id: '1', label: 'Home' },
  { entity: 'site_page' as const, id: '2', label: 'About' },
]

describe('SiteTranslations', () => {
  it('renders nothing without items', () => {
    const { container } = render(<SiteTranslations title="Page translations" items={[]} />)
    expect(container).toBeEmptyDOMElement()
  })

  it('shows one item without a picker', () => {
    render(<SiteTranslations title="Page translations" items={items.slice(0, 1)} />)
    expect(screen.getByTestId('panel')).toHaveAttribute('data-id', '1')
    expect(screen.queryByRole('combobox')).not.toBeInTheDocument()
  })

  it('switches the panel to the picked item', () => {
    render(<SiteTranslations title="Page translations" items={items} />)
    expect(screen.getByRole('heading', { name: 'Page translations' })).toBeInTheDocument()
    openPicker()
    fireEvent.click(screen.getByRole('option', { name: 'About' }))
    expect(screen.getByTestId('panel')).toHaveAttribute('data-id', '2')
  })
})

describe('SiteTranslationsCard', () => {
  beforeEach(() => targets.mockReset())

  it('renders nothing when the editor has no text yet', async () => {
    targets.mockResolvedValue([])
    expect(await SiteTranslationsCard({ scope: 'pages' })).toBeNull()
  })

  it('labels pages with the editor names', async () => {
    targets.mockResolvedValue([
      { entity: 'site_page', id: '1', kind: 'about', title: null, surface: 'web', audience: 'store', page: 'about', slug: '' },
      { entity: 'site_page', id: '2', kind: 'custom', title: 'Size guide', surface: 'web_mobile', audience: 'business', page: 'custom', slug: 'size' },
    ])
    render((await SiteTranslationsCard({ scope: 'pages' }))!)
    expect(targets).toHaveBeenCalledWith('pages')
    expect(screen.getByRole('heading', { name: 'Page translations' })).toBeInTheDocument()
    openPicker()
    expect(screen.getByRole('option', { name: 'About · Desktop web' })).toBeInTheDocument()
    expect(screen.getByRole('option', { name: 'Size guide · Phone web · Business' })).toBeInTheDocument()
  })

  it('labels homepage sections and slides', async () => {
    targets.mockResolvedValue([
      { entity: 'homepage_section', id: '1', kind: 'product_row', title: 'Best sellers', surface: 'web', audience: 'store', page: 'products' },
      { entity: 'hero_slide', id: '5', kind: 'slide', title: 'Monsoon', surface: 'app', audience: 'store' },
    ])
    render((await SiteTranslationsCard({ scope: 'homepage' }))!)
    openPicker()
    expect(screen.getByRole('option', { name: 'Product row · “Best sellers” · All products · Desktop web' })).toBeInTheDocument()
    expect(screen.getByRole('option', { name: 'Hero slide · “Monsoon” · App' })).toBeInTheDocument()
  })

  it('labels store texts and policies', async () => {
    targets.mockResolvedValue([
      { entity: 'store_text', id: 'storefront', kind: 'store', title: null },
      { entity: 'store_policy', id: 'returns', kind: 'policy', title: 'Returns and refunds' },
    ])
    render((await SiteTranslationsCard({ scope: 'store' }))!)
    expect(screen.getByRole('heading', { name: 'Store text and policy translations' })).toBeInTheDocument()
    openPicker()
    expect(screen.getByRole('option', { name: 'Store texts (tagline, about, hours)' })).toBeInTheDocument()
    expect(screen.getByRole('option', { name: 'Returns and refunds' })).toBeInTheDocument()
  })
})
