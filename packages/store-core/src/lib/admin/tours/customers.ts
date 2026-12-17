import type { AdminTour } from './types'

export const customersTour: AdminTour = {
  id: 'customers', match: '/admin/customers', version: 1, scope: 'customers:read',
  steps: [
    { title: 'customers.1.title', body: 'customers.1.body' },
    { target: 'customers.tabs', title: 'customers.2.title', body: 'customers.2.body', placement: 'bottom' },
    { target: 'customers.overview', title: 'customers.3.title', body: 'customers.3.body', placement: 'top' },
    { target: 'customers.filters', title: 'customers.4.title', body: 'customers.4.body', placement: 'bottom' },
    { target: 'customers.table', title: 'customers.5.title', body: 'customers.5.body', placement: 'top' },
  ],
}

export const customerDetailTour: AdminTour = {
  id: 'customerDetail', match: /^\/admin\/customers\/[^/]+\/view$/, version: 1, scope: 'customers:read',
  steps: [
    { title: 'customerDetail.1.title', body: 'customerDetail.1.body' },
    { target: 'customerDetail.engagement', title: 'customerDetail.2.title', body: 'customerDetail.2.body', placement: 'left' },
    { target: 'customerDetail.conversations', title: 'customerDetail.3.title', body: 'customerDetail.3.body', placement: 'top' },
    { target: 'customerDetail.orders', title: 'customerDetail.4.title', body: 'customerDetail.4.body', placement: 'top' },
    { target: 'customerDetail.notes', title: 'customerDetail.5.title', body: 'customerDetail.5.body', placement: 'left' },
    { target: 'customerDetail.actions', title: 'customerDetail.6.title', body: 'customerDetail.6.body', placement: 'left' },
  ],
}

export const crmTour: AdminTour = {
  id: 'crm', match: '/admin/crm', version: 1, scope: 'crm:read',
  steps: [
    { title: 'crm.1.title', body: 'crm.1.body' },
    { target: 'crm.period', title: 'crm.2.title', body: 'crm.2.body', placement: 'bottom' },
    { target: 'crm.kpis', title: 'crm.3.title', body: 'crm.3.body', placement: 'bottom' },
    { target: 'crm.value', title: 'crm.4.title', body: 'crm.4.body', placement: 'top' },
    { target: 'crm.segments', title: 'crm.5.title', body: 'crm.5.body', placement: 'top' },
    { target: 'crm.actNow', title: 'crm.6.title', body: 'crm.6.body', placement: 'top' },
  ],
}

export const tasksTour: AdminTour = {
  id: 'tasks', match: '/admin/tasks', version: 1, scope: 'tasks:read',
  steps: [
    { title: 'tasks.1.title', body: 'tasks.1.body' },
    { target: 'tasks.tabs', title: 'tasks.2.title', body: 'tasks.2.body', placement: 'bottom' },
    { target: 'tasks.overview', title: 'tasks.3.title', body: 'tasks.3.body', placement: 'top' },
    { target: 'tasks.filters', title: 'tasks.4.title', body: 'tasks.4.body', placement: 'bottom' },
    { target: 'tasks.list', title: 'tasks.5.title', body: 'tasks.5.body', placement: 'top' },
  ],
}

export const reviewsTour: AdminTour = {
  id: 'reviews', match: '/admin/reviews', version: 1, scope: 'reviews:read',
  steps: [
    { title: 'reviews.1.title', body: 'reviews.1.body' },
    { target: 'reviews.tabs', title: 'reviews.2.title', body: 'reviews.2.body', placement: 'bottom' },
    { target: 'reviews.overview', title: 'reviews.3.title', body: 'reviews.3.body', placement: 'top' },
    { target: 'reviews.filters', title: 'reviews.4.title', body: 'reviews.4.body', placement: 'bottom' },
    { target: 'reviews.list', title: 'reviews.5.title', body: 'reviews.5.body', placement: 'top' },
  ],
}

export const businessCustomersTour: AdminTour = {
  id: 'businessCustomers', match: '/admin/business/customers', version: 1, scope: 'business_customers:read',
  steps: [
    { title: 'businessCustomers.1.title', body: 'businessCustomers.1.body' },
    { target: 'businessCustomers.tabs', title: 'businessCustomers.2.title', body: 'businessCustomers.2.body', placement: 'bottom' },
    { target: 'businessCustomers.overview', title: 'businessCustomers.3.title', body: 'businessCustomers.3.body', placement: 'top' },
    { target: 'businessCustomers.cards', title: 'businessCustomers.4.title', body: 'businessCustomers.4.body', placement: 'bottom' },
    { target: 'businessCustomers.filters', title: 'businessCustomers.5.title', body: 'businessCustomers.5.body', placement: 'bottom' },
    { target: 'businessCustomers.table', title: 'businessCustomers.6.title', body: 'businessCustomers.6.body', placement: 'top' },
  ],
}

export const businessRfqsTour: AdminTour = {
  id: 'businessRfqs', match: '/admin/business/rfqs', version: 1, scope: 'business_rfqs:read',
  steps: [
    { title: 'businessRfqs.1.title', body: 'businessRfqs.1.body' },
    { target: 'businessRfqs.tabs', title: 'businessRfqs.2.title', body: 'businessRfqs.2.body', placement: 'bottom' },
    { target: 'businessRfqs.overview', title: 'businessRfqs.3.title', body: 'businessRfqs.3.body', placement: 'top' },
    { target: 'businessRfqs.stats', title: 'businessRfqs.4.title', body: 'businessRfqs.4.body', placement: 'bottom' },
    { target: 'businessRfqs.filters', title: 'businessRfqs.5.title', body: 'businessRfqs.5.body', placement: 'bottom' },
    { target: 'businessRfqs.table', title: 'businessRfqs.6.title', body: 'businessRfqs.6.body', placement: 'top' },
  ],
}
