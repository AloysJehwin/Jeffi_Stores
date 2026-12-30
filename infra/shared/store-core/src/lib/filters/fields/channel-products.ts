import type { FilterField } from '@jeffi/list-filters/client'
import { PRODUCT_STATES, isProductChannel, productChannel, type ProductChannel, type ProductState } from '@/lib/channels/product-channels'

// The products of a sales channel (client-safe): the channel's own two filters, in front of the product list's
// (./products.ts). The SQL is in ../entities/channel-products.ts. And every channel's on / not on for the product list
// itself, with its SQL in ../entities/products.ts.

export const channelProductsKey = (channel: ProductChannel) => `${channel}.products`

/** The channel of such a list's key; null for any other list. */
export function channelOfList(key: string): ProductChannel | null {
  const channel = key.replace(/\.products$/, '')
  return channel !== key && isProductChannel(channel) ? channel : null
}

const STATE_LABELS: Record<ProductState, string> = {
  live: 'Live',
  sent: 'Sent',
  problem: 'Problem',
  not_sent: 'Not sent yet',
  blocked: "Can't be sent",
}

const ON_OR_NOT = [
  { value: 'true', label: 'Listed' },
  { value: 'false', label: 'Not listed' },
]

export const onChannelParam = (channel: ProductChannel) => `on_${channel}`

/** On or not on each of these channels. */
export const salesChannelFields = (channels: ProductChannel[]): FilterField[] =>
  channels.map(c => ({ name: onChannelParam(c), label: `On ${productChannel(c).name}`, type: 'toggle', section: 'Sales channels', options: ON_OR_NOT }))

export function channelProductFields(channel: ProductChannel): FilterField[] {
  const { name, silent } = productChannel(channel)
  const listed: FilterField = { name: 'listed', label: `On ${name}`, type: 'toggle', quick: true, section: name, options: ON_OR_NOT }
  const state: FilterField = {
    name: 'state',
    label: 'State',
    type: 'multi-select',
    quick: true,
    section: name,
    options: PRODUCT_STATES.map(value => ({ value, label: STATE_LABELS[value] })),
  }
  return silent ? [listed] : [listed, state]
}
