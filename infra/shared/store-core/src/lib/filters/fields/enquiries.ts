import { defineFields, type FilterOption } from '@jeffi/list-filters/client'
import { ENQUIRY_SOURCES } from '@/lib/enquiries/sources'

// Filters of the enquiries from IndiaMART, TradeIndia and JustDial (client-safe; the SQL is in ../entities/enquiries.ts).

const opts = (pairs: [string, string][]): FilterOption[] => pairs.map(([value, label]) => ({ value, label }))

export const ENQUIRY_STATUS_OPTIONS = opts([
  ['new', 'New'],
  ['in_work', 'In work'],
  ['quoted', 'Quoted'],
  ['won', 'Won'],
  ['lost', 'Lost'],
  ['spam', 'Spam'],
])

export const ENQUIRY_KIND_OPTIONS = opts([
  ['message', 'Message'],
  ['buy_lead', 'Buy lead'],
  ['call', 'Phone call'],
  ['catalogue', 'Catalogue view'],
  ['whatsapp', 'WhatsApp'],
])

export const ENQUIRY_FIELDS = defineFields({
  source: { label: 'Source', type: 'multi-select', options: ENQUIRY_SOURCES.map(s => ({ value: s.id, label: s.name })), quick: true, section: 'Enquiry' },
  status: { label: 'Status', type: 'multi-select', options: ENQUIRY_STATUS_OPTIONS, quick: true, section: 'Enquiry' },
  received: { name: ['from', 'to'], label: 'Received on', type: 'date-range', section: 'Enquiry' },
  kind: { label: 'Type', type: 'multi-select', options: ENQUIRY_KIND_OPTIONS, section: 'Enquiry' },
  waiting: { label: 'New for more than a day', type: 'boolean', section: 'Enquiry' },
  changed: { label: 'Status changed on', type: 'date-range', section: 'Enquiry' },
  whose: {
    label: 'Whose',
    type: 'multi-select',
    options: opts([
      ['mine', 'Assigned to me'],
      ['nobody', 'Assigned to nobody'],
    ]),
    section: 'Staff',
  },
  assigned: { label: 'Assigned to', type: 'value-help', placeholder: 'Anyone', noun: 'Enquiries', section: 'Staff' },
  product: { label: 'Product', type: 'value-help', noun: 'Enquiries', section: 'Buyer and product' },
  state: { label: 'State', type: 'value-help', noun: 'Enquiries', section: 'Buyer and product' },
  city: { label: 'City', type: 'value-help', noun: 'Enquiries', section: 'Buyer and product' },
})

export const ENQUIRY_SEARCH = { placeholder: 'Search by buyer, company, phone, email or product...', param: 'search' }
