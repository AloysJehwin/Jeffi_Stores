import { needContact, type NodeSpec } from './types'

export const SHOWCASE_NODES: Record<string, NodeSpec> = needContact({
  // Showcase
  'showcase.build': {
    label: 'Build Showcase site',
    category: 'showcase',
    description: "Starts the Showcase preview from the business details you give (else what is known about the number), and waits until it is ready.",
    ports: ['ready', 'failed'],
    fields: [
      { key: 'businessName', label: 'Business name', kind: 'text', default: '{{input.business_name}}' },
      { key: 'whatTheyDo', label: 'What they do', kind: 'text', default: '{{input.category}}' },
      { key: 'city', label: 'City', kind: 'text', default: '{{input.city}}' },
      { key: 'address', label: 'Address', kind: 'text' },
      { key: 'hours', label: 'Hours', kind: 'text' },
      { key: 'highlights', label: 'Highlights', kind: 'textarea', help: 'One per line.' },
      { key: 'language', label: 'Language', kind: 'text', help: 'e.g. {{input.language}}; empty: English.' },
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
