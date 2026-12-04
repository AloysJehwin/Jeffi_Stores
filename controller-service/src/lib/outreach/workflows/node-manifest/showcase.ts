import { needContact, type NodeSpec } from './types'

export const SHOWCASE_NODES: Record<string, NodeSpec> = needContact({
  // Showcase
  'showcase.build': {
    label: 'Build Showcase site',
    category: 'showcase',
    description: "Starts the contact's Showcase preview from what is known so far, and waits until it is ready.",
    ports: ['ready', 'failed'],
    fields: [
      { key: 'brief', label: 'Extra brief', kind: 'textarea' },
      { key: 'timeoutMinutes', label: 'Give up after (minutes)', kind: 'minutes', default: 30 },
    ],
    waits: true,
  },
  'showcase.publish': {
    label: 'Publish Showcase site',
    category: 'showcase',
    description: "Takes the contact's Showcase site live and sends the live and claim links on WhatsApp. If the design is still running it goes live when it ends.",
    ports: ['ok', 'error'],
    fields: [],
    waits: true,
    channel: true,
  },
})
