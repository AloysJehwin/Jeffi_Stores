import 'server-only'
import { VALUE_SEPARATOR, normalizeQuery, type FilterEntity, type FilterQuery } from '@jeffi/list-filters'
import { getEntity } from '@/lib/filters/registry'
import type { PageContext } from './conversations'

// What the admin's page tells the agent: the record they are on and the tools that change it, or the
// list they are looking at with its filters, so "this" and "these" resolve.

export const MAX_PROPOSALS_PER_TURN = 25

const PAGE_KINDS = new Set(['product', 'order', 'customer', 'invoice', 'quotation', 'coupon', 'supplier', 'rfq', 'enquiry', 'category', 'brand', 'campaign', 'task'])

// Tools that read or change a record of each kind; the propose_ ones (and mark_order_shipped) change it.
// Every record a task can link to also gets its tasks and Create task (records: [{ kind, id }]).
const RECORD_TASK_TOOLS = ['get_tasks_for_record', 'propose_create_task']

const TOOLS_FOR_KIND: Record<string, string[]> = {
  order: [
    'get_order',
    'get_change_log',
    'propose_update_order_status',
    'mark_order_shipped',
    'propose_set_payment_status',
    'propose_mark_invoice_paid',
    'propose_cancel_order',
    'get_order_refund_options',
    'propose_refund_order',
    ...RECORD_TASK_TOOLS,
  ],
  product: ['get_product_full', 'get_change_log', 'propose_update_product', 'propose_adjust_inventory', 'propose_set_product_featured', ...RECORD_TASK_TOOLS],
  customer: [
    'get_customer',
    'get_change_log',
    'get_customer_notes',
    'get_customer_tasks',
    'get_customer_tags',
    'propose_add_customer_note',
    'propose_add_customer_tag',
    'propose_remove_customer_tag',
    'propose_create_customer_task',
    'propose_close_customer_task',
    'propose_toggle_marketing_opt_out',
    ...RECORD_TASK_TOOLS,
  ],
  quotation: ['get_change_log', 'get_quotation', 'propose_send_quotation_email', ...RECORD_TASK_TOOLS],
  invoice: ['get_change_log', 'get_invoice', ...RECORD_TASK_TOOLS],
  coupon: ['get_change_log', 'get_coupon', ...RECORD_TASK_TOOLS],
  brand: ['get_change_log', 'get_brand', ...RECORD_TASK_TOOLS],
  category: ['get_change_log', 'get_category', ...RECORD_TASK_TOOLS],
  campaign: ['get_change_log', 'get_campaign', 'propose_update_campaign_template'],
  supplier: ['get_change_log', ...RECORD_TASK_TOOLS],
  rfq: ['get_change_log', ...RECORD_TASK_TOOLS],
  enquiry: ['list_enquiries', 'get_change_log', 'propose_update_enquiry', ...RECORD_TASK_TOOLS],
  // An issue (OPS-42): its id is the key.
  task: [
    'get_task',
    'propose_update_task',
    'propose_move_task',
    'propose_comment_on_task',
    'propose_link_tasks',
    'propose_link_task_record',
    'propose_log_task_work',
    'propose_task_reminder',
    'propose_create_task',
    'propose_delete_task',
  ],
}

const BULK_TOOLS = ['find_products_for_bulk_update', 'propose_bulk_update_products', 'propose_rollback_bulk_update']

// Admin pages that are neither a record nor a list, with their tools and what to tell the agent.
const PAGES: Record<string, { tools: string[]; note: string }> = {
  '/admin/controls': {
    tools: BULK_TOOLS,
    note: 'Bulk product changes: check the selection with find_products_for_bulk_update, then one propose_bulk_update_products (up to 200 products); propose_rollback_bulk_update undoes a change from History.',
  },
}

// Admin list pages: their filter list and the kind of record each row is.
const LISTS: Record<string, { list: string; kind?: string }> = {
  '/admin/orders': { list: 'orders', kind: 'order' },
  '/admin/products': { list: 'products', kind: 'product' },
  '/admin/customers': { list: 'customers', kind: 'customer' },
  '/admin/coupons': { list: 'coupons', kind: 'coupon' },
  '/admin/invoices': { list: 'invoices', kind: 'invoice' },
  '/admin/quotations': { list: 'quotations', kind: 'quotation' },
  '/admin/brands': { list: 'brands', kind: 'brand' },
  '/admin/categories': { list: 'categories', kind: 'category' },
  '/admin/returns': { list: 'returns' },
  '/admin/replacements': { list: 'replacements' },
  '/admin/subscriptions': { list: 'subscriptions' },
  '/admin/suppliers': { list: 'suppliers' },
  '/admin/tasks': { list: 'tasks', kind: 'task' },
  '/admin/reviews': { list: 'reviews' },
  '/admin/packing-slips': { list: 'packing_slips' },
  '/admin/cash-sale': { list: 'cash_sale' },
  '/admin/business/rfqs': { list: 'business_rfqs' },
  '/admin/enquiries': { list: 'enquiries', kind: 'enquiry' },
  '/admin/business/customers': { list: 'business_customers' },
}

const isChange = (tool: string) => tool.startsWith('propose_') || tool === 'mark_order_shipped'

