import { saveAs } from './shared'
import type { NodeSpec } from './types'

const PRIORITY_OPTIONS = [
  { value: 'low', label: 'Low' },
  { value: 'medium', label: 'Medium' },
  { value: 'high', label: 'High' },
  { value: 'urgent', label: 'Urgent' },
] as const

export const STORE_NODES: Record<string, NodeSpec> = {
  // Store
  'store.order': {
    label: 'Look up order',
    category: 'store',
    description: 'Reads an order’s status by number. The order must belong to the contact’s phone.',
    ports: ['found', 'not_found'],
    outputs: [
      { key: 'found', type: 'boolean', help: 'Whether the order was found.' },
      { key: '<field>', type: 'any', help: 'The order fields (number, status, total) when found.' },
    ],
    fields: [{ key: 'order', label: 'Order number', kind: 'text', required: true, default: '{{trigger.data.order}}' }],
  },
  'store.payment_link': {
    label: 'Send payment link',
    category: 'store',
    description: 'Texts the customer a secure payment link for their unpaid order. The same checks, limits and test mode as the Send payment link tool.',
    ports: ['ok', 'error'],
    fields: [],
    channel: true,
  },
  'store.review_request': {
    label: 'Ask for a review',
    category: 'store',
    description: 'Sends the customer a personal link to review a product from their delivered order, on WhatsApp.',
    ports: ['ok', 'error'],
    fields: [{ key: 'product', label: 'Product id', kind: 'text', help: 'Empty picks the first product they have not reviewed.' }],
    channel: true,
  },
  'store.track_shipment': {
    label: 'Track shipment',
    category: 'store',
    description: 'Reads the courier status and expected delivery of an order. Only an order that belongs to the contact’s phone.',
    ports: ['ok', 'error'],
    fields: [
      { key: 'order', label: 'Order number', kind: 'text', default: '{{trigger.data.order}}', help: 'Empty uses the run’s own order.' },
      saveAs('Keeps the tracking details as {{vars.<name>}}.'),
    ],
  },
  'store.product_search': {
    label: 'Search products',
    category: 'store',
    description: 'Searches the store catalog. "found" when something matches, "none" when nothing does.',
    ports: ['found', 'none', 'error'],
    fields: [
      { key: 'query', label: 'Search for', kind: 'text', required: true, default: '{{nodes.last_reply.text}}' },
      { key: 'limit', label: 'Up to (products)', kind: 'number', default: 5, help: '1 to 8.' },
      saveAs('Keeps the matches as {{vars.<name>}}.'),
    ],
  },
  'store.product_link': {
    label: 'Send product link',
    category: 'store',
    description: 'Sends the link to a product page on WhatsApp. Only inside the 24-hour window after the contact last wrote.',
    ports: ['ok', 'error'],
    fields: [{ key: 'product', label: 'Product id or slug', kind: 'text', required: true, help: 'From a product search, like {{vars.found.products.0.id}}.' }],
    channel: true,
  },
  'store.checkout_link': {
    label: 'Send checkout link',
    category: 'store',
    description: 'Sends the customer a link back to their cart or checkout, on WhatsApp or SMS.',
    ports: ['ok', 'error'],
    fields: [
      {
        key: 'via',
        label: 'Send on',
        kind: 'select',
        default: 'whatsapp',
        help: 'WhatsApp needs the customer’s consent; SMS uses the cart template.',
        options: [
          { value: 'whatsapp', label: 'WhatsApp' },
          { value: 'sms', label: 'SMS' },
        ],
      },
    ],
    channel: true,
  },
  'store.cod_confirm': {
    label: 'Record COD answer',
    category: 'store',
    description: 'Writes on the order whether the customer confirmed or refused their cash-on-delivery order. It never cancels or ships anything.',
    ports: ['ok', 'error'],
    fields: [
      {
        key: 'confirmed',
        label: 'The customer',
        kind: 'select',
        required: true,
        default: 'yes',
        options: [
          { value: 'yes', label: 'confirmed the order' },
          { value: 'no', label: 'refused the order' },
        ],
      },
      { key: 'note', label: 'Note', kind: 'text', help: 'Their reason in their own words, like {{nodes.last_reply.text}}.' },
    ],
  },
  'support.ticket': {
    label: 'Open support ticket',
    category: 'store',
    description: 'Opens a support ticket for your team with a summary, so a person follows up.',
    ports: ['ok', 'error'],
    fields: [
      { key: 'summary', label: 'Summary', kind: 'textarea', required: true, default: '{{nodes.last_reply.text}}', help: 'What the customer said and needs, so the team can pick it up. An open ticket for the same customer is reused.' },
      { key: 'priority', label: 'Priority', kind: 'select', default: 'medium', options: PRIORITY_OPTIONS },
    ],
  },
}
