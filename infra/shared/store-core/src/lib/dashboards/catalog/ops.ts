import { STORE_TZ, type Cube, type Measure } from './types'

// Ads (Google, Meta, Amazon, marketplace imports), support, tasks, quotations and RFQs.

const m = (cube: string, id: string, group: string, expr: string, format: Measure['format'], time: string | null, extra: Partial<Measure> = {}): Measure => ({
  id: `${cube}.${id}`,
  cube,
  group,
  expr,
  format,
  time,
  ...extra,
})

const adMeasures = (cube: string, cost: string, conv: string, value: string, impressions: string, clicks: string): Measure[] => [
  m(cube, 'impressions', 'ads', `COALESCE(SUM(${impressions}), 0)`, 'count', 'date'),
  m(cube, 'clicks', 'ads', `COALESCE(SUM(${clicks}), 0)`, 'count', 'date'),
  m(cube, 'spend', 'ads', `COALESCE(SUM(${cost}), 0)`, 'money', 'date', { better: 'down' }),
  m(cube, 'conversions', 'ads', `COALESCE(SUM(${conv}), 0)`, 'number', 'date'),
  m(cube, 'conversion_value', 'ads', `COALESCE(SUM(${value}), 0)`, 'money', 'date'),
  m(cube, 'ctr', 'ads', `(SUM(${clicks}))::numeric / NULLIF(SUM(${impressions}), 0)`, 'pct', 'date'),
  m(cube, 'cpc', 'ads', `(SUM(${cost}))::numeric / NULLIF(SUM(${clicks}), 0)`, 'money', 'date', { better: 'down' }),
  m(cube, 'roas', 'ads', `(SUM(${value}))::numeric / NULLIF(SUM(${cost}), 0)`, 'number', 'date'),
]

export const googleAdsCube: Cube = {
  id: 'google_ads',
  scope: 'google_ads:read',
  from: 'ads_daily_metrics gad',
  // The sync keeps each campaign's day and its ad groups' days: the campaign rows alone add up once.
  where: 'gad.ad_group_id = 0',
  time: { date: { sql: 'gad.date', type: 'date' } },
  // Money in the account's currency, as the Google Ads page shows it.
  currency: 'SELECT currency_code FROM ads_account WHERE id = 1',
  joins: { gc: 'LEFT JOIN ads_campaigns gc ON gc.campaign_id = gad.campaign_id' },
  dims: {
    campaign: { sql: 'gad.campaign_id::text', name: `COALESCE(gc.name, gad.campaign_id::text)`, kind: 'text', label: 'campaign', joins: ['gc'] },
    device: { sql: `COALESCE(gad.device, '-')`, kind: 'text', label: 'device' },
    network: { sql: `COALESCE(gad.network, '-')`, kind: 'text', label: 'network' },
  },
}
export const googleAdsMeasures = adMeasures('google_ads', 'gad.cost_micros / 1000000.0', 'gad.conversions', 'gad.conversions_value', 'gad.impressions', 'gad.clicks')

export const metaAdsCube: Cube = {
  id: 'meta_ads',
  scope: 'meta_ads:read',
  from: 'mads_daily_metrics mad',
  time: { date: { sql: 'mad.date', type: 'date' } },
  currency: 'SELECT currency FROM mads_account WHERE id = 1',
  joins: { mc: 'LEFT JOIN mads_campaigns mc ON mc.campaign_id = mad.campaign_id' },
  dims: {
    campaign: { sql: 'mad.campaign_id', name: `COALESCE(mc.name, mad.campaign_id)`, kind: 'text', label: 'campaign', joins: ['mc'] },
    adset: { sql: 'mad.adset_id', kind: 'text', label: 'adSet' },
  },
}
export const metaAdsMeasures = [
  ...adMeasures('meta_ads', 'mad.spend', 'mad.purchases', 'mad.purchase_value', 'mad.impressions', 'mad.clicks'),
  m('meta_ads', 'reach', 'ads', 'COALESCE(SUM(mad.reach), 0)', 'count', 'date'),
  m('meta_ads', 'link_clicks', 'ads', 'COALESCE(SUM(mad.link_clicks), 0)', 'count', 'date'),
]

