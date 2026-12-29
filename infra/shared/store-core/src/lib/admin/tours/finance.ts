import type { AdminTour } from './types'

export const financialTour: AdminTour = {
  id: 'financial',
  match: '/admin/financial',
  version: 1,
  scope: 'financial:read',
  steps: [
    { title: 'financial.1.title', body: 'financial.1.body' },
    { target: 'financial.tabs', title: 'financial.2.title', body: 'financial.2.body', placement: 'bottom' },
    { target: 'financial.content', title: 'financial.3.title', body: 'financial.3.body', placement: 'top' },
  ],
}

export const paymentConfirmationsTour: AdminTour = {
  id: 'paymentConfirmations',
  match: '/admin/financial/upi',
  version: 1,
  scope: 'financial:read',
  steps: [
    { title: 'paymentConfirmations.1.title', body: 'paymentConfirmations.1.body' },
    { target: 'upi.tabs', title: 'paymentConfirmations.2.title', body: 'paymentConfirmations.2.body', placement: 'bottom' },
    { target: 'upi.filter', title: 'paymentConfirmations.3.title', body: 'paymentConfirmations.3.body', placement: 'bottom' },
    { target: 'upi.table', title: 'paymentConfirmations.4.title', body: 'paymentConfirmations.4.body', placement: 'top' },
  ],
}

export const invoicesTour: AdminTour = {
  id: 'invoices',
  match: '/admin/invoices',
  version: 1,
  scope: 'invoices:read',
  steps: [
    { title: 'invoices.1.title', body: 'invoices.1.body' },
    { target: 'invoices.tabs', title: 'invoices.2.title', body: 'invoices.2.body', placement: 'bottom' },
    { target: 'invoices.filters', title: 'invoices.3.title', body: 'invoices.3.body', placement: 'bottom' },
    { target: 'invoices.table', title: 'invoices.4.title', body: 'invoices.4.body', placement: 'top', mobile: false },
    { target: 'invoices.new', title: 'invoices.5.title', body: 'invoices.5.body', placement: 'bottom' },
  ],
}

export const quotationsTour: AdminTour = {
  id: 'quotations',
  match: '/admin/quotations',
  version: 1,
  scope: 'quotations:read',
  steps: [
    { title: 'quotations.1.title', body: 'quotations.1.body' },
    { target: 'quotations.tabs', title: 'quotations.2.title', body: 'quotations.2.body', placement: 'bottom' },
    { target: 'quotations.filters', title: 'quotations.3.title', body: 'quotations.3.body', placement: 'bottom' },
    { target: 'quotations.table', title: 'quotations.4.title', body: 'quotations.4.body', placement: 'top', mobile: false },
    { target: 'quotations.new', title: 'quotations.5.title', body: 'quotations.5.body', placement: 'bottom' },
  ],
}

export const cashSaleTour: AdminTour = {
  id: 'cashSale',
  match: '/admin/cash-sale',
  version: 1,
  scope: 'invoices:read',
  steps: [
    { title: 'cashSale.1.title', body: 'cashSale.1.body' },
    { target: 'cashSale.table', title: 'cashSale.2.title', body: 'cashSale.2.body', placement: 'top' },
    { target: 'cashSale.new', title: 'cashSale.3.title', body: 'cashSale.3.body', placement: 'bottom' },
    { target: 'cashSale.items', title: 'cashSale.4.title', body: 'cashSale.4.body', placement: 'top' },
    { target: 'cashSale.payment', title: 'cashSale.5.title', body: 'cashSale.5.body', placement: 'top' },
    { target: 'cashSale.complete', title: 'cashSale.6.title', body: 'cashSale.6.body', placement: 'top' },
  ],
}

export const gstTour: AdminTour = {
  id: 'gst',
  match: '/admin/gst',
  version: 1,
  scope: 'gst:read',
  steps: [
    { title: 'gst.1.title', body: 'gst.1.body' },
    { target: 'gst.periods', title: 'gst.2.title', body: 'gst.2.body', placement: 'bottom' },
    { target: 'gst.summary', title: 'gst.3.title', body: 'gst.3.body', placement: 'bottom' },
    { target: 'gst.tabs', title: 'gst.4.title', body: 'gst.4.body', placement: 'bottom' },
    { target: 'gst.export', title: 'gst.5.title', body: 'gst.5.body', placement: 'bottom', mobile: false },
  ],
}
