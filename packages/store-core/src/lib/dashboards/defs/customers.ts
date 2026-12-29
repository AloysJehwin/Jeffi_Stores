import type { FilterSpec } from '../types'
import type { AreaDefs, CardDef } from './types'

// Customers, CRM, business buyers and RFQs, quotations, loyalty and referral programs, review forms and reviews.

const LIST: CardDef = { page: 'list' }
const DERIVED: CardDef = { page: 'derived' }
const is = (dim: string, ...values: string[]): FilterSpec[] => [{ dim, op: 'is', values }]

export const CUSTOMERS_DEFS: AreaDefs = {
  // Realized orders: paid or cash collected, neither cancelled nor returned.
  'customers.overview.kpis': {
    i0: { m: 'accounts.new' },
    i1: { m: 'orders.active_buyers' },
    i2: DERIVED,
    i3: { m: 'orders.account_orders' },
    i4: { m: 'orders.guest_orders' },
    i5: { m: 'orders.realized_value' },
  },
  'customers.overview.attention': { i0: LIST, i1: LIST },
  // Follows the list's filters.
  'customers.list.kpis': {
    i0: { m: 'accounts.listed' },
    i1: { m: 'accounts.active' },
    i2: { m: 'accounts.inactive' },
    i3: { m: 'accounts.flagged' },
  },
  'customers.list.engagement': { i0: DERIVED },
  // One customer's page.
  'customers.detail.health': { i0: DERIVED },
  'customers.detail.kpis': { i0: DERIVED, i1: DERIVED, i2: DERIVED, i3: DERIVED },

  'crm.kpis': {
    customers: DERIVED,
    signups: { m: 'accounts.signups' },
    firstBuyers: DERIVED,
    repeat: DERIVED,
    perCustomer: DERIVED,
    aov: DERIVED,
    clv: DERIVED,
    risk: DERIVED,
  },
  'crm.board.hero': { i0: DERIVED },
  'crm.board.act': { i0: LIST, i1: LIST },
  // The CRM's own task table, not the store's tasks.
  'crm.board.tasks': { mine: DERIVED, overdue: DERIVED, open: DERIVED },
  'crm.growth': { i0: DERIVED, i1: DERIVED },
  'crm.retention': { i0: DERIVED, i1: DERIVED },
  'crm.board.value': { i0: LIST, i1: DERIVED, i2: DERIVED },
  'crm.sources': { i0: DERIVED, i1: DERIVED, i2: DERIVED },
  'crm.board.engagement': { i0: DERIVED, i1: DERIVED, i2: DERIVED },
  'crm.board.b2b': { i0: DERIVED },
  'crm.board.segments': { i0: DERIVED, i1: DERIVED },

  // Business buyers' orders (b2bOrdersSql) and applications: no cube holds them.
  'business.customers.overview.kpis': {
    sales: DERIVED,
    orders: DERIVED,
    aov: DERIVED,
    buyers: DERIVED,
    accounts: DERIVED,
    applications: DERIVED,
    outstanding: DERIVED,
    overdue: DERIVED,
  },
  'business.customers.overview.attention': { i0: LIST },
  'business.customers.overview.trend': { i0: DERIVED },
  'business.customers.overview.lists': { i0_wide: LIST, i0_narrow: LIST },
  'business.customers.list.kpis': { all: DERIVED, pending: DERIVED, approved: DERIVED, rejected: DERIVED },
  'business.customers.detail.kpis': { i0: DERIVED, i1: DERIVED, i2: DERIVED, i3: DERIVED },

  'business.rfqs.overview.kpis': {
    received: { m: 'rfqs.count' },
    open: { m: 'rfqs.open' },
    awaiting: DERIVED,
    response: DERIVED,
    conversion: { m: 'rfqs.conversion' },
    quoted: { m: 'rfqs.quoted_value' },
    won: { m: 'rfqs.won_value' },
    rejected: { m: 'rfqs.count', f: is('status', 'rejected') },
  },
  'business.rfqs.overview.attention': { i0: LIST },
  'business.rfqs.overview.charts': { i0_wide: DERIVED, i0_narrow: DERIVED },
  'business.rfqs.overview.lists': { i0: LIST, i1: LIST },
  'business.rfqs.list.kpis': {
    total: { m: 'rfqs.total', list: '/admin/business/rfqs?tab=list' },
    pending: { m: 'rfqs.total', f: is('status', 'pending'), list: '/admin/business/rfqs?status=pending' },
    in_review: { m: 'rfqs.total', f: is('status', 'reviewed', 'negotiating') },
    offer_accepted: { m: 'rfqs.total', f: is('status', 'offer_accepted'), list: '/admin/business/rfqs?status=offer_accepted' },
    converted: { m: 'rfqs.total', f: is('status', 'converted'), list: '/admin/business/rfqs?status=converted' },
    rejected: { m: 'rfqs.total', f: is('status', 'rejected'), list: '/admin/business/rfqs?status=rejected' },
  },
  'business.rfqs.list.trend': { i0: DERIVED },
  'business.rfqs.detail.kpis': { i0: DERIVED, i1: DERIVED, i2: DERIVED, i3: DERIVED },

  'quotations.overview.kpis': {
    i0: { m: 'quotations.count', f: is('status', 'final') },
    i1: { m: 'quotations.value', f: is('status', 'final') },
    i2: { m: 'quotations.converted' },
    i3: { m: 'quotations.conversion' },
    i4: DERIVED,
    i5: DERIVED,
    i6: { m: 'quotations.open_value' },
    i7: { m: 'quotations.expiring' },
    i8: { m: 'quotations.sent_avg' },
    i9: { m: 'quotations.lapsed' },
  },
  'quotations.overview.attention': { i0: LIST, i1: LIST },
  'quotations.overview.trend': { i0: DERIVED },
  'quotations.overview.top_customers': { i0: LIST },

  'customer_programs.overview.kpis': {
    i0: { m: 'loyalty.issued' },
    i1: { m: 'loyalty.redeemed_net' },
    i2: { m: 'loyalty.reversed' },
    i3: DERIVED,
    i4: { m: 'loyalty.active_members' },
    i5: DERIVED,
  },
  'customer_programs.overview.attention': { i0: LIST },
  'customer_programs.overview.charts': { i0_wide: DERIVED, i0_narrow: DERIVED },
  'customer_programs.overview.top_earners': { i0: LIST },
  // Referral sign-ups and their orders: no cube holds referral_signups.
  'customer_programs.overview.kpis_2': {
    i0: { m: 'referrals.invites' },
    i1: DERIVED,
    i2: DERIVED,
    i3: DERIVED,
    i4: DERIVED,
    i5: DERIVED,
  },
  'customer_programs.overview.top_referrers': { i0: LIST },
  'customer_programs.loyalty.kpis': { i0: DERIVED, i1: DERIVED, i2: DERIVED, i3: DERIVED },
  'customer_programs.referrals.kpis': { i0: DERIVED, i1: DERIVED, i2: DERIVED, i3: DERIVED },
  'customer_programs.birthday.kpis': { i0: DERIVED, i1: DERIVED, i2: DERIVED },

  'review_forms.overview.kpis': { i0: DERIVED, i1: DERIVED, i2: DERIVED, i3: DERIVED, i4: DERIVED, i5: DERIVED },
  'review_forms.overview.attention': { i0: LIST, i1: LIST },

  'reviews.overview.kpis': {
    i0: { m: 'reviews.count' },
    i1: { m: 'reviews.rating' },
    i2: { m: 'reviews.positive' },
    i3: { m: 'reviews.low_rated' },
    i4: { m: 'reviews.with_photos' },
    i5: { m: 'reviews.pending' },
  },
  'reviews.overview.attention': { i0: LIST },
  'reviews.overview.charts': { i0_wide: DERIVED, i0_narrow: DERIVED },
  'reviews.overview.rating_trend': { i0: DERIVED },
  'reviews.overview.requests': { i0: DERIVED },
  'reviews.overview.requests.kpis': { i0: DERIVED, i1: DERIVED, i2: DERIVED },
  'reviews.overview.products': { i0: LIST, i1: LIST, i2: LIST },
}
