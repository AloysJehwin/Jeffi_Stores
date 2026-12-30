import { authFor } from '@/lib/social/accounts'
import { listChannelVideos } from '@/lib/social/providers/youtube'
import type { ChannelVideos } from './video'

// Videos for Demand Gen video ads, from the YouTube channel connected on Social (store, flagship or ecom).

export async function videosForAds(socialOwner: string | null): Promise<ChannelVideos> {
  const auth = await authFor(socialOwner, 'youtube').catch(() => null)
  if (!auth) return { connected: false, channel: null, videos: [] }
  try {
    return { connected: true, channel: auth.targetName ?? null, videos: await listChannelVideos(auth) }
  } catch (e) {
    return { connected: true, channel: auth.targetName ?? null, videos: [], error: e instanceof Error ? e.message : 'Could not read the channel' }
  }
}
