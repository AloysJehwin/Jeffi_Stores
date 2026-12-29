import type { ComponentType } from 'react'
import ChannelFilesPanel from './ChannelFilesPanel'
import { EbayCancel, EbayLimit, EbayListingPrices, EbayRefunds } from './EbayPanels'
import ListingStatePanel from './ListingStatePanel'

// Panels a channel brings to its console beside the shared ones. A lane adds its channel's entry here (JioMart: its
// portal files and listing state); MarketplaceConsole places them without naming the channel.
export interface ChannelPanels {
  /** The 'import' tab: the marketplace's own files, in place of AJIO's report import. */
  files?: ComponentType<{ channel: string }>
  /** Above the listings. */
  listings?: ComponentType<{ channel: string }>
  /** Above the shared orders, returns, and on the overview. */
  orders?: ComponentType<{ channel: string }>
  returns?: ComponentType<{ channel: string }>
  overview?: ComponentType<{ channel: string }>
}

export const CHANNEL_PANELS: Record<string, ChannelPanels> = {
  jiomart: { files: ChannelFilesPanel, listings: ListingStatePanel },
  ebay: { listings: EbayListingPrices, orders: EbayCancel, returns: EbayRefunds, overview: EbayLimit },
}
