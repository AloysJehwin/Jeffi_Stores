import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'

const apiMock = vi.fn()
vi.mock('@/components/admin/kit/core', async orig => ({ ...(await orig<object>()), api: (...a: unknown[]) => apiMock(...a) }))

import { YouTubeVideoPicker } from '@/components/admin/google-ads/YouTubeVideoPicker'

const VIDEOS = {
  connected: true,
  channel: 'Jeffi Commerce',
  videos: [
    { id: 'aaaaaaaaaaa', title: 'Launch film', thumbnail: null, publishedAt: null, privacy: 'public' },
    { id: 'bbbbbbbbbbb', title: 'Draft cut', thumbnail: null, publishedAt: null, privacy: 'private' },
  ],
}

beforeEach(() => apiMock.mockReset())
afterEach(cleanup)

describe('YouTubeVideoPicker', () => {
  it('ticks channel uploads and keeps private ones out', async () => {
    apiMock.mockResolvedValue({ ok: true, data: VIDEOS })
    const onChange = vi.fn()
    render(<YouTubeVideoPicker endpoint="/api/x/youtube-videos" value={[]} onChange={onChange} />)
    await waitFor(() => expect(screen.getByTitle('Launch film')).toBeTruthy())
    expect(apiMock).toHaveBeenCalledWith('/api/x/youtube-videos')
    expect((screen.getByTitle('Draft cut') as HTMLButtonElement).disabled).toBe(true)
    fireEvent.click(screen.getByTitle('Launch film'))
    expect(onChange).toHaveBeenCalledWith(['aaaaaaaaaaa'])
  })

  it('adds a pasted link and refuses one that is not YouTube', async () => {
    apiMock.mockResolvedValue({ ok: true, data: { connected: false, channel: null, videos: [] } })
    const onChange = vi.fn()
    render(<YouTubeVideoPicker endpoint="/v" value={[]} onChange={onChange} />)
    const input = screen.getByRole('textbox')
    fireEvent.change(input, { target: { value: 'https://vimeo.com/1' } })
    fireEvent.keyDown(input, { key: 'Enter' })
    expect(onChange).not.toHaveBeenCalled()
    fireEvent.change(input, { target: { value: 'https://youtu.be/ccccccccccc' } })
    fireEvent.keyDown(input, { key: 'Enter' })
    expect(onChange).toHaveBeenCalledWith(['ccccccccccc'])
  })

  it('unticks a picked video', async () => {
    apiMock.mockResolvedValue({ ok: true, data: VIDEOS })
    const onChange = vi.fn()
    render(<YouTubeVideoPicker endpoint="/v" value={['aaaaaaaaaaa']} onChange={onChange} />)
    const tile = () => screen.getAllByTitle('Launch film').find(el => el.hasAttribute('aria-pressed'))!
    await waitFor(() => expect(tile().getAttribute('aria-pressed')).toBe('true'))
    fireEvent.click(tile())
    expect(onChange).toHaveBeenCalledWith([])
  })
})
