import { describe, it, expect, vi } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'

vi.mock('@/components/media/MediaItemView', () => ({
  default: ({ m }: any) => <div data-testid="stage">{m.id}</div>,
  MediaThumb: ({ m }: any) => <span>{m.id}</span>,
  KIND_LABEL: { image: 'Image', video: 'Video', document: 'Document', audio: 'Audio' },
}))

import PictureSlides from '@/components/media/PictureSlides'
import ProductMediaGallery from '@/components/media/ProductMediaGallery'

const m = (id: string, kind = 'image', over: Record<string, any> = {}): any => ({ id, kind, url: `/${id}`, caption: null, ...over })

describe('ProductMediaGallery', () => {
  it('shows the first item on the stage and a thumbnail per item', () => {
    render(<ProductMediaGallery items={[m('a'), m('b', 'video')]} />)
    expect(screen.getByTestId('stage')).toHaveTextContent('a')
    expect(screen.getByRole('button', { name: 'Image 1' })).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByRole('button', { name: 'Video 2' })).toHaveAttribute('aria-pressed', 'false')
  })

  it('switches the stage when a thumbnail is clicked and shows that item caption', () => {
    render(<ProductMediaGallery items={[m('a'), m('b', 'video', { caption: 'Unboxing' })]} />)
    fireEvent.click(screen.getByRole('button', { name: 'Video 2' }))
    expect(screen.getByTestId('stage')).toHaveTextContent('b')
    expect(screen.getByText('Unboxing')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Video 2' })).toHaveAttribute('aria-pressed', 'true')
  })

  it('hides the caption for audio and leaves documents out of the stage and strip', () => {
    render(<ProductMediaGallery items={[m('d', 'document'), m('s', 'audio', { caption: 'Sound' })]} />)
    expect(screen.getByTestId('stage')).toHaveTextContent('s')
    expect(screen.queryByText('Sound')).toBeNull()
    expect(screen.queryByRole('button')).toBeNull()
  })

  it('resets to the first item when the set of items changes (variant switch)', () => {
    const { rerender } = render(<ProductMediaGallery items={[m('a'), m('b')]} />)
    fireEvent.click(screen.getByRole('button', { name: 'Image 2' }))
    expect(screen.getByTestId('stage')).toHaveTextContent('b')
    rerender(<ProductMediaGallery items={[m('x'), m('y')]} />)
    expect(screen.getByTestId('stage')).toHaveTextContent('x')
  })

  it('with slides has arrows and a dot for each instead of the strip, going round at both ends', () => {
    render(<ProductMediaGallery slides items={[m('a', 'image', { caption: 'Front' }), m('b', 'video'), m('c')]} />)
    const at = () => screen.getByTestId('stage').textContent
    expect(screen.getAllByRole('button')).toHaveLength(5)
    expect(at()).toBe('a')
    expect(screen.getByText('Front')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Previous image' }))
    expect(at()).toBe('c')
    expect(screen.queryByText('Front')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Next image' }))
    expect(at()).toBe('a')
    fireEvent.click(screen.getByRole('button', { name: 'Video 2' }))
    expect(at()).toBe('b')
    expect(screen.getByRole('button', { name: 'Video 2' })).toHaveAttribute('aria-pressed', 'true')
  })

  it('with slides goes on by a swipe and the arrow keys, which a player keeps for itself', () => {
    render(<ProductMediaGallery slides items={[m('a'), m('b', 'video')]} />)
    const frame = screen.getByRole('group')
    const swipe = (from: number, to: number) => {
      fireEvent.touchStart(frame, { touches: [{ clientX: from }] })
      fireEvent.touchEnd(frame, { changedTouches: [{ clientX: to }] })
    }
    swipe(200, 190)
    expect(screen.getByTestId('stage')).toHaveTextContent('a')
    swipe(200, 100)
    expect(screen.getByTestId('stage')).toHaveTextContent('b')
    swipe(200, 100)
    fireEvent.keyDown(frame, { key: 'ArrowLeft' })
    expect(screen.getByTestId('stage')).toHaveTextContent('b')
    fireEvent.click(screen.getByRole('button', { name: 'Next image' }))
    fireEvent.keyDown(frame, { key: 'ArrowRight' })
    expect(screen.getByTestId('stage')).toHaveTextContent('b')
  })

  it('with slides counts where dots would not fit, and has neither for a single picture', () => {
    const { rerender } = render(<ProductMediaGallery slides items={Array.from({ length: 9 }, (_, i) => m(`p${i}`))} />)
    expect(screen.getByText('1 / 9')).toBeInTheDocument()
    expect(screen.getAllByRole('button')).toHaveLength(2)
    rerender(<ProductMediaGallery slides items={[m('a')]} />)
    expect(screen.queryByRole('button')).toBeNull()
  })

  it('turns the swipe and the keys round where the page runs from right to left', () => {
    render(
      <div style={{ direction: 'rtl' }}>
        <PictureSlides slides={['a', 'b', 'c'].map(k => ({ key: k, label: k, node: <p data-testid="stage">{k}</p> }))} />
      </div>
    )
    const frame = screen.getByRole('group')
    frame.style.direction = 'rtl'
    fireEvent.keyDown(frame, { key: 'ArrowLeft' })
    expect(screen.getByTestId('stage')).toHaveTextContent('b')
    fireEvent.touchStart(frame, { touches: [{ clientX: 100 }] })
    fireEvent.touchEnd(frame, { changedTouches: [{ clientX: 200 }] })
    expect(screen.getByTestId('stage')).toHaveTextContent('c')
  })

  it('renders the empty node when there is nothing to show', () => {
    render(<ProductMediaGallery items={[m('d', 'document')]} emptyNode={<p>No media yet</p>} />)
    expect(screen.getByText('No media yet')).toBeInTheDocument()
  })
})
