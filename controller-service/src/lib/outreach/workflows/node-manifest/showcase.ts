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
  'showcase.preview': {
    label: 'Get preview link',
    category: 'showcase',
    description: "Starts the contact's Showcase draft when there is none and makes a fresh preview link, for a message node or a call to use.",
    ports: ['ok', 'error'],
    fields: [
      { key: 'businessName', label: 'Business name', kind: 'text', default: '{{input.business_name}}', help: 'Used only when the draft is new.' },
      { key: 'language', label: 'Language', kind: 'text', help: 'e.g. {{input.language}}; empty: English.' },
    ],
    outputs: [
      { key: 'previewUrl', help: 'The preview link.' },
      { key: 'siteId', help: 'The Showcase site.' },
    ],
  },
  'showcase.change': {
    label: 'Change Showcase site',
    category: 'showcase',
    description: "Applies a change to the contact's Showcase site. Before the full design is done, the change goes into it.",
    ports: ['done', 'failed'],
    fields: [{ key: 'instruction', label: 'Change', kind: 'textarea', required: true, help: 'What to change, in plain words, e.g. {{nodes.on_change.data.changes}}.' }],
    outputs: [
      { key: 'ok', help: 'True when the change was taken.' },
      { key: 'summary', help: 'What was done, in one line.' },
    ],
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
