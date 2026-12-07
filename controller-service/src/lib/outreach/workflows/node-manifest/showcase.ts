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
  // The build as steps (docs/plans/WORKFLOW_BUILDER_NODES.md §7), grouped by the "Showcase site" builder. Each reads the contact
  // (and the previous step's output) and saves its result on it, so one can run again alone.
  'showcase.facts': {
    label: 'Business facts',
    category: 'showcase',
    description: "Starts the Showcase draft and saves what is known about the business (details you give, else the contact's): the brief and the listing numbers. Does not start the design.",
    ports: ['ok', 'failed'],
    fields: [
      { key: 'businessName', label: 'Business name', kind: 'text', default: '{{input.business_name}}' },
      { key: 'whatTheyDo', label: 'What they do', kind: 'text', default: '{{input.category}}' },
      { key: 'city', label: 'City', kind: 'text', default: '{{input.city}}' },
      { key: 'address', label: 'Address', kind: 'text' },
      { key: 'hours', label: 'Hours', kind: 'text' },
      { key: 'highlights', label: 'Highlights', kind: 'textarea', help: 'One per line.' },
      { key: 'language', label: 'Language', kind: 'text', help: 'e.g. {{input.language}}; empty: English.' },
    ],
    outputs: [
      { key: 'siteId', help: 'The Showcase site.' },
      { key: 'kind', help: 'The short kind of business.' },
      { key: 'ready', help: 'True when the brief says what the business does, which the design needs.', type: 'boolean' },
      { key: 'missing', help: 'What the brief still lacks.', type: 'array' },
    ],
  },
  'showcase.copy': {
    label: 'Write copy',
    category: 'showcase',
    description: "Writes the site's tagline, story, services and numbers from the saved brief. Needs the draft (Business facts).",
    ports: ['ok', 'failed'],
    fields: [
      { key: 'whatTheyDo', label: 'What they do', kind: 'text', default: '{{json.kind}}', help: "Empty: the contact's category." },
      { key: 'language', label: 'Language', kind: 'text', default: '{{json.language}}', help: 'Empty: as saved in the brief.' },
    ],
    outputs: [
      { key: 'siteId', help: 'The Showcase site.' },
      { key: 'tagline', help: 'The site tagline.' },
      { key: 'services', help: 'How many services are listed.', type: 'number' },
    ],
  },
  'showcase.pictures': {
    label: 'Find pictures',
    category: 'showcase',
    description: 'Finds photos for the site (stock first, then made ones for the gaps). No pictures never stops the link: the step goes on with a warning.',
    ports: ['ok', 'failed'],
    fields: [],
    outputs: [
      { key: 'siteId', help: 'The Showcase site.' },
      { key: 'pictures', help: 'How many pictures the site has.', type: 'number' },
      { key: 'warning', help: "'no_pictures' when the site has none." },
    ],
  },
  'showcase.compose': {
    label: 'Compose site',
    category: 'showcase',
    description: 'Plans the sections and designs the page, and waits until it is ready. If the design cannot finish, the ready-made sketch goes on as the site.',
    ports: ['ok', 'failed'],
    fields: [
      { key: 'style', label: 'Look', kind: 'text', help: 'A look to aim for, e.g. luxury, bold or warm. Empty: chosen from the kind of business.' },
      { key: 'timeoutMinutes', label: 'Give up after (minutes)', kind: 'minutes', default: 30 },
    ],
    waits: true,
    outputs: [
      { key: 'siteId', help: 'The Showcase site.' },
      { key: 'design', help: "'design' for the finished design, 'sketch' for the ready-made one." },
      { key: 'warning', help: 'Why the sketch went out instead, or no_pictures.' },
    ],
  },
  'showcase.qa': {
    label: 'Design QA',
    category: 'showcase',
    description: 'Checks the built page with no AI (empty blocks, pale text, headings) and fixes what is safe. Findings never stop the link.',
    ports: ['ok', 'failed'],
    fields: [],
    outputs: [
      { key: 'checked', help: 'False when there was no built page to check.', type: 'boolean' },
      { key: 'found', help: 'How many problems were found.', type: 'number' },
      { key: 'fixed', help: 'How many were fixed.', type: 'number' },
    ],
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
