import type { AdminTour } from './types'

export const productsTour: AdminTour = {
  id: 'products',
  match: '/admin/products',
  version: 1,
  scope: 'products:read',
  steps: [
    { title: 'products.1.title', body: 'products.1.body' },
    { target: 'products.tabs', title: 'products.2.title', body: 'products.2.body', placement: 'bottom' },
    { target: 'products.filters', title: 'products.3.title', body: 'products.3.body', placement: 'bottom' },
    { target: 'products.table', title: 'products.4.title', body: 'products.4.body', placement: 'top' },
    { target: 'products.add', title: 'products.5.title', body: 'products.5.body', placement: 'bottom' },
  ],
}

export const productFormTour: AdminTour = {
  id: 'productForm',
  match: /^\/admin\/products\/(add|[^/]+\/edit)$/,
  version: 1,
  scope: 'products:write',
  steps: [
    { title: 'productForm.1.title', body: 'productForm.1.body' },
    { target: 'productForm.name', title: 'productForm.2.title', body: 'productForm.2.body', placement: 'bottom' },
    { target: 'productForm.sku', title: 'productForm.3.title', body: 'productForm.3.body', placement: 'bottom' },
    { target: 'productForm.tabs', title: 'productForm.4.title', body: 'productForm.4.body', placement: 'bottom' },
    { target: 'form.footer', title: 'productForm.5.title', body: 'productForm.5.body', placement: 'top' },
  ],
}

export const categoriesTour: AdminTour = {
  id: 'categories',
  match: '/admin/categories',
  version: 1,
  scope: 'categories:read',
  steps: [
    { title: 'categories.1.title', body: 'categories.1.body' },
    { target: 'categories.tabs', title: 'categories.2.title', body: 'categories.2.body', placement: 'bottom' },
    { target: 'categories.filters', title: 'categories.3.title', body: 'categories.3.body', placement: 'bottom' },
    { target: 'categories.table', title: 'categories.4.title', body: 'categories.4.body', placement: 'top' },
    { target: 'categories.add', title: 'categories.5.title', body: 'categories.5.body', placement: 'bottom' },
  ],
}

export const brandsTour: AdminTour = {
  id: 'brands',
  match: '/admin/brands',
  version: 1,
  scope: 'brands:read',
  steps: [
    { title: 'brands.1.title', body: 'brands.1.body' },
    { target: 'brands.tabs', title: 'brands.2.title', body: 'brands.2.body', placement: 'bottom' },
    { target: 'brands.filters', title: 'brands.3.title', body: 'brands.3.body', placement: 'bottom' },
    { target: 'brands.table', title: 'brands.4.title', body: 'brands.4.body', placement: 'top' },
    { target: 'brands.add', title: 'brands.5.title', body: 'brands.5.body', placement: 'bottom' },
  ],
}

export const catalogEnrichmentTour: AdminTour = {
  id: 'catalogEnrichment',
  match: '/admin/catalog-enrichment',
  version: 1,
  scope: 'catalog_enrichment:read',
  steps: [
    { title: 'catalogEnrichment.1.title', body: 'catalogEnrichment.1.body' },
    { target: 'enrichment.tabs', title: 'catalogEnrichment.2.title', body: 'catalogEnrichment.2.body', placement: 'bottom' },
    { target: 'enrichment.overview', title: 'catalogEnrichment.3.title', body: 'catalogEnrichment.3.body', placement: 'top' },
    { target: 'enrichment.status', title: 'catalogEnrichment.4.title', body: 'catalogEnrichment.4.body', placement: 'bottom' },
    { target: 'enrichment.table', title: 'catalogEnrichment.5.title', body: 'catalogEnrichment.5.body', placement: 'top' },
    { target: 'enrichment.runAll', title: 'catalogEnrichment.6.title', body: 'catalogEnrichment.6.body', placement: 'bottom' },
  ],
}

export const dataSourceTour: AdminTour = {
  id: 'dataSource',
  match: '/admin/data-source',
  version: 1,
  scope: 'products:read',
  steps: [
    { title: 'dataSource.1.title', body: 'dataSource.1.body' },
    { target: 'dataSource.tabs', title: 'dataSource.2.title', body: 'dataSource.2.body', placement: 'bottom' },
    { target: 'dataSource.template', title: 'dataSource.3.title', body: 'dataSource.3.body', placement: 'bottom' },
    { target: 'dataSource.drop', title: 'dataSource.4.title', body: 'dataSource.4.body', placement: 'top' },
    { target: 'dataSource.upload', title: 'dataSource.5.title', body: 'dataSource.5.body', placement: 'bottom' },
  ],
}

export const driveTour: AdminTour = {
  id: 'drive',
  match: '/admin/drive',
  version: 1,
  scope: 'drive:read',
  steps: [
    { title: 'drive.1.title', body: 'drive.1.body' },
    { target: 'drive.places', title: 'drive.2.title', body: 'drive.2.body', placement: 'right' },
    { target: 'drive.search', title: 'drive.3.title', body: 'drive.3.body', placement: 'bottom' },
    { target: 'drive.upload', title: 'drive.4.title', body: 'drive.4.body', placement: 'bottom' },
  ],
}
