import { readSetting } from '@/lib/google-ads/notify'

// How our inventory becomes the number a sales channel gets.

export function desiredQuantity(available: number | null, reserved: number, buffer: number, sellable = true): number {
  if (!sellable || available == null || !Number.isFinite(available)) return 0
  return Math.max(0, Math.floor(available) - reserved - buffer)
}

export const stockBufferKey = (channel: string) => `${channel}_stock_buffer`

/** Units held back from a channel. */
export async function stockBuffer(channel: string): Promise<number> {
  return Math.max(0, Math.min(1000, Math.round(Number((await readSetting(stockBufferKey(channel))) ?? 0)) || 0))
}
