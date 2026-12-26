import type { ComponentType } from 'react'
import ChannelFilesPanel from './ChannelFilesPanel'
import ListingStatePanel from './ListingStatePanel'

// Panels a channel brings to its console beside the shared ones. A lane adds its channel's entry here (JioMart: its
// portal files and listing state); MarketplaceConsole places them without naming the channel.
export interface ChannelPanels {
  /** The 'import' tab: the marketplace's own files, in place of AJIO's report import. */
  files?: ComponentType<{ channel: string }>
  /** Above the listings. */
  listings?: ComponentType<{ channel: string }>
}

export const CHANNEL_PANELS: Record<string, ChannelPanels> = {
  jiomart: { files: ChannelFilesPanel, listings: ListingStatePanel },
}
