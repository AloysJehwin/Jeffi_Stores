import type { AreaDefs, CardDef } from './types'

// Tasks, team, the store assistant, audit, traffic, subscriptions, enquiries, data sources, service accounts and the
// catalogue tools (offers, enrichment, price rises).

const LIST: CardDef = { page: 'list' }
const DERIVED: CardDef = { page: 'derived' }

export const OPS_DEFS: AreaDefs = {
  // The store assistant's conversations and tool calls: no cube.
  'agent.overview.kpis': { conversations: DERIVED, prompts: DERIVED, tools: DERIVED, actions: DERIVED, pending: DERIVED, spend: DERIVED },
  'agent.overview.attention': { i0: LIST, i1: DERIVED },
  // The audit log: no cube.
  'audit.overview.kpis': { actions: DERIVED, admins: DERIVED, risky: DERIVED, failed: DERIVED },
  'audit.overview.attention': { i0: LIST, i1: DERIVED, i2: DERIVED },
  'data_source.overview.kpis': { i0: DERIVED, i1: DERIVED, i2: DERIVED, i3: DERIVED, i4: DERIVED, i5: DERIVED },
  'data_source.overview.attention': { i0: LIST },
  'data_source.overview.shortcuts': { i0: DERIVED, i1: DERIVED },
  'enquiries.list.kpis': { new: DERIVED, waiting: DERIVED, quoted: DERIVED, won: DERIVED },
  'service_accounts.list.kpis': { i0: DERIVED, i1: DERIVED, i2: DERIVED, i3: DERIVED },
  // Started subscriptions only and MRR in code; the subscriptions cube counts every row.
  'subscriptions.overview.kpis': {
    i0: DERIVED,
    i1: DERIVED,
    i2: DERIVED,
    i3: DERIVED,
    i4: DERIVED,
    i5: DERIVED,
    i6: DERIVED,
    i7: DERIVED,
    i8: DERIVED,
    i9: DERIVED,
  },
  'subscriptions.overview.attention': { i0: LIST, i1: LIST },
  'subscriptions.overview.trend': { i0: DERIVED },
  'subscriptions.overview.charts': { i0: DERIVED, i1: DERIVED, i2: DERIVED },
  // Leaves legacy subscriptions out; the subscriptions cube counts them.
  'subscriptions.list.kpis': { i0: DERIVED, i1: DERIVED, i2: DERIVED, i3: DERIVED, i4: DERIVED },
  // Open means pending or in progress; the lists are the ones the page's own notices open.
  'tasks.overview.kpis': {
    open: { m: 'tasks.to_do', list: '/admin/tasks?status=open' },
    overdue: { m: 'tasks.past_due', list: '/admin/tasks?status=overdue' },
    created: { m: 'tasks.created' },
    completed: { m: 'tasks.done' },
    time: { m: 'tasks.done_hours' },
    unassigned: { m: 'tasks.unassigned', list: '/admin/tasks?scope=unassigned&status=open' },
  },
  'tasks.overview.attention': { i0: LIST, i1: DERIVED },
  'tasks.dashboard.gadgets': {
    assigned: LIST,
    due: LIST,
    created_resolved: DERIVED,
    burndown: DERIVED,
    workload: DERIVED,
    status_pie: DERIVED,
    activity: LIST,
  },
  'team.overview.attention': { i0: DERIVED, i1: LIST },
  // Staff accounts, sign-ins and second factors: no cube.
  'team.overview.kpis': { members: DERIVED, active: DERIVED, signins: DERIVED, mfa: DERIVED },
  'traffic.acquisition.kpis': { i0: DERIVED, i1: DERIVED, i2: DERIVED, i3: DERIVED, i4: DERIVED, i5: DERIVED },
  'traffic.acquisition.channels': { i0: DERIVED },
  'traffic.acquisition.trend': { i0: DERIVED },
  'traffic.audience.charts': { i0: DERIVED, i1: DERIVED, i2: DERIVED, i3: DERIVED, i4: DERIVED },
  'traffic.audience.places': { i0: LIST, i1: LIST },
  'traffic.behaviour.pages': { i0: LIST, i1: LIST },
  'traffic.behaviour.charts': { i0: DERIVED, i1: DERIVED },
  'traffic.behaviour.heatmap': { i0: DERIVED },
  'traffic.funnel.kpis': { i0: DERIVED, i1: DERIVED, i2: DERIVED, i3: DERIVED, i4: DERIVED, i5: DERIVED },
  'traffic.funnel.chart': { i0: DERIVED },
  'traffic.funnel.split': { i0: DERIVED, i1: DERIVED },
  // Sessions built in code (lib/traffic/report); the traffic cube counts raw page events.
  'traffic.overview.kpis': { i0: DERIVED, i1: DERIVED, i2: DERIVED, i3: DERIVED, i4: DERIVED, i5: DERIVED, i6: DERIVED, i7: DERIVED, i8: DERIVED },
  'traffic.overview.attention': { i0: LIST },
  'traffic.overview.trend': { i0: DERIVED },
  'traffic.overview.charts': { i0: LIST, i1: LIST, i2: LIST },
  'traffic.products.kpis': { i0: DERIVED, i1: DERIVED, i2: DERIVED, i3: DERIVED, i4: DERIVED, i5: DERIVED },
  'traffic.products.charts': { i0: DERIVED, i1: DERIVED, i2: LIST, i3: DERIVED },
  'traffic.realtime.kpis': { i0: DERIVED, i1: DERIVED, i2: DERIVED, i3: DERIVED },
  'traffic.realtime.trend': { i0: DERIVED },
  'traffic.realtime.charts': { i0: DERIVED, i1: DERIVED },
  // Searches of two letters or more only; the search cube counts every row.
  'traffic.search.kpis': { i0: DERIVED, i1: DERIVED, i2: DERIVED, i3: DERIVED },
  // Catalogue overview tabs (offers, enrichment, price rises): worked out in code, no cube.
  'offers.overview.kpis': { live: DERIVED, ending_soon: DERIVED, on_offer: DERIVED, sales: DERIVED, orders: DERIVED, share: DERIVED },
  'offers.overview.attention': { i0: LIST, i1: LIST },
  'catalog_enrichment.overview.kpis': {
    products_enriched: DERIVED,
    pending_approval: DERIVED,
    approval_rate: DERIVED,
    failed: DERIVED,
    coverage: DERIVED,
    fields_filled: DERIVED,
  },
  'catalog_enrichment.overview.attention': { i0: LIST, i1: DERIVED },
  'inflation.overview.kpis': {
    runs: DERIVED,
    products_affected: DERIVED,
    average_change: DERIVED,
    rolled_back: DERIVED,
    last_run: DERIVED,
    not_repriced: DERIVED,
  },
  'inflation.overview.attention': { i0: LIST, i1: LIST },
}
