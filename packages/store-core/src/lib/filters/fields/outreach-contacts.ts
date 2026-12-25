import { defineFields, type FilterOption } from '@jeffi/list-filters/client'

// controller.<root> › Outreach › Contacts (client-safe; the SQL is in ../entities/outreach-contacts.ts).

export const OUTREACH_CONTACTS_KEY = 'outreach.contacts'

// Mirrors CONTACT_STATUSES / STATUS_LABEL in controller-service/src/lib/outreach/types.ts and outreach/shared.ts.
export const OUTREACH_CONTACT_STATUS_LABEL = {
  new: 'New', queued: 'Queued', calling: 'Calling', no_answer: 'No answer', callback: 'Callback', not_interested: 'Not interested',
  wrong_number: 'Wrong number', opted_out: 'Opted out', interested: 'Interested', building: 'Building', preview_sent: 'Preview sent',
  published: 'Published', claimed: 'Claimed', dnd: 'DND', failed: 'Failed', suppressed: 'Suppressed',
} as const

export const OUTREACH_CONTACT_LANGUAGES = {
  en: 'English', hi: 'Hindi', ta: 'Tamil', te: 'Telugu', kn: 'Kannada', ml: 'Malayalam', mr: 'Marathi', bn: 'Bengali', gu: 'Gujarati',
} as const

export const OUTREACH_CONTACT_DND = { unknown: 'Unchecked', clear: 'Clear', dnd: 'DND' } as const

const options = (m: Record<string, string>): FilterOption[] => Object.entries(m).map(([value, label]) => ({ value, label }))
const YES_NO: FilterOption[] = [{ value: 'true', label: 'Yes' }, { value: 'false', label: 'No' }]

const vh = (label: string, section: string) => ({ label, type: 'value-help', section, placeholder: `Any ${label.toLowerCase()}`, noun: 'Contacts' }) as const

export const OUTREACH_CONTACTS_FIELDS = defineFields({
  status: { label: 'Status', type: 'multi-select', quick: true, section: 'Status', options: options(OUTREACH_CONTACT_STATUS_LABEL) },
  language: { label: 'Language', type: 'multi-select', quick: true, section: 'Status', options: options(OUTREACH_CONTACT_LANGUAGES) },
  list: vh('List', 'Lead'),
  city: vh('City', 'Lead'),
  category: vh('Category', 'Lead'),
  source: vh('Source', 'Lead'),
  created: { name: ['created_from', 'created_to'], label: 'Added', type: 'date-range', section: 'Progress' },
  next_attempt: { name: ['next_attempt_from', 'next_attempt_to'], label: 'Next attempt', type: 'date-range', section: 'Progress' },
  consent: { label: 'WhatsApp consent', type: 'select', section: 'Progress', options: YES_NO },
  has_site: { label: 'Has site', type: 'select', section: 'Progress', options: YES_NO },
  handed_off: { label: 'Handed off', type: 'select', section: 'Progress', options: YES_NO },
  open_question: { label: 'Waiting for our answer', type: 'select', section: 'Progress', options: YES_NO },
  dnd: { label: 'DND status', type: 'multi-select', section: 'Progress', options: options(OUTREACH_CONTACT_DND) },
  attempts: { label: 'Attempts', type: 'range', section: 'Progress' },
})

export const OUTREACH_CONTACTS_SEARCH = { placeholder: 'Search business, owner, city or phone', param: 'q' }
