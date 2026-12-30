import { KONNECT_ASK_ADDRESS } from '../konnect/client'

// JioMart (Reliance): Reliance's marketplace for outside sellers, India only. Reliance Digital itself takes no
// outside sellers and has no seller interface, so the channel is JioMart. Two ways in, the owner picks one:
// by itself through Fynd Konnect (the store's own Konnect account), or with the portal's files.

export const JIOMART = 'jiomart' as const
export const JIOMART_LABEL = 'JioMart (Reliance)'
/** orderingChannel on Konnect. */
export const JIOMART_KONNECT_CODE = 'JIOMART'
export const JIOMART_ORDER_PREFIX = 'JIO'

export const JIOMART_RELIANCE_DIGITAL_NOTE = 'Reliance Digital itself has no way in for sellers: outside sellers, electronics included, sell on JioMart.'

export const CONNECT_VIA = ['konnect', 'files'] as const
export type JiomartConnectVia = (typeof CONNECT_VIA)[number]

export interface JiomartField {
  key: string
  label: string
  secret?: boolean
  optional?: boolean
  placeholder?: string
  options?: { value: string; label: string }[]
  /** Only asked for this way of connecting. */
  only?: JiomartConnectVia
  /** A must in live: what stands under it while it is empty. */
  askWhenLive?: string
}

export const JIOMART_FIELDS: JiomartField[] = [
  {
    key: 'connect_via',
    label: 'How to connect',
    options: [
      { value: 'konnect', label: 'By itself, through Fynd Konnect' },
      { value: 'files', label: 'With files from the JioMart seller portal' },
    ],
  },
  { key: 'konnect_username', label: 'Konnect user name', only: 'konnect', placeholder: 'Konnect extension › Settings, or the selling location › Show Token' },
  { key: 'konnect_password', label: 'Konnect password', secret: true, only: 'konnect' },
  { key: 'warehouse_ids', label: 'Selling location IDs', only: 'konnect', placeholder: 'Comma-separated; the first gets your stock, the others 0' },
  { key: 'konnect_host', label: 'Konnect address', optional: true, askWhenLive: KONNECT_ASK_ADDRESS, only: 'konnect', placeholder: 'Only if Fynd gave you an address of your own' },
  { key: 'seller_id', label: 'JioMart seller ID', optional: true, only: 'files', placeholder: 'As on the seller portal; nothing is checked with JioMart' },
]

export function connectVia(fields: Record<string, string> | null | undefined): JiomartConnectVia {
  return fields?.connect_via === 'files' ? 'files' : 'konnect'
}

export const locationIds = (fields: Record<string, string> | null | undefined) =>
  (fields?.warehouse_ids ?? '')
    .split(',')
    .map(s => s.trim())
    .filter(Boolean)

/** What is missing before the chosen way can work, in words; empty when nothing. */
export function jiomartFieldProblems(fields: Record<string, string> | null | undefined, live = false): string[] {
  if (connectVia(fields) === 'files') return []
  const out: string[] = []
  if (!fields?.konnect_username?.trim()) out.push('Enter the Konnect user name.')
  if (!fields?.konnect_password?.trim()) out.push('Enter the Konnect password.')
  if (!locationIds(fields).length) out.push('Enter at least one selling location ID from Konnect.')
  if (live && !fields?.konnect_host?.trim()) out.push(KONNECT_ASK_ADDRESS)
  return out
}
