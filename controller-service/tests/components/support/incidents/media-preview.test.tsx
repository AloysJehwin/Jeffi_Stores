import { describe, it, expect, afterEach } from 'vitest'
import { render, cleanup, screen } from '@testing-library/react'
import MediaPreview from '@controller/components/controller/support/incidents/MediaPreview'

afterEach(cleanup)

const show = (p: Partial<Parameters<typeof MediaPreview>[0]>) =>
  render(<MediaPreview url="/files/1" name="file.bin" mime="application/pdf" label="Document" openLabel="Open it" {...p} />)

describe('MediaPreview', () => {
  it('shows a picture that opens in full', () => {
    show({ name: 'shot.png', mime: 'image/png' })
    const link = screen.getByRole('link', { name: 'Open it' })
    expect(link.getAttribute('href')).toBe('/files/1')
    expect(screen.getByRole('img', { name: 'shot.png' }).getAttribute('src')).toBe('/files/1')
  })

  it('plays video and sound in place, with a link and the size', () => {
    const { container, rerender } = show({ name: 'clip.mp4', mime: 'video/mp4', size: 4096 })
    expect(container.querySelector('video')?.getAttribute('src')).toBe('/files/1')
    expect(screen.getByRole('link', { name: 'Open it' }).textContent).toBe('clip.mp4 · 4 KB')
    rerender(<MediaPreview url="/files/2" name={null} mime="audio/ogg" label="Audio" openLabel="Open it" />)
    expect(container.querySelector('audio')?.getAttribute('src')).toBe('/files/2')
    expect(screen.getByRole('link', { name: 'Open it' }).textContent).toBe('Audio')
  })

  it('links other files by name', () => {
    show({ name: 'bill.pdf', size: 3 * 1024 * 1024 })
    expect(screen.getByRole('link', { name: 'Open it' }).textContent).toBe('bill.pdf3.0 MB')
  })

  it('shows a file whose name alone was kept, without a link', () => {
    show({ url: null, name: 'photo.jpg', mime: 'image/jpeg', missing: 'Only its name was kept.' })
    expect(screen.queryByRole('link')).toBeNull()
    expect(screen.queryByRole('img')).toBeNull()
    expect(screen.getByText('photo.jpg')).toBeTruthy()
    expect(screen.getByText('Only its name was kept.')).toBeTruthy()
  })
})
