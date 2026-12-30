import type { MarketplaceCreds } from '@/lib/integrations/resolve'

// A channel kit's optional settings hooks, kept apart from the registry so code that only needs these doesn't load
// every adapter (and a test that stubs the registry simply has none).

type Creds = Pick<MarketplaceCreds, 'mode' | 'fields'> & Partial<MarketplaceCreds>

export interface KitExtras {
  /** Fills in what the channel keeps beside the typed fields, before saved settings are checked and stored. */
  prepare?: <C extends Creds>(creds: C) => C
  /** Values the settings page shows beside the fields (never a secret): addresses or tokens the owner gives the marketplace. */
  shown?: (creds: Creds | null) => Record<string, string>
}

const EXTRAS = new Map<string, KitExtras>()

export function setKitExtras(channel: string, extras: KitExtras): void {
  if (extras.prepare || extras.shown) EXTRAS.set(channel, { prepare: extras.prepare, shown: extras.shown })
}

export const kitExtras = (channel: string): KitExtras | null => EXTRAS.get(channel) ?? null
