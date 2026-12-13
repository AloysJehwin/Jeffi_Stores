import { defineFields, type FilterOption } from '@jeffi/list-filters/client'

// Courier pickup requests (client-safe; the SQL is in ../entities/pickups.ts).

const opts = (pairs: [string, string][]): FilterOption[] => pairs.map(([value, label]) => ({ value, label }))

export const PICKUP_FIELDS = defineFields({
  status: {
    label: 'Pickup status',
    type: 'multi-select',
    quick: true,
    section: 'Pickup',
    options: opts([
      ['pending', 'Pending'],
      ['picked_up', 'Picked up'],
      ['rescheduled', 'Rescheduled'],
      ['failed', 'Failed'],
      ['cancelled', 'Cancelled'],
    ]),
  },
  pickup_date: { name: ['from', 'to'], label: 'Pickup date', type: 'date-range', section: 'Pickup' },
  requested: { label: 'Requested on', type: 'date-range', section: 'Pickup' },
  slot: { label: 'Time slot', type: 'value-help', section: 'Pickup' },
  warehouse: { label: 'Warehouse', type: 'value-help', section: 'Where', noun: 'Pickups' },
  provider: { label: 'Courier', type: 'value-help', section: 'Where' },
  packages: { label: 'Packages', type: 'range', section: 'Shipments' },
  awbs: { label: 'Shipments (AWBs)', type: 'range', section: 'Shipments' },
  awb: { label: 'AWB number', type: 'text', placeholder: 'Any AWB in the pickup', section: 'Shipments' },
})

export const PICKUP_SEARCH = { placeholder: 'Search pickup ID or AWB…', param: 'search' }
