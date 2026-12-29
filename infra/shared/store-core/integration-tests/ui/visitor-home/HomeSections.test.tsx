import { describe, it, expect, vi, afterEach } from 'vitest'
import { render, screen } from '@testing-library/react'

vi.mock('@/components/visitor/home/SectionRenderer', () => ({
  default: ({ section, rowIndex, preview, portal }: any) => (
    <div data-testid={`section-${section.id}`} data-type={section.type} data-row={rowIndex} data-preview={String(!!preview)} data-portal={portal} />
  ),
}))
vi.mock('@/components/visitor/home/Reveal', () => ({
  default: ({ children, disabled }: any) => <div data-testid="reveal" data-disabled={String(disabled)}>{children}</div>,
}))
vi.mock('@/components/visitor/home/SitePreviewBridge', () => ({ default: () => <div data-testid="bridge" /> }))
vi.mock('@/components/visitor/site/editor/SiteEditorGate', () => ({ default: () => <div data-testid="gate" /> }))
vi.mock('@/components/visitor/skeletons/sections', () => ({ SectionSkeleton: ({ type }: any) => <div data-testid={`skeleton-${type}`} /> }))
vi.mock('@/components/visitor/site/code/CodeSectionSkeleton', () => ({ default: () => <div data-testid="code-skeleton" /> }))

import HomeSections, { sectionNodes } from '@/components/visitor/home/HomeSections'
import SectionBoundary from '@/components/visitor/home/SectionBoundary'

const sec = (id: string, type: string, side?: string) => ({ id, type, config: side ? { layout: { side } } : {} }) as any
const data = {} as any

describe('HomeSections', () => {
  it('renders sections in order, revealing all but the first two and the hero types', () => {
    const sections = [sec('h', 'hero'), sec('a', 'category_grid'), sec('b', 'about'), sec('c', 'blog_teaser')]
    render(<HomeSections sections={sections} data={data} portal="storefront" />)
    expect(screen.getByTestId('section-h').dataset.portal).toBe('storefront')
    // hero is never wrapped; a (index 1) is disabled; b, c are not disabled.
    const reveals = screen.getAllByTestId('reveal')
    expect(reveals.map(r => r.dataset.disabled)).toEqual(['true', 'false', 'false'])
    expect(screen.queryByTestId('bridge')).toBeNull()
  })

  it('pairs a left and right section into one two-column row', () => {
    const { container } = render(<HomeSections sections={[sec('l', 'about', 'left'), sec('r', 'blog_teaser', 'right')]} data={data} />)
    expect(container.querySelector('.lg\\:grid-cols-2')!.children).toHaveLength(2)
  })

  it('keeps an unpaired half section on its own full row', () => {
    const { container } = render(<HomeSections sections={[sec('l', 'about', 'left'), sec('x', 'blog_teaser')]} data={data} />)
    expect(container.querySelector('.lg\\:grid-cols-2')).toBeNull()
  })

  it('numbers product rows in sequence', () => {
    render(<HomeSections sections={[sec('p1', 'product_row'), sec('p2', 'product_row')]} data={data} />)
    expect(screen.getByTestId('section-p1').dataset.row).toBe('0')
    expect(screen.getByTestId('section-p2').dataset.row).toBe('1')
  })

  it('makes each block selectable on the Site Builder canvas', () => {
    const { container } = render(<HomeSections selectable sections={[sec('a', 'about'), sec('b', 'hero')]} data={data} />)
    expect(screen.getByTestId('bridge')).toBeInTheDocument()
    expect(screen.getByTestId('gate')).toBeInTheDocument()
    expect(container.querySelector('[data-block-id="a"]')).toBeInTheDocument()
    expect(container.querySelector('[data-block-id="b"]')).toBeInTheDocument()
    expect(screen.getByTestId('section-a').dataset.preview).toBe('true')
    expect(screen.getByTestId('reveal').dataset.disabled).toBe('true')
  })

  it('renders nothing for no sections', () => {
    const { container } = render(<HomeSections sections={[]} data={data} />)
    expect(container).toBeEmptyDOMElement()
  })
})

describe('HomeSections loading on scroll', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('draws a placeholder for each section past the first rows and loads none of them up front', () => {
    // Never near the viewport.
    vi.stubGlobal('IntersectionObserver', class { observe() {} disconnect() {} unobserve() {} })
    const load = vi.fn()
    const loadSections = vi.fn()
    const code = { id: 'c', type: 'code_section', config: { compiled: {} } } as any
    const { container } = render(<HomeSections sections={[sec('a', 'about'), code]} load={load} loadSections={loadSections} eager={0} />)
    expect([...container.querySelectorAll('[data-lazy-section]')].map(e => e.getAttribute('data-lazy-section'))).toEqual(['a', 'c'])
    expect(screen.getByTestId('skeleton-about')).toBeInTheDocument()
    expect(screen.getByTestId('code-skeleton')).toBeInTheDocument()
    expect(load).not.toHaveBeenCalled()
    expect(loadSections).not.toHaveBeenCalled()
  })
})

describe('sectionNodes', () => {
  it("draws only the page's own sections the browser names, each with its product row number", () => {
    const sections = [sec('p1', 'product_row'), sec('a', 'about'), sec('p2', 'product_row')]
    const load = vi.fn(() => Promise.resolve(data))
    const out = sectionNodes(['p2', 'nope', 7, 'a'], { sections, load, portal: 'business' }) as Record<string, any>
    expect(Object.keys(out)).toEqual(['a', 'p2'])
    expect(out.p2.props).toMatchObject({ rowIndex: 1, portal: 'business', preview: false })
    expect(load.mock.calls.map(c => (c as any)[0][0].id)).toEqual(['a', 'p2'])
  })

  it('draws nothing for ids that are not a list, and at most 12 a call', () => {
    const sections = Array.from({ length: 20 }, (_, i) => sec(`s${i}`, 'about'))
    const load = vi.fn(() => Promise.resolve(data))
    expect(sectionNodes('s1', { sections, load })).toEqual({})
    expect(Object.keys(sectionNodes(sections.map(s => s.id), { sections, load }))).toHaveLength(12)
  })
})

describe('SectionBoundary', () => {
  it('draws a section that renders, and nothing for one that throws', () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const Boom = () => {
      throw new Error('boom')
    }
    render(
      <>
        <SectionBoundary type="about">
          <p>fine</p>
        </SectionBoundary>
        <SectionBoundary type="testimonials">
          <Boom />
        </SectionBoundary>
      </>
    )
    expect(screen.getByText('fine')).toBeInTheDocument()
    expect(console.error).toHaveBeenCalledWith('[home] section failed', 'testimonials', expect.any(Error))
  })
})
