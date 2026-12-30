import type { AdminTour } from './types'

export const supportTour: AdminTour = {
  id: 'support', match: '/admin/support', version: 1, scope: 'customers:read',
  steps: [
    { title: 'support.1.title', body: 'support.1.body' },
    { target: 'support.search', title: 'support.2.title', body: 'support.2.body', placement: 'right' },
    { target: 'support.filters', title: 'support.3.title', body: 'support.3.body', placement: 'right' },
    { target: 'support.list', title: 'support.4.title', body: 'support.4.body', placement: 'right' },
    { target: 'support.reply', title: 'support.5.title', body: 'support.5.body', placement: 'top' },
    { target: 'support.newChat', title: 'support.6.title', body: 'support.6.body', placement: 'left' },
  ],
}

export const whatsappTour: AdminTour = {
  id: 'whatsapp', match: '/admin/whatsapp', version: 1, scope: 'whatsapp:read',
  steps: [
    { title: 'whatsapp.1.title', body: 'whatsapp.1.body' },
    { target: 'whatsapp.choices', title: 'whatsapp.2.title', body: 'whatsapp.2.body', placement: 'bottom' },
    { target: 'whatsapp.link', title: 'whatsapp.3.title', body: 'whatsapp.3.body', placement: 'top' },
    { target: 'whatsapp.header', title: 'whatsapp.4.title', body: 'whatsapp.4.body', placement: 'bottom' },
    { target: 'whatsapp.chats', title: 'whatsapp.5.title', body: 'whatsapp.5.body', placement: 'right' },
    { target: 'whatsapp.newChat', title: 'whatsapp.6.title', body: 'whatsapp.6.body', placement: 'left' },
  ],
}