export const amazonAdsCube: Cube = {
  id: 'amazon_ads',
  scope: 'amazon_ads:read',
  from: 'aads_daily_metrics aad',
  time: { date: { sql: 'aad.date', type: 'date' } },
  currency: 'SELECT currency_code FROM aads_profile WHERE id = 1',
  joins: { ac: 'LEFT JOIN aads_campaigns ac ON ac.campaign_id = aad.campaign_id' },
  dims: { campaign: { sql: 'aad.campaign_id', name: `COALESCE(ac.name, aad.campaign_id)`, kind: 'text', label: 'campaign', joins: ['ac'] } },
}
export const amazonAdsMeasures = [
  ...adMeasures('amazon_ads', 'aad.cost', 'aad.orders', 'aad.sales', 'aad.impressions', 'aad.clicks'),
  m('amazon_ads', 'acos', 'ads', '(SUM(aad.cost))::numeric / NULLIF(SUM(aad.sales), 0)', 'pct', 'date', { better: 'down' }),
  m('amazon_ads', 'units', 'ads', 'COALESCE(SUM(aad.units), 0)', 'count', 'date'),
]

// Myntra, AJIO and Flipkart ads come from report imports, one cube per channel so each keeps its own scope.
const channelAds = (channel: 'myntra' | 'ajio' | 'flipkart'): { cube: Cube; measures: Measure[] } => {
  const id = `${channel}_ads`
  const cube: Cube = {
    id,
    scope: `${channel}_ads:read`,
    from: 'marketplace_ad_daily mpa',
    where: `mpa.channel = '${channel}'`,
    time: { date: { sql: 'mpa.date', type: 'date' } },
    dims: {
      campaign: { sql: 'mpa.campaign_key', name: `COALESCE(mpa.campaign_name, mpa.campaign_key)`, kind: 'text', label: 'campaign' },
      ad_group: { sql: `COALESCE(mpa.ad_group, '-')`, kind: 'text', label: 'adGroup' },
    },
  }
  const measures = [
    ...adMeasures(id, 'mpa.spend', 'mpa.orders', 'mpa.sales', 'mpa.impressions', 'mpa.clicks'),
    m(id, 'acos', 'ads', '(SUM(mpa.spend))::numeric / NULLIF(SUM(mpa.sales), 0)', 'pct', 'date', { better: 'down' }),
  ]
  return { cube, measures }
}
export const marketplaceAds = (['myntra', 'ajio', 'flipkart'] as const).map(channelAds)

export const supportCube: Cube = {
  id: 'support',
  scope: 'customers:read',
  from: 'support_sessions ss',
  time: { opened: { sql: 'ss.created_at', type: 'ts' }, closed: { sql: 'ss.closed_at', type: 'ts' } },
  dims: {
    status: { sql: `COALESCE(ss.status, 'open')`, kind: 'text', label: 'chatStatus' },
    channel: { sql: `COALESCE(NULLIF(ss.channel, ''), 'web')`, kind: 'text', label: 'messageChannel' },
    handler: { sql: `COALESCE(NULLIF(ss.handler, ''), 'ai')`, kind: 'text', label: 'handler' },
    language: { sql: `COALESCE(NULLIF(ss.customer_lang, ''), 'en')`, kind: 'text', label: 'language' },
    handed_off: { sql: '(ss.handoff_at IS NOT NULL)', kind: 'bool', label: 'handedOff' },
  },
}

export const supportMeasures: Measure[] = [
  m('support', 'chats', 'support', 'COUNT(*)', 'count', 'opened'),
  m('support', 'closed', 'support', 'COUNT(*)', 'count', 'closed'),
  m('support', 'handoffs', 'support', 'COUNT(*) FILTER (WHERE ss.handoff_at IS NOT NULL)', 'count', 'opened', { better: 'down' }),
  m('support', 'handoff_rate', 'support', '(COUNT(*) FILTER (WHERE ss.handoff_at IS NOT NULL))::numeric / NULLIF(COUNT(*), 0)', 'pct', 'opened', { better: 'down' }),
  m(
    'support',
    'resolution_hours',
    'support',
    'AVG(EXTRACT(EPOCH FROM (ss.closed_at - ss.created_at)) / 3600.0) FILTER (WHERE ss.closed_at IS NOT NULL)',
    'hours',
    'closed',
    { better: 'down' }
  ),
  m('support', 'open', 'support', `COUNT(*) FILTER (WHERE ss.closed_at IS NULL AND ss.archived_at IS NULL)`, 'count', null, { better: 'down' }),
]

export const tasksCube: Cube = {
  id: 'tasks',
  scope: 'tasks:read',
  from: 'tasks t',
  time: { created: { sql: 't.created_at', type: 'ts' }, completed: { sql: 't.completed_at', type: 'ts' }, due: { sql: 't.due_date', type: 'date' } },
  joins: { asg: 'LEFT JOIN admins asg ON asg.id = t.assigned_to LEFT JOIN users asu ON asu.id = asg.user_id' },
  dims: {
    status: { sql: `COALESCE(t.status, 'todo')`, kind: 'text', label: 'taskStatus' },
    priority: { sql: `COALESCE(t.priority, 'medium')`, kind: 'text', label: 'priority' },
    type: { sql: `COALESCE(t.type, 'task')`, kind: 'text', label: 'taskType' },
    assignee: { sql: `COALESCE(t.assigned_to::text, '-')`, name: `COALESCE(NULLIF(trim(concat_ws(' ', asu.first_name, asu.last_name)), ''), asu.email, '-')`, kind: 'text', label: 'assignee', joins: ['asg'] },
    automatic: { sql: 'COALESCE(t.auto_created, false)', kind: 'bool', label: 'automatic' },
  },
}

