import { insightsLoader, weekdaySection, type InsightsConfig } from '@/components/admin/insights'
import { totalVsPartSection } from '@/components/admin/insights-pages/sections'
import { partStats } from '@/components/admin/insights-pages/stats'

const BASE = '/api/admin/ecom'

/** Words of a sheet by key under overview.insights.*; the English is the fallback. */
type Say = (key: string, english: string) => string

const customers = (say: Say): InsightsConfig => {
  const signups = say('customers.signups', 'Signups')
  const wentLive = say('customers.wentLive', 'Went live')
  return {
    title: say('customers.title', 'Workspace signups'),
    copy: { subject: say('customers.subject', 'Workspace signups'), unit: say('customers.unit', 'signups'), noun: say('customers.noun', 'signups'), empty: say('customers.empty', 'No signups in this range.') },
    load: insightsLoader(`${BASE}/customers/insights`),
    filter: {
      label: say('customers.product', 'Product'),
      options: [
        { value: 'all', label: say('customers.allProducts', 'All products') },
        { value: 'store', label: say('customers.stores', 'Stores') },
        { value: 'services', label: say('customers.services', 'Services') },
      ],
    },
    stats: s => partStats(s, { totalLabel: signups, partIndex: 1, partLabel: wentLive, rateLabel: say('customers.activationRate', 'Activation rate') }),
    sections: [weekdaySection({ title: say('customers.weekday', 'Signups by weekday') }), totalVsPartSection({ title: say('customers.weekly', 'Signups vs went live · weekly'), totalLabel: signups, partLabel: wentLive, partIndex: 1, half: true })],
  }
}

const instances = (say: Say): InsightsConfig => {
  const failed = say('instances.failed', 'Failed')
  return {
    title: say('instances.title', 'Provisioning outcomes'),
    copy: { subject: say('instances.subject', 'Provisioning jobs finished'), unit: say('instances.unit', 'jobs'), noun: say('instances.noun', 'provisioning jobs'), empty: say('instances.empty', 'No provisioning jobs finished in this range.') },
    load: insightsLoader(`${BASE}/instances/insights`),
    stats: s => partStats(s, { totalLabel: say('instances.jobsFinished', 'Jobs finished'), partIndex: 1, partLabel: failed, rateLabel: say('instances.failureRate', 'Failure rate') }),
    sections: [weekdaySection({ title: say('instances.weekday', 'Jobs by weekday') }), totalVsPartSection({ title: say('instances.weekly', 'Finished vs failed · weekly'), totalLabel: say('instances.finished', 'Finished'), partLabel: failed, partIndex: 1, half: true })],
  }
}

const storeStatus = (say: Say): InsightsConfig => {
  const events = say('storeStatus.events', 'Events')
  const failed = say('storeStatus.failed', 'Failed')
  return {
    title: say('storeStatus.title', 'Store health events'),
    copy: { subject: say('storeStatus.subject', 'Store health events'), unit: say('storeStatus.unit', 'events'), noun: say('storeStatus.noun', 'release runs or provisioning steps'), empty: say('storeStatus.empty', 'No events in this range.') },
    load: insightsLoader(`${BASE}/store-status/insights`),
    filter: {
      label: events,
      options: [
        { value: 'releases', label: say('storeStatus.releaseRuns', 'Release runs') },
        { value: 'provisioning', label: say('storeStatus.provisioningSteps', 'Provisioning steps') },
      ],
    },
    stats: s => partStats(s, { totalLabel: events, partIndex: 1, partLabel: failed, rateLabel: say('storeStatus.failureRate', 'Failure rate') }),
    sections: [weekdaySection({ title: say('storeStatus.weekday', 'Events by weekday') }), totalVsPartSection({ title: say('storeStatus.weekly', 'Events vs failures · weekly'), totalLabel: events, partLabel: failed, partIndex: 1, half: true })],
  }
}

const billing = (say: Say): InsightsConfig => {
  const charges = say('billing.charges', 'Charges')
  const refunded = say('billing.refunded', 'Refunded')
  return {
    title: say('billing.title', 'Subscription charges'),
    copy: { subject: say('billing.subject', 'Subscription charges'), unit: say('billing.unit', 'charges'), noun: say('billing.noun', 'charges'), empty: say('billing.empty', 'No charges in this range.') },
    load: insightsLoader(`${BASE}/billing/insights`),
    stats: s => partStats(s, { totalLabel: charges, partIndex: 1, partLabel: refunded, rateLabel: say('billing.refundRate', 'Refund rate') }),
    sections: [weekdaySection({ title: say('billing.weekday', 'Charges by weekday') }), totalVsPartSection({ title: say('billing.weekly', 'Charges vs refunded · weekly'), totalLabel: charges, partLabel: refunded, partIndex: 1, half: true })],
  }
}

const english: Say = (_key, text) => text

export const ECOM_CUSTOMERS_INSIGHTS = customers(english)
export const ECOM_INSTANCES_INSIGHTS = instances(english)
export const ECOM_STORE_STATUS_INSIGHTS = storeStatus(english)
export const ECOM_BILLING_INSIGHTS = billing(english)

const BUILD = new Map([
  [ECOM_CUSTOMERS_INSIGHTS, customers],
  [ECOM_INSTANCES_INSIGHTS, instances],
  [ECOM_STORE_STATUS_INSIGHTS, storeStatus],
  [ECOM_BILLING_INSIGHTS, billing],
])

/** The same sheet in the reader's words; the export keeps its English name. */
export function localizeInsights(config: InsightsConfig, say: Say): InsightsConfig {
  const build = BUILD.get(config)
  return build ? { ...build(say), load: config.load, exportName: config.title } : config
}
