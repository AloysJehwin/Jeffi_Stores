// YouTube video ids for Demand Gen video ads. Client-safe.

export const YOUTUBE_ID = /^[A-Za-z0-9_-]{11}$/

/** The video id from a YouTube link (watch, youtu.be, shorts, embed, live) or a bare id; null when it is neither. */
export function parseYouTubeId(input: string): string | null {
  const s = input.trim()
  if (YOUTUBE_ID.test(s)) return s
  let u: URL
  try {
    u = new URL(/^https?:\/\//i.test(s) ? s : `https://${s}`)
  } catch {
    return null
  }
  const host = u.hostname.toLowerCase().replace(/^(www\.|m\.|music\.)/, '')
  let id: string | null = null
  if (host === 'youtu.be') id = u.pathname.split('/')[1] ?? null
  else if (host === 'youtube.com' || host === 'youtube-nocookie.com') {
    id = u.searchParams.get('v') ?? u.pathname.match(/^\/(?:shorts|embed|live|v)\/([^/?#]+)/)?.[1] ?? null
  }
  return id && YOUTUBE_ID.test(id) ? id : null
}

export const youtubeThumb = (id: string) => `https://i.ytimg.com/vi/${id}/mqdefault.jpg`
export const youtubeWatchUrl = (id: string) => `https://www.youtube.com/watch?v=${id}`

/** Map our button texts to Google's call-to-action types (video ads take an asset, not free text). */
export const CTA_TYPE: Record<string, string> = {
  'Shop now': 'SHOP_NOW',
  'Learn more': 'LEARN_MORE',
  'Sign up': 'SIGN_UP',
  'Contact us': 'CONTACT_US',
}

export interface ChannelVideo {
  id: string
  title: string
  thumbnail: string | null
  publishedAt: string | null
  /** public, unlisted or private; Google Ads cannot run private videos. */
  privacy: string | null
}

/** What the video-list routes return. */
export interface ChannelVideos {
  connected: boolean
  channel: string | null
  videos: ChannelVideo[]
  error?: string
}