export const taskMeasures: Measure[] = [
  m('tasks', 'created', 'tasks', 'COUNT(*)', 'count', 'created'),
  m('tasks', 'completed', 'tasks', 'COUNT(*)', 'count', 'completed'),
  m('tasks', 'open', 'tasks', 'COUNT(*) FILTER (WHERE t.completed_at IS NULL)', 'count', null),
  m('tasks', 'overdue', 'tasks', `COUNT(*) FILTER (WHERE t.completed_at IS NULL AND t.due_date < (now() AT TIME ZONE ${STORE_TZ})::date)`, 'count', null, { better: 'down' }),
  m(
    'tasks',
    'cycle_days',
    'tasks',
    'AVG(EXTRACT(EPOCH FROM (t.completed_at - t.created_at)) / 86400.0) FILTER (WHERE t.completed_at IS NOT NULL)',
    'days',
    'completed',
    { better: 'down' }
  ),
  m('tasks', 'hours_logged', 'tasks', 'COALESCE(SUM(t.spent_minutes), 0) / 60.0', 'hours', 'completed'),
]

export const quotationsCube: Cube = {
  id: 'quotations',
  scope: 'quotations:read',
  from: 'quotations q',
  time: { dated: { sql: 'q.quote_date', type: 'date' }, created: { sql: 'q.created_at', type: 'ts' } },
  dims: {
    status: { sql: `COALESCE(q.status, 'draft')`, kind: 'text', label: 'quoteStatus' },
    response: { sql: `COALESCE(q.customer_response, 'none')`, kind: 'text', label: 'customerResponse' },
    state: { sql: `COALESCE(NULLIF(q.buyer_state, ''), NULLIF(q.consignee_state, ''), 'Unknown')`, kind: 'text', label: 'state' },
    converted: { sql: '(q.converted_order_id IS NOT NULL)', kind: 'bool', label: 'converted' },
  },
}

export const quotationMeasures: Measure[] = [
  m('quotations', 'count', 'quotes', 'COUNT(*)', 'count', 'dated'),
  m('quotations', 'value', 'quotes', 'COALESCE(SUM(q.total_amount), 0)', 'money', 'dated'),
  m('quotations', 'avg_value', 'quotes', 'AVG(q.total_amount)', 'money', 'dated'),
  m('quotations', 'converted', 'quotes', 'COUNT(*) FILTER (WHERE q.converted_order_id IS NOT NULL)', 'count', 'dated'),
  m('quotations', 'win_rate', 'quotes', '(COUNT(*) FILTER (WHERE q.converted_order_id IS NOT NULL))::numeric / NULLIF(COUNT(*), 0)', 'pct', 'dated'),
  m('quotations', 'converted_value', 'quotes', 'COALESCE(SUM(q.total_amount) FILTER (WHERE q.converted_order_id IS NOT NULL), 0)', 'money', 'dated'),
]

export const rfqsCube: Cube = {
  id: 'rfqs',
  scope: 'business_rfqs:read',
  from: 'business_rfqs rq',
  time: { created: { sql: 'rq.created_at', type: 'ts' }, reviewed: { sql: 'rq.reviewed_at', type: 'ts' } },
  dims: { status: { sql: `COALESCE(rq.status, 'submitted')`, kind: 'text', label: 'rfqStatus' } },
}

export const rfqMeasures: Measure[] = [
  m('rfqs', 'count', 'quotes', 'COUNT(*)', 'count', 'created'),
  // The RFQ list's tiles: every RFQ to date (they follow the list's filters).
  m('rfqs', 'total', 'quotes', 'COUNT(*)', 'count', null),
  m('rfqs', 'quoted', 'quotes', 'COUNT(*) FILTER (WHERE rq.converted_quotation_id IS NOT NULL)', 'count', 'created'),
  m('rfqs', 'review_hours', 'quotes', 'AVG(EXTRACT(EPOCH FROM (rq.reviewed_at - rq.created_at)) / 3600.0) FILTER (WHERE rq.reviewed_at IS NOT NULL)', 'hours', 'reviewed', { better: 'down' }),
  m('rfqs', 'waiting', 'quotes', `COUNT(*) FILTER (WHERE rq.reviewed_at IS NULL)`, 'count', null, { better: 'down' }),
]
