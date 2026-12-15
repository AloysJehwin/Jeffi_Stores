import { describe, it, expect } from 'vitest'
import { parseYouTubeId, youtubeThumb } from '@/lib/google-ads/video'

describe('parseYouTubeId', () => {
  it('reads the id from the usual YouTube links and bare ids', () => {
    for (const s of [
      'dQw4w9WgXcQ',
      'https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=10s',
      'youtube.com/watch?v=dQw4w9WgXcQ',
      'https://youtu.be/dQw4w9WgXcQ?si=x',
      'https://www.youtube.com/shorts/dQw4w9WgXcQ',
      'https://m.youtube.com/embed/dQw4w9WgXcQ',
    ]) {
      expect(parseYouTubeId(s)).toBe('dQw4w9WgXcQ')
    }
  })

  it('rejects other hosts and malformed ids', () => {
    expect(parseYouTubeId('https://vimeo.com/123')).toBeNull()
    expect(parseYouTubeId('https://evil.example/watch?v=dQw4w9WgXcQ')).toBeNull()
    expect(parseYouTubeId('https://youtube.com/watch?v=short')).toBeNull()
    expect(parseYouTubeId('')).toBeNull()
  })

  it('builds the thumbnail url', () => {
    expect(youtubeThumb('dQw4w9WgXcQ')).toBe('https://i.ytimg.com/vi/dQw4w9WgXcQ/mqdefault.jpg')
  })
})