export function cleanPageContext(pc: unknown): PageContext | null {
  if (!pc || typeof pc !== 'object') return null
  const { path, section, entity, query } = pc as PageContext
  const out: PageContext = {}
  if (typeof path === 'string' && /^\/admin(\/[\w\-./]*)?$/.test(path) && path.length <= 200) out.path = path
  if (typeof section === 'string' && /^[\w\- ]{1,60}$/.test(section)) out.section = section
  if (entity && PAGE_KINDS.has(entity.kind) && typeof entity.id === 'string' && /^[\w-]{1,64}$/.test(entity.id)) {
    out.entity = { kind: entity.kind, id: entity.id }
  }
  if (typeof query === 'string' && query.length <= 1000 && !/[\s<>]/.test(query)) out.query = query.replace(/^\?/, '')
  return out.path || out.entity ? out : null
}

/** The filter list the page shows, with its filters as the list itself reads them. */
function pageList(pc: PageContext) {
  const def = !pc.entity && pc.path ? LISTS[pc.path] : undefined
  const entity = def && getEntity(def.list)
  if (!def || !entity) return null
  return { key: def.list, kind: def.kind, entity, q: normalizeQuery(entity, new URLSearchParams(pc.query ?? '')) }
}

function describeFilters(entity: FilterEntity, q: FilterQuery): string[] {
  return Object.entries(q).map(([param, value]) => {
    const field = (entity.fields ?? []).find(f => (Array.isArray(f.name) ? f.name : [f.name]).includes(param))
    if (!field) return `${param === 'search' ? 'search' : param}: ${value}`
    const label = Array.isArray(field.name) ? `${field.label} ${param === field.name[0] ? 'from' : 'to'}` : field.label
    const shown = value
      .split(VALUE_SEPARATOR)
      .map(v => field.options?.find(o => o.value === v)?.label ?? v)
      .join(', ')
    return `${label}: ${shown}`
  })
}

/** Tools worth offering on this page when only a subset is sent (local model). */
export function pageTools(pc: PageContext | null): string[] {
  if (!pc) return []
  if (pc.entity) return TOOLS_FOR_KIND[pc.entity.kind] ?? []
  const list = pageList(pc)
  if (list) return ['get_page_rows', ...(list.kind ? TOOLS_FOR_KIND[list.kind] ?? [] : []), ...(list.key === 'products' ? BULK_TOOLS : []), ...(list.key === 'customers' ? ['propose_bulk_customer_action'] : [])]
  return (pc.path && PAGES[pc.path]?.tools) || []
}

export function pageContextNote(pc: PageContext | null): string {
  if (!pc) return ''
  const lines: string[] = []
  const list = pageList(pc)
  if (pc.entity) {
    const { kind, id } = pc.entity
    lines.push(`The admin is viewing the ${kind} ${id}${pc.path ? ` (${pc.path})` : ''}. "This" or "here" refers to it unless they say otherwise.`)
    const tools = TOOLS_FOR_KIND[kind] ?? []
    const changes = tools.filter(t => isChange(t) && (kind === 'task' || t !== 'propose_create_task'))
    if (changes.length) lines.push(`To change it, use ${changes.join(', ')} with this id; each change waits for the admin's approval.`)
    if (kind !== 'task' && tools.includes('propose_create_task')) {
      lines.push(`For a task about it, use propose_create_task with records [{ kind: "${kind}", id: this id }]; get_tasks_for_record lists the tasks already linked.`)
    }
    lines.push(`For who changed it and when, use get_change_log with kind="${kind}" and this id.`)
  } else if (list) {
    const filters = describeFilters(list.entity, list.q)
    lines.push(
      `The admin is on the ${list.entity.noun} list (${pc.path})${filters.length ? `, filtered by ${filters.join('; ')}` : ', unfiltered'}. "These" or "this list" means the rows it shows.`
    )
    lines.push(
      `To read or act on them, call get_page_rows with list="${list.key}" and query="${new URLSearchParams(list.q).toString()}", then propose one change per row (at most ${MAX_PROPOSALS_PER_TURN} per answer; ask the admin to narrow the list beyond that).`
    )
    if (list.key === 'customers') {
      lines.push('For the same action on many of them (activate, deactivate, flag, add or remove a tag), use one propose_bulk_customer_action (up to 500 customers) with their ids from get_page_rows.')
    }
    if (list.key === 'tasks') {
      lines.push('For the same change on many of them (assign, status, priority, sprint, labels), use one propose_bulk_update_tasks (up to 200) with their keys. The board, backlog and dashboard read through get_task_board and search_tasks.')
    }
    if (list.key === 'products') {
      lines.push(
        'For the same change on many of them, use one propose_bulk_update_products instead (up to 200 products): their ids from get_page_rows, or this query\'s params as attributes, with status "any" unless it filters is_active.'
      )
    }
  } else {
    lines.push(`The admin is viewing ${pc.section || 'the page'} (${pc.path}).`)
    const page = pc.path ? PAGES[pc.path] : undefined
    if (page) lines.push(page.note)
  }
  return `\n\n<page_context>${lines.join(' ')}</page_context>`
}
