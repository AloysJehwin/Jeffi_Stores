import type { AdminTour } from './types'

export const inventoryTour: AdminTour = {
  id: 'inventory',
  match: '/admin/inventory',
  version: 1,
  scope: 'inventory:read',
  steps: [
    { title: 'inventory.1.title', body: 'inventory.1.body' },
    { target: 'inventory.tabs', title: 'inventory.2.title', body: 'inventory.2.body', placement: 'bottom' },
    { target: 'inventory.overview', title: 'inventory.3.title', body: 'inventory.3.body', placement: 'top' },
    { target: 'inventory.filters', title: 'inventory.4.title', body: 'inventory.4.body', placement: 'bottom' },
    { target: 'inventory.table', title: 'inventory.5.title', body: 'inventory.5.body', placement: 'top' },
  ],
}

export const suppliersTour: AdminTour = {
  id: 'suppliers',
  match: '/admin/suppliers',
  version: 1,
  scope: 'inventory:read',
  steps: [
    { title: 'suppliers.1.title', body: 'suppliers.1.body' },
    { target: 'suppliers.tabs', title: 'suppliers.2.title', body: 'suppliers.2.body', placement: 'bottom' },
    { target: 'suppliers.overview', title: 'suppliers.3.title', body: 'suppliers.3.body', placement: 'top' },
    { target: 'suppliers.filters', title: 'suppliers.4.title', body: 'suppliers.4.body', placement: 'bottom' },
    { target: 'suppliers.table', title: 'suppliers.5.title', body: 'suppliers.5.body', placement: 'top' },
    { target: 'suppliers.add', title: 'suppliers.6.title', body: 'suppliers.6.body', placement: 'bottom' },
  ],
}

export const purchaseOrdersTour: AdminTour = {
  id: 'purchaseOrders',
  match: '/admin/purchase-orders',
  version: 1,
  scope: 'inventory:read',
  steps: [
    { title: 'purchaseOrders.1.title', body: 'purchaseOrders.1.body' },
    { target: 'purchaseOrders.tabs', title: 'purchaseOrders.2.title', body: 'purchaseOrders.2.body', placement: 'bottom' },
    { target: 'purchaseOrders.overview', title: 'purchaseOrders.3.title', body: 'purchaseOrders.3.body', placement: 'top' },
    { target: 'purchaseOrders.filters', title: 'purchaseOrders.4.title', body: 'purchaseOrders.4.body', placement: 'bottom' },
    { target: 'purchaseOrders.table', title: 'purchaseOrders.5.title', body: 'purchaseOrders.5.body', placement: 'top' },
    { target: 'purchaseOrders.add', title: 'purchaseOrders.6.title', body: 'purchaseOrders.6.body', placement: 'bottom' },
  ],
}

export const shelvingTour: AdminTour = {
  id: 'shelving',
  match: '/admin/shelving',
  version: 1,
  scope: 'shelving:read',
  steps: [
    { title: 'shelving.1.title', body: 'shelving.1.body' },
    { target: 'shelving.tabs', title: 'shelving.2.title', body: 'shelving.2.body', placement: 'bottom' },
    { target: 'shelving.overview', title: 'shelving.3.title', body: 'shelving.3.body', placement: 'top' },
    { target: 'shelving.warehouses', title: 'shelving.4.title', body: 'shelving.4.body', placement: 'bottom' },
    { target: 'shelving.add', title: 'shelving.5.title', body: 'shelving.5.body', placement: 'bottom' },
  ],
}

export const warehousesTour: AdminTour = {
  id: 'warehouses',
  match: '/admin/warehouses',
  version: 1,
  scope: 'warehouses:read',
  steps: [
    { title: 'warehouses.1.title', body: 'warehouses.1.body' },
    { target: 'warehouses.tabs', title: 'warehouses.2.title', body: 'warehouses.2.body', placement: 'bottom' },
    { target: 'warehouses.content', title: 'warehouses.3.title', body: 'warehouses.3.body', placement: 'top' },
    { target: 'warehouses.list', title: 'warehouses.4.title', body: 'warehouses.4.body', placement: 'top' },
    { target: 'warehouses.add', title: 'warehouses.5.title', body: 'warehouses.5.body', placement: 'bottom' },
  ],
}
