import { numberTagFor } from '@jeffi/i18n'
import { query, queryOne, queryMany } from '@/lib/shared/db'
import {
  aiChat,
  aiChatStream,
  activeTextProvider,
  chatPriceInr,
  type AiToolDef,
  type AiChatMessage,
  type AiChatResponse,
} from '@/lib/shared/ai-client'
import { assistantFailure } from '@/lib/shared/ai-unavailable'
import { TOOLS, getTool } from '@/lib/admin-agent/tools'
import { autoQuotationItems } from '@/lib/admin-agent/tools/sales'
import { normUnit } from '@/lib/catalog/selling-unit'
import { toolAllowed, describeActorCapabilities, type AgentActor } from '@/lib/admin-agent/permissions'
import { storeRoleLabel } from '@/lib/auth/scopes'
import { findSimilar } from '@/lib/shared/rag'
import { resolveTenantId } from '@/lib/tenancy/tenant-context'
import { type PageContext } from '@/lib/admin-agent/conversations'
import { MAX_PROPOSALS_PER_TURN, pageContextNote, pageTools } from '@/lib/admin-agent/page-context'
import { internalFetch } from '@/lib/admin-agent/actions/shared'
import type { AgentKit, HistoryRow } from '@/lib/admin-agent/kit'
import type { PromptLocale } from '@/lib/catalog/brand'
import type { DisplayBlock } from '@/lib/admin-agent/a2ui/from-blocks'
import { isA2uiBlock, type A2uiBlock } from '@/lib/admin-agent/a2ui/protocol'
import { renderContext, renderUi, renderUiTool } from '@/lib/admin-agent/a2ui/render-ui'
import { checkedBlocks, previewBlocks } from '@/lib/admin-agent/a2ui/server'
import { actionUpdateForModel } from '@/lib/admin-agent/action-update'
import { toolFor } from '@/lib/admin-agent/region'

// One assistant turn: the model, its tools and the proposals it makes, for the admin panel's chat and
// for WhatsApp. The caller has stored the admin's message.


const MAX_ITERATIONS = 4
// Claude gets every tool and a longer loop; the Ollama path keeps keyword gating and 4 steps.
const CLAUDE_MAX_ITERATIONS = 12
const CLAUDE_MAX_TOKENS = 4096
const HISTORY_TRUNCATE = 20
const HISTORY_TOOL_OUTPUT_CHARS = 1500
const TOOL_OUTPUT_CHARS = 8000
const CLAUDE_TOOL_OUTPUT_CHARS = 12000

interface ToolCallRecord {
  id?: string
  tool: string
  input: Record<string, unknown>
  output: unknown
  isError?: boolean
  durationMs?: number
}

export type Emit = (event: string, data: unknown) => void
export type TurnResult = { status: number; body: Record<string, unknown> }

// WhatsApp has no panel: no rendered blocks, files, repo or raw API tools there.
const WHATSAPP_HIDDEN_TOOLS = new Set([
  'list_repo_files',
  'read_repo_file',
  'list_admin_api_routes',
  'describe_admin_api_route',
  'call_admin_api',
  'read_attachment',
  'extract_quotation_lines_from_attachment',
])

const WHATSAPP_RULES = `## On WhatsApp
This conversation is on WhatsApp, not in the admin panel. These rules override the ones above.
- Plain text. *bold* and _italic_ are the only formatting: no headings, tables, ui_blocks, render_ui or [[...]] links.
- Keep the answer under about 1,200 characters. Lists: at most 10 lines, one record per line.
- Changes you propose are listed for the admin with numbers; they approve by replying YES, YES 1, YES ALL or NO. Say what you proposed in one line; never say a change was made.
- Refunds, payments, payment status, cancellations, bulk emails and Google Ads changes can only be approved in the admin panel: still propose them, and say so.
- If a tool returns needs_choice, say in one line what needs choosing; the numbered options are added to your reply.`

// Core read tools — always available. Kept small because sending every tool
// schema to the model each turn is the dominant latency cost (26 schemas ≈ 26s/turn
// on the local box). Niche/mutating groups are added only when the query implies them.
const CORE_TOOLS = new Set([
  'search_products',
  'get_product',
  'get_product_variants',
  'search_customers',
  'get_customer',
  'get_recent_orders',
  'get_order',
  'find_customer_orders',
  'get_low_stock_products',
  'run_sql_readonly',
  'list_admin_tools',
])

// Extra tool groups, gated by keywords in the user's message (plus the page's own tools, see pageTools).
const TOOL_GROUPS: { test: RegExp; tools: string[] }[] = [
  {
    test: /\b(email|campaign|mail|announce|newsletter|audience|subscriber|send|blast|promo)\b/i,
    tools: [
      'get_campaign_stats',
      'send_test_email',
      'toggle_campaign_enabled',
      'estimate_email_audience',
      'propose_product_announcement_email',
      'propose_order_delay_email',
    ],
  },
  { test: /\b(ship|shipped|dispatch|delivery|delivered|track|awb|fulfil)\b/i, tools: ['mark_order_shipped'] },
  { test: /\b(history|changed|change log|changelog|who (changed|edited|updated)|when did)\b/i, tools: ['get_change_log'] },
  { test: /\b(schema|table|column|sql|query|database|db)\b/i, tools: ['describe_schema'] },
  {
    test: /\b(file|repo|code|route|api|endpoint|source)\b/i,
    tools: ['list_repo_files', 'read_repo_file', 'list_admin_api_routes', 'describe_admin_api_route', 'call_admin_api'],
  },
  { test: /\[attachment_id=|\b(attach(ed|ment)?|pdf|document|image|photo|screenshot|spreadsheet|excel|csv|sheet)\b/i, tools: ['read_attachment', 'extract_quotation_lines_from_attachment'] },
  {
    // One change to many products through Controls, and its undo.
    test: /\b(bulk|batch|mass|controls|discounts?|inflate|mark ?up|price (hike|increase|rise|drop|cut)|roll ?back|undo|revert|delist|(these|those|all|every|multiple|many|several|\d+) (\w+ )?products?|stock (sync|status)|gst (rate|slab)|low[- ]stock threshold|moq|minimum order|fragile|hazardous|flammable|oversized|warranty|return window|lead time|launch date|discontinue|legal declarations?|package (size|weight))\b|%\s*off\b/i,
    tools: ['find_products_for_bulk_update', 'propose_bulk_update_products', 'propose_rollback_bulk_update'],
  },
  {
    // One action on many customers (the customers list's bulk actions).
    test: /\b(bulk|batch|mass|all|these|those|every|many|several|\d+)\b.*\b(customers?|buyers?|accounts?|users?)\b|\b(customers?|buyers?|accounts?)\b.*\b(bulk|batch|mass|tag|untag|flag|deactivate|activate|suspend)\b/i,
    tools: ['search_customers', 'list_customers_by_tag', 'propose_bulk_customer_action'],
  },
  { test: /\b(enquir(y|ies)|inquir(y|ies)|leads?|indiamart|tradeindia|justdial)\b/i, tools: ['list_enquiries', 'propose_update_enquiry'] },
  { test: /\b(similar|recommend|like this|related)\b/i, tools: ['find_similar_products'] },
  { test: /\b(recent|latest|new)\b/i, tools: ['get_recent_customers', 'get_recent_products'] },
  {
    test: /\b(google ads|adwords|ads|roas|poas|cpc|ad spend|search terms?|negative keywords?|ad budget|campaign budget)\b/i,
    tools: [
      'ads_overview',
      'ads_top_campaigns',
      'ads_wasted_search_terms',
      'ads_products_without_stock',
      'ads_true_roas',
      'propose_pause_campaign',
      'propose_budget_change',
      'propose_add_negative_keyword',
    ],
  },
]

// Build the native tools array, selecting a query-relevant subset to keep the
// per-turn prompt small. Falls back to core-only when nothing matches.
function selectToolNames(userMessage: string, extra: string[], kit: AgentKit): Set<string> {
  const selected = new Set([...kit.coreTools, ...extra])
  for (const g of kit.toolGroups) {
    if (g.test.test(userMessage)) for (const t of g.tools) selected.add(t)
  }
  return selected
}

const allowedTool = (name: string, actor: AgentActor) => (toolAllowed(name, actor) ? getTool(name) : undefined)

// Only the tools the admin's role and scopes allow are offered at all.
function buildToolsDef(kit: AgentKit, actor: AgentActor, loc: PromptLocale, userMessage?: string, extra: string[] = []): AiToolDef[] {
  const allow = userMessage ? selectToolNames(userMessage, extra, kit) : null
  return kit.tools.flatMap(k => {
    const t = toolFor(k, loc)
    if (!t || !kit.toolAllowed(t.name, actor) || (allow && !allow.has(t.name))) return []
    return [{
      type: 'function' as const,
      function: {
        name: t.name,
        description: t.description,
        parameters: t.inputSchema as unknown as Record<string, unknown>,
      },
    }]
  })
}

// The store's country, currency and zone for its tools, amounts and dates; the controller's own kit stays India's.
async function turnLocale(kit: AgentKit): Promise<PromptLocale> {
  const { countryLocale, storeLocaleForPrompt } = await import('@/lib/catalog/brand')
  return kit.storeFlows ? storeLocaleForPrompt() : countryLocale()
}

async function buildSystemPromptWithDynamic(userMessage?: string): Promise<string> {
  let ragContext = ''
  // The RAG index holds only the platform store's records; a tenant's prompt must never carry them.
  if (userMessage && !(await resolveTenantId())) {
    try {
      const results = await findSimilar(userMessage, { limit: 12, minSimilarity: 0.3 })
      if (results.length > 0) {
        ragContext =
          '\n\n## STORE DATA CONTEXT\n' +
          'The following records from the store database are semantically relevant to this query. ' +
          'Use them to answer directly when the data is sufficient — only call a tool if you need fresher or more specific data.\n\n' +
          results.map(r => `[${r.source_table}:${r.source_id}] ${r.content}`).join('\n')
      }
    } catch {
      // RAG unavailable — fall through to tool-only mode
    }
  }
  const { currentBrandNameAsync, storeLocaleForPrompt } = await import('@/lib/catalog/brand')
  const [brand, loc] = await Promise.all([currentBrandNameAsync(), storeLocaleForPrompt()])
  return buildSystemPromptBody(ragContext, brand, loc)
}

// Shared by both prompts: the two meanings of "stock" the admin may be asking about.
const STOCK_RULES = `Stock status and inventory stock are different things. Never use one for the other.
- Stock status (stock_status: In Stock / Low Stock / Out of Stock, on products, variants and sub-variants) is what the store sells on: the storefront, the Google Merchant feed and Amazon all read it. Admins set it by hand, unless the product has inventory_sync on, which derives it from the units on hand and low_stock_threshold.
- Inventory stock (inventory_qty in tool results, inventory_quantity in SQL) is the units on hand. Purchase receipts, sales and adjustments change it, and inventory_transactions logs each change. For has_variants=true products the units live on the variants: the sum of active sub-variant inventory_quantity when there are sub-variants, else pv.inventory_quantity.
- With inventory_sync off they can differ on purpose: a made-to-order or dropshipped item can be In Stock with 0 units, and an item held back can be Out of Stock with units on hand. Point out a mismatch; don't change either unless asked.
- "Is it available / can customers buy it / is it in stock on the site" is about stock status. "How many do we have / what needs restocking / what is our stock worth" is about inventory stock. Say which one you mean, e.g. "Out of Stock on the store, 12 units on hand".
- propose_adjust_inventory changes units on hand only. Stock status follows it only when inventory_sync is on; otherwise it stays as set.`

function buildSystemPromptBody(dynamicList: string, brand: string, loc: PromptLocale): string {
  return `/no_think
You are the ${brand} admin assistant. You help store operators run their business.

## TOOL CALLING

You have access to a set of tools (declared to you natively). Call them via the native tool-calling
mechanism — do NOT write tool calls as text. When you need data or want to perform an action, invoke
the appropriate tool with its arguments. After each tool result you decide the next step. Max ${MAX_ITERATIONS}
tool calls per turn. When you are done, reply with the final answer in plain text (with a ui_blocks block
for any data display, as described below).

RULES (non-negotiable):
- You have ZERO knowledge of this store's data. Call a tool for EVERY data question.
- NEVER invent product names, SKUs, prices, stock, order numbers, or customer details.
- For any data request, call a tool first — do not answer from memory and do not say "I'll fetch" without calling a tool.
- Use ONLY values the tools returned. If a tool returns no results, say so — do not fill in from training.
- Mutating tools (those that change data) return {proposed:true} — when they do, tell the user "I've proposed this — review the action card."
- A message starting with "[Action update]" is sent by the panel when the admin approves or rejects action cards. Carry on with the plan: check a test call's result by reading the data back, then continue.
- Raw admin API: list_admin_api_routes (pathContains) → describe_admin_api_route → call_admin_api. Never guess a path or body field.
- If a tool returns {needs_choice:true}: write "Multiple matches — pick one above." and stop.
- If the user says "Use address id <uuid> ..." (from the address picker): call propose_create_quotation again with the same customerEmail and items, and pass addressId=<uuid>. Do NOT ask for confirmation — just call the tool.
- Be concise. Numbers and bullet points beat paragraphs. No filler. Never use emojis.
${dynamicList}

## DOMAIN RULES

Data queries:
- search_products → natural language describing the product or its use. NOT for filters like featured/low-stock/top-sellers — use run_sql_readonly for those (or list_featured_products for featured).
- run_sql_readonly → ad-hoc SELECTs. Use describe_schema first if unsure of column names. Tables: products, orders, order_items, users, categories, brands, campaigns, email_campaigns_sent.
- Time-based customer/order queries (joined today, last 48h, recent orders) MUST use run_sql_readonly with a WHERE created_at >= NOW() - INTERVAL filter. Exclude guest accounts: AND email NOT LIKE 'guest\_%@temporary.local'.
- Products with has_variants=true: price = the lowest among their active options, COALESCE(NULLIF(MIN(CASE WHEN sv.id IS NULL THEN pv.price ELSE sv.price END),0), p.base_price, 0) over product_variants pv LEFT JOIN product_sub_variants sv ON sv.variant_id = pv.id AND sv.is_active.

## STOCK

${STOCK_RULES}

Output format — use ui_blocks for any data display:
<ui_blocks>[
  {"type":"heading","value":"Title","level":2},
  {"type":"product_grid","products":[{"id":"<uuid>","name":"Name","sku":"SKU","price":1234,"stock_status":"In Stock","inventory_qty":5}]},
  {"type":"kv_pairs","pairs":[{"key":"Status","value":"Active"}]},
  {"type":"table","headers":["Col1","Col2"],"rows":[["a","b"]]},
  {"type":"order_list","orders":[{"id":"<uuid>","order_number":"ORD-001","status":"shipped","total":5000}]},
  {"type":"customer_list","customers":[{"id":"<uuid>","email":"x@y.com","name":"Name"}]},
  {"type":"callout","tone":"warn","message":"Note"},
  {"type":"card","title":"INV-0042","subtitle":"Acme Traders","icon":"invoice","entity":{"kind":"invoice","id":"<uuid>"},"badges":[{"label":"Unpaid","tone":"warn"}],"stats":[{"label":"Total","value":24975,"format":"${loc.isIndia ? 'inr' : 'money'}"}],"fields":[{"label":"Due","value":"2026-11-05","format":"date"}]}
]</ui_blocks>
- IDs must be real UUIDs from tool output — they become deep links.
- Numbers must be raw (no ${loc.sign}, no commas). price:1234 not "${loc.sign}1,234".
- 2+ products → always product_grid, never bullet lists.
- One record or summary of anything else (invoice, quotation, coupon, campaign, KPIs) → card; several → {"type":"cards","cards":[...]}.
- Free text outside ui_blocks renders above the blocks — use it for brief framing or questions only.

## QUOTATION FLOW — MANDATORY (violations waste all iterations)

## Attachments
A message with [attachment_id=... filename=... mime=...] carries a file. Read it with read_attachment (any PDF, scan, photo, Word, Excel/CSV, PowerPoint or text file). If it is a quotation request, use extract_quotation_lines_from_attachment and follow the quotation steps. Audio and video cannot be read: say so and ask the admin to type out what matters.

When the user asks to "prepare a quotation", "create a quote", or provides a list of items/tools/materials:
STEP 1 — Call match_quotation_items ONCE with ALL items packed into a single JSON array in the "lines" field.
         DO NOT call search_products for quotation items. DO NOT loop per item. ONE call, ALL lines.
STEP 2 — Wait for match_quotation_items result. It returns a quotation_resolver UI block automatically.
STEP 3 — If all lines are matched: call propose_create_quotation with the productIds from the result.
         If some are ambiguous: show the resolver block and ask the admin to confirm those lines first.
         If some are unmatched: show the resolver block and tell the admin which items were not found.
NEVER call search_products for items in a quotation request. NEVER call match_quotation_items more than once per turn.
${quotationUnitRules(loc)}

Marketing emails:
- "send featured products email" or "product announcement" → estimate_email_audience then propose_product_announcement_email. Single-address test: audience="test_only", testEmail=<address>. intro = ONE plain sentence. NO markdown.
- "send a broadcast email" / "mailer blast" → propose_send_mailer_broadcast. Use audience="test_only" + testEmail="addr" for a test send (NOT the legacy "test_only:email" colon format).
- "test campaign" (abandoned_cart / post_purchase / etc.) → send_test_email(campaignKind, toEmail). Valid kinds: abandoned_cart, abandoned_checkout, post_purchase, price_drop, restock, review_reminder, thank_you_for_your_purchase, winback_90, winback_180.
- CRITICAL: "featured_products" is NOT a valid campaignKind. NEVER pass it to send_test_email.

Currency: ${loc.currency} (${loc.sign}). Dates: ${loc.timeZone}.`
}

const QUOTATION_UNIT_RULES = `- Quantities are in selling units. A product can sell in units such as box (10 pcs) or pack (100 pcs); match_quotation_items lists each line's units with factor = pieces per unit. Pass the unit the customer wrote as "unit" on each line; a bare number means pieces.
- propose_create_quotation needs, per line: the exact variantId (and subVariantId when the variant has sub-variants), quantity in the chosen buyUnit, and buyUnit when the line has units. 50 pcs of a 10-pc box is quantity 5, buyUnit "box". If the pieces don't divide into whole units, or the customer didn't say which variant, ask; never round silently.
- Leave unitPrice and discountPct out unless the admin gives a price or discount: the tool prices like the quotation editor (MRP with the catalog discount, GST-inclusive per piece). "Extra 5% off" is extraDiscountPct; a custom price per piece is unitPrice.
- The tool fills the customer's name, phone, GSTIN and saved address from their account. Pass consignee fields only to override them; it reports anything still missing for finalising.`

const quotationUnitRules = (loc: PromptLocale): string =>
  loc.isIndia
    ? QUOTATION_UNIT_RULES
    : QUOTATION_UNIT_RULES.replace('MRP with the catalog discount, GST-inclusive per piece', 'the list price with the catalog discount, incl. tax, per piece').replace('phone, GSTIN and saved address', 'phone, tax ID and saved address')

const QUOTATION_TRIGGER_RE = /\b(prepare|create|make|generate|draft)\b.{0,20}\b(quotation|quote|rfq)\b/i
const BATCH_SIZE = 8

// Strip leading "N. " or "N) " or "N " list prefix
const LIST_PREFIX_RE = /^\s*\d+[\.\)]?\s+/

// Trailing qty+unit at end of line: "2 nos", "1 no.", "12 pkt", "50mtr each" etc.
// Must be preceded by whitespace so "48mm" doesn't match as qty=48 unit=mm
const TRAILING_QTY_RE =
  /\s+(\d+)\s*(no\.?s?|nos?\.?|pcs?\.?|pc\.?|units?|boxes?|box\.?|pkts?\.?|packets?|sets?|mtr\.?|m\.?|each|ea\.?)?\s*$/i

function parseItemLine(raw: string): { requestedText: string; qty: number; unit?: string } | null {
  if (!LIST_PREFIX_RE.test(raw)) return null
  let line = raw.replace(LIST_PREFIX_RE, '').trim()

  const qm = TRAILING_QTY_RE.exec(line)
  if (!qm) return null

  const qty = parseInt(qm[1], 10)
  const text = line.slice(0, qm.index).trim()

  if (!text || qty <= 0 || qty > 9999) return null
  return { requestedText: text, qty, ...(qm[2] ? { unit: normUnit(qm[2]) } : {}) }
}

function parseQuotationRequest(
  message: string
): { customerEmail: string; lines: Array<{ requestedText: string; qty: number; unit?: string }> } | null {
  if (!QUOTATION_TRIGGER_RE.test(message)) return null

  const emailRe = /\b[A-Za-z0-9._%+\-]+@[A-Za-z0-9.\-]+\.[A-Za-z]{2,}\b/
  const customerEmail = emailRe.exec(message)?.[0] ?? ''

  const lines: Array<{ requestedText: string; qty: number; unit?: string }> = []
  for (const raw of message.split('\n')) {
    const parsed = parseItemLine(raw)
    if (parsed) lines.push(parsed)
  }

  if (lines.length < 2) return null
  return { customerEmail, lines }
}

function parseUiBlocks(text: string): { blocks: any[]; remainder: string } {
  const re = /<ui_blocks>\s*([\s\S]*?)\s*<\/ui_blocks>/g
  let blocks: any[] = []
  let m
  while ((m = re.exec(text)) !== null) {
    try {
      const parsed = JSON.parse(m[1])
      if (Array.isArray(parsed)) blocks = blocks.concat(parsed)
      else if (parsed && Array.isArray(parsed.blocks)) blocks = blocks.concat(parsed.blocks)
    } catch {
      /* malformed ui_blocks JSON — skip */
    }
  }
  const remainder = text.replace(re, '').trim()
  return { blocks, remainder }
}

async function invokeAdminApiInternal(
  method: string,
  path: string,
  body: string | null,
  cookieHeader: string
): Promise<{ ok: boolean; status: number; body: unknown }> {
  try {
    const res = await internalFetch(path, {
      method,
      headers: {
        Cookie: cookieHeader,
        'Content-Type': 'application/json',
      },
      body: method === 'GET' || method === 'HEAD' ? undefined : body || undefined,
    })
    let parsed: unknown
    try {
      parsed = await res.json()
    } catch {
      parsed = await res.text().catch(() => null)
    }
    return { ok: res.ok, status: res.status, body: parsed }
  } catch (err: any) {
    return { ok: false, status: 0, body: { error: String(err?.message || err) } }
  }
}

// ── Claude path ────────────────────────────────────────────────────────────────

function buildClaudeSystemPrompt(brand: string, loc: PromptLocale): string {
  const today = new Date().toLocaleDateString(numberTagFor(loc.currency, 'en'), {
    timeZone: loc.timeZone,
    weekday: 'long',
    year: 'numeric',
    month: 'long',
    day: 'numeric',
  })
  return `You are the admin assistant for ${brand}, ${loc.isIndia ? 'an Indian e-commerce store' : `an e-commerce store in ${loc.country}`}. You work inside the store's admin panel for its operators: answering questions about products, inventory, orders, customers, marketing and ads, and preparing changes for them to approve.

Today is ${today} (${loc.timeZone}). Currency is ${loc.currency}.

## How to work
- You know nothing about this store's data except what tools return. Look it up before answering. Never invent product names, SKUs, prices, stock, order numbers or customer details; if a tool returns nothing, say so.
- Read before you write: check the current state with read tools before proposing any change.
- You cannot change data directly. Mutating tools (propose_* and the other action tools) only create a proposal that the admin approves in the UI. After proposing, say what you proposed and ask them to review the action card; never say a change was made.
- Run independent lookups in parallel. Prefer one well-scoped run_sql_readonly query over many single-record calls.
- If a tool fails, read the error, fix the input and retry once; otherwise explain briefly what failed.
- If a tool returns {needs_choice:true}, write "Multiple matches — pick one above." and stop.
- If the admin says "Use address id <uuid> ..." (from the address picker), call propose_create_quotation again with the same customerEmail and items plus addressId=<uuid>, without asking for confirmation.

## Action updates
When the admin approves or rejects your action cards, the panel sends a message for them that starts with "[Action update]": each action with its outcome and a short result or error. The admin didn't type it, so don't thank them or ask what to do next; carry on with the plan on your own. After a test call, read the data back to check it did what you meant, then go on with the next step. If it failed, read the error, fix the request and propose it again. If they rejected a change, drop it and ask what to do instead only when the plan can't go on without it.

## Raw admin API
Only when no dedicated tool covers the ask:
1. list_admin_api_routes with pathContains finds the route. Never guess a path: variant and sub-variant records have their own nested routes (.../variants/{variantId}/..., .../sub-variants/{subVariantId}/...), not a field on the product's route.
2. describe_admin_api_route for that method and path gives the query parameters and body schema. Build the body from it, field for field.
3. call_admin_api. An unknown route or method, or a body missing a required field, is refused with what to fix. A proposal with "warnings" has fields outside the route's schema: fix the body unless you know the route reads them.

## Data notes
- search_products: natural-language product search. For filters like featured, low stock or top sellers use run_sql_readonly (or list_featured_products).
- run_sql_readonly: ad-hoc SELECTs; call describe_schema first if unsure of columns. Main tables: products, product_variants, orders, order_items, users, categories, brands, campaigns, email_campaigns_sent.
- Time-based customer/order questions use run_sql_readonly with WHERE created_at >= NOW() - INTERVAL '...'. Exclude guest accounts: AND email NOT LIKE 'guest\\_%@temporary.local'.
- Products with has_variants=true: price = the lowest among their active options, COALESCE(NULLIF(MIN(CASE WHEN sv.id IS NULL THEN pv.price ELSE sv.price END),0), p.base_price, 0) over product_variants pv LEFT JOIN product_sub_variants sv ON sv.variant_id = pv.id AND sv.is_active.

## Stock
${STOCK_RULES}

## Answers
- Lead with the answer. Be concise: short sentences, bullets and numbers; no filler and no restating the question.
- Show records and lists with the render_ui tool, then add at most a sentence or two of text. Do not repeat in prose what render_ui shows. Copy values, ids and URLs only from tool results.
  - Lists of products, orders or customers: product_grid (2+ products), order_list, customer_list.
  - One record or summary of anything (an invoice, quotation, coupon, campaign, supplier, an order or customer in detail, KPIs for a period): card, with stats for the headline numbers, fields for the details, items for its lines, and actions to open it or ask the obvious next question. Several such records: cards.
  - Wide comparisons: table. Warnings and outcomes: callout. Related views of one subject: tabs.
  - Need several details before you can propose a change (a coupon, a campaign, a product edit)? Ask with one form block, prefilled with what you know, not a list of questions. One choice among a few matches: choice_picker.
  - Collect input before proposing: checklist (ticks), quantities (a number per row), date_range (a period for a report). Their answers come back as the admin's next message; nothing is written until you propose.
  - A history (status changes, scans, sends): timeline. Images a tool returned: gallery. Two to four records side by side: compare.
- Link records inline as [[product:<uuid>|Name]], [[order:<uuid>|ORD-001]], [[customer:<uuid>|Name]] or [[campaign:<kind>|Label]], using real ids from tool output only.
- Short markdown (bold, lists, \`code\`) is fine. Never use emojis.

## Attachments
A message with [attachment_id=... filename=... mime=...] carries a file. Read it with read_attachment (any PDF, scan, photo, Word, Excel/CSV, PowerPoint or text file). If it is a quotation request, use extract_quotation_lines_from_attachment and follow the quotation steps. Audio and video cannot be read: say so and ask the admin to type out what matters.

## Quotations
When the admin asks to prepare a quotation or gives a list of items:
1. Call match_quotation_items once with all items in one JSON array in "lines". Do not call search_products for quotation items and do not loop per item.
2. If every line matched, call propose_create_quotation with the matched products. If some are ambiguous or unmatched, the resolver block is shown automatically: tell the admin which lines need a choice or were not found.
Never call match_quotation_items more than once per turn.
${quotationUnitRules(loc)}

## Marketing emails
- "Send featured products" / product announcement: estimate_email_audience, then propose_product_announcement_email. For a single test address use audience="test_only" with testEmail. intro is one plain sentence, no markdown.
- Broadcast / mailer blast: propose_send_mailer_broadcast (audience="test_only" + testEmail for a test).
- Test a campaign (abandoned_cart, abandoned_checkout, post_purchase, price_drop, restock, review_reminder, thank_you_for_your_purchase, winback_90, winback_180): send_test_email(campaignKind, toEmail). "featured_products" is not a campaignKind.`
}

const ID_RE = /^[A-Za-z0-9_-]{1,128}$/

function clip(v: unknown, max: number): string {
  const s = typeof v === 'string' ? v : JSON.stringify(v ?? null)
  return s.length > max ? `${s.slice(0, max)}… [truncated ${s.length - max} chars]` : s
}

/** History as proper turns: assistant tool calls + their (truncated) results, then the reply. */
function claudeHistory(rows: Array<{ role: string; content: string; tool_calls?: unknown }>): AiChatMessage[] {
  const out: AiChatMessage[] = []
  rows.forEach((h, ri) => {
    if (h.role === 'user') {
      out.push({ role: 'user', content: actionUpdateForModel(h.content) ?? h.content })
      return
    }
    if (h.role !== 'assistant') return
    const calls = Array.isArray(h.tool_calls) ? (h.tool_calls as ToolCallRecord[]) : []
    if (calls.length) {
      const ids = calls.map((c, i) => (c.id && ID_RE.test(c.id) ? c.id : `hist_${ri}_${i}`))
      out.push({
        role: 'assistant',
        content: '',
        tool_calls: calls.map((c, i) => {
          const input = c.input && typeof c.input === 'object' ? c.input : {}
          return {
            id: ids[i],
            function: { name: c.tool, arguments: JSON.stringify(input).length > 2000 ? { omitted: true } : input },
          }
        }),
      })
      calls.forEach((c, i) =>
        out.push({
          role: 'tool',
          tool_call_id: ids[i],
          content: (c.isError ? 'Error: ' : '') + clip(c.output, HISTORY_TOOL_OUTPUT_CHARS),
        })
      )
    }
    if (h.content) out.push({ role: 'assistant', content: h.content })
  })
  return out
}

function resultPreview(out: unknown): string {
  return clip(out, 300)
}

async function ragContext(userMessage: string, tenantId: string | null): Promise<string> {
  // The RAG index holds only the platform store's records; a tenant's prompt must never carry them.
  if (tenantId) return ''
  try {
    const results = await findSimilar(userMessage, { limit: 12, minSimilarity: 0.3 })
    if (!results.length) return ''
    return (
      'Store records semantically related to this message (may be stale; call a tool for exact or fresh data):\n' +
      results.map(r => `[${r.source_table}:${r.source_id}] ${r.content}`).join('\n')
    )
  } catch {
    return ''
  }
}
export type AgentChannel = 'web' | 'whatsapp'

export interface TurnContext {
  admin: AgentActor
  conversationId: string
  userMessage: string
  pageContext: PageContext | null
  /** The admin session the call_admin_api tool's requests carry. */
  cookieHeader: string
  channel?: AgentChannel
  /** The assistant's toolkit; the store admin's when absent. */
  kit?: AgentKit
}

interface Proposal {
  id: string
  kind: string
  payload: any
  confirmation: string
  /** Preview surfaces, drawn inside the confirmation card. */
  blocks?: A2uiBlock[]
}

function proposal(id: string, change: { kind: string; payload: any; confirmation: string }, out: unknown, loc: PromptLocale): Proposal {
  const blocks = previewBlocks(out, loc)
  const { kind, payload, confirmation } = change
  return { id, kind, payload, confirmation, ...(blocks.length ? { blocks } : {}) }
}

export async function runTurn(ctx: TurnContext, emit: Emit | null, signal: AbortSignal | undefined): Promise<TurnResult> {
  const { admin, conversationId, pageContext, cookieHeader } = ctx
  // The panel's action update reaches the model, tool gating and RAG as plain text.
  const update = actionUpdateForModel(ctx.userMessage)
  const userMessage = update ?? ctx.userMessage
  const kit = ctx.kit ?? STORE_KIT
  const loc = await turnLocale(kit)
  const wa = ctx.channel === 'whatsapp'
  const actor: AgentActor = { adminId: admin.adminId, role: admin.role, scopes: admin.scopes }
  const send: Emit = emit ?? (() => {})
  const done = (body: Record<string, unknown>): TurnResult => ({ status: 200, body })

  // Short-circuit: bypass LLM entirely for quotation confirmation from the resolver UI
  if (!wa && kit.storeFlows && userMessage.startsWith('__quotation_confirm__')) {
    try {
      const itemsJson = userMessage.slice('__quotation_confirm__'.length)
      const allItems: Array<{
        productId?: string
        quantity: number
        variantId?: string
        subVariantId?: string
        skipped?: boolean
        requestedText?: string
      }> = JSON.parse(itemsJson)
      const items = allItems.filter(i => !i.skipped) as Array<{
        productId: string
        quantity: number
        variantId?: string
        subVariantId?: string
      }>
      const skippedItems = allItems.filter(i => i.skipped)

      const priorMessages = await queryMany<{ role: string; content: string }>(
        `SELECT role, content FROM admin_agent_messages
         WHERE conversation_id = $1 AND role = 'user'
         ORDER BY created_at ASC`,
        [conversationId]
      )
      const emailRe = /\b[A-Za-z0-9._%+\-]+@[A-Za-z0-9.\-]+\.[A-Za-z]{2,}\b/
      const customerEmail = priorMessages.map(m => emailRe.exec(m.content)?.[0]).filter(Boolean)[0] ?? ''

      const proposeTool = allowedTool('propose_create_quotation', actor)
      if (!proposeTool || !customerEmail || items.length === 0) {
        const reason = !proposeTool
          ? `your role (${storeRoleLabel(actor.role)}) can't create quotations`
          : !customerEmail
            ? 'customer email not found in conversation history'
            : skippedItems.length > 0
              ? `all ${skippedItems.length} items were skipped — no products to quote`
              : 'no items'
        await query(
          `INSERT INTO admin_agent_messages (admin_id, conversation_id, role, content, tool_calls, ui_blocks, proposed_actions, pickers)
           VALUES ($1, $2, 'assistant', $3, '[]'::jsonb, '[]'::jsonb, '[]'::jsonb, '[]'::jsonb)`,
          [admin.adminId, conversationId, `Could not confirm quotation: ${reason}.`]
        )
        return done({
          conversationId,
          message: `Could not confirm quotation: ${reason}.`,
          uiBlocks: [],
          toolCalls: [],
          proposedActions: [],
          pickers: [],
          provider: '',
          model: '',
        })
      }

      const proposeOut = (await proposeTool.handler({ customerEmail, items: JSON.stringify(items) }, actor)) as any
      const toolCallRecords: ToolCallRecord[] = [
        {
          tool: 'propose_create_quotation',
          input: { customerEmail, items: JSON.stringify(items) },
          output: proposeOut,
        },
      ]
      const proposedActions: Proposal[] = []

      // Address (or other) disambiguation required — surface picker to admin
      if (proposeOut?.needs_choice === true) {
        const pickerNote = proposeOut.note || `Multiple ${proposeOut.choice_kind} options — pick one`
        const pickerMsg = `Multiple addresses found — please pick one above.`
        await query(
          `INSERT INTO admin_agent_messages (admin_id, conversation_id, role, content, tool_calls, ui_blocks, proposed_actions, pickers)
           VALUES ($1, $2, 'assistant', $3, $4::jsonb, '[]'::jsonb, '[]'::jsonb, $5::jsonb)`,
          [
            admin.adminId,
            conversationId,
            pickerMsg,
            JSON.stringify(toolCallRecords),
            JSON.stringify([{ choice_kind: proposeOut.choice_kind, options: proposeOut.options, note: pickerNote }]),
          ]
        )
        return done({
          conversationId,
          message: pickerMsg,
          uiBlocks: [],
          toolCalls: toolCallRecords,
          proposedActions: [],
          pickers: [{ choice_kind: proposeOut.choice_kind, options: proposeOut.options, note: pickerNote }],
          provider: '',
          model: '',
        })
      }

      if (proposeOut?.proposed === true) {
        const inserted = await queryOne<{ id: string }>(
          `INSERT INTO admin_agent_actions (admin_id, conversation_id, kind, payload, status)
           VALUES ($1, $2, $3, $4::jsonb, 'proposed')
           RETURNING id`,
          [admin.adminId, conversationId, proposeOut.kind, JSON.stringify(proposeOut.payload)]
        )
        if (inserted) proposedActions.push(proposal(inserted.id, proposeOut, proposeOut, loc))
      }

      const skippedNote =
        skippedItems.length > 0
          ? ` ${skippedItems.length} item${skippedItems.length > 1 ? 's' : ''} skipped: ${skippedItems.map(s => s.requestedText).join(', ')}.`
          : ''
      const finalText =
        proposeOut?.proposed === true
          ? `Quotation ready — review the proposal below.${skippedNote}`
          : [proposeOut?.summary || 'Could not create quotation.', proposeOut?.hint].filter(Boolean).join(' ')
      await query(
        `INSERT INTO admin_agent_messages (admin_id, conversation_id, role, content, tool_calls, ui_blocks, proposed_actions, pickers)
         VALUES ($1, $2, 'assistant', $3, $4::jsonb, '[]'::jsonb, $5::jsonb, '[]'::jsonb)`,
        [admin.adminId, conversationId, finalText, JSON.stringify(toolCallRecords), JSON.stringify(proposedActions)]
      )
      return done({
        conversationId,
        message: finalText,
        uiBlocks: [],
        toolCalls: toolCallRecords,
        proposedActions,
        pickers: [],
        provider: '',
        model: '',
      })
    } catch (e: any) {
      return { status: 500, body: { error: `Quotation confirm failed: ${String(e?.message || e)}` } }
    }
  }

  // Short-circuit: parse numbered-list quotation requests server-side, batch through match_quotation_items
  const parsedQuotation = kit.storeFlows && !update ? parseQuotationRequest(userMessage) : null
  if (parsedQuotation && parsedQuotation.lines.length > 0) {
    const { customerEmail, lines } = parsedQuotation
    const matchTool = allowedTool('match_quotation_items', actor)
    if (matchTool) {
      try {
        // Run in batches to avoid embedding query bloat
        const allLines: any[] = []
        for (let i = 0; i < lines.length; i += BATCH_SIZE) {
          const batch = lines.slice(i, i + BATCH_SIZE)
          const batchOut = (await matchTool.handler({ lines: JSON.stringify(batch) }, actor)) as any
          if (batchOut?.ok && Array.isArray(batchOut.data?.lines)) {
            allLines.push(...batchOut.data.lines)
          } else {
            // batch failed — fall through to LLM
            allLines.length = 0
            break
          }
        }

        if (allLines.length > 0) {
          const counts = { matched: 0, ambiguous: 0, unmatched: 0 }
          for (const l of allLines) counts[l.status as 'matched' | 'ambiguous' | 'unmatched']++

          const resolverBlock = {
            type: 'quotation_resolver',
            lines: allLines,
            counts,
          }

          const toolCallRecords: ToolCallRecord[] = [
            {
              tool: 'match_quotation_items',
              input: { lines: JSON.stringify(lines) },
              output: { ok: true, data: { lines: allLines, counts } },
            },
          ]
          const finalUiBlocks = [resolverBlock]
          const proposedActions: Proposal[] = []
          let finalText = ''

          // All matched — auto-propose
          // All matched with no variant or unit left to choose — auto-propose
          const autoItems = customerEmail ? autoQuotationItems(allLines) : null
          if (autoItems) {
            const proposeTool = allowedTool('propose_create_quotation', actor)
            if (proposeTool) {
              const items = autoItems
              const proposeOut = (await proposeTool.handler({ customerEmail, items: JSON.stringify(items) }, actor)) as any
              toolCallRecords.push({
                tool: 'propose_create_quotation',
                input: { customerEmail, items: JSON.stringify(items) },
                output: proposeOut,
              })
              if (proposeOut?.proposed === true) {
                const inserted = await queryOne<{ id: string }>(
                  `INSERT INTO admin_agent_actions (admin_id, conversation_id, kind, payload, status)
                   VALUES ($1, $2, $3, $4::jsonb, 'proposed') RETURNING id`,
                  [admin.adminId, conversationId, proposeOut.kind, JSON.stringify(proposeOut.payload)]
                )
                if (inserted) proposedActions.push(proposal(inserted.id, proposeOut, proposeOut, loc))
                finalText = 'All items matched. Review the quotation proposal below.'
              }
            }
          } else {
            const parts = []
            if (counts.matched > 0) parts.push(`${counts.matched} matched`)
            if (counts.ambiguous > 0) parts.push(`${counts.ambiguous} need review`)
            if (counts.unmatched > 0) parts.push(`${counts.unmatched} not found`)
            finalText =
              parts.join(' · ') +
              '. ' +
              (counts.ambiguous > 0
                ? 'Select the correct product for ambiguous items above.'
                : counts.unmatched > 0
                  ? 'Some items could not be matched to catalog products.'
                  : 'Pick the variant and selling unit for each item above, then confirm.')
          }

          await query(
            `INSERT INTO admin_agent_messages (admin_id, conversation_id, role, content, tool_calls, ui_blocks, proposed_actions, pickers)
             VALUES ($1, $2, 'assistant', $3, $4::jsonb, $5::jsonb, $6::jsonb, '[]'::jsonb)`,
            [
              admin.adminId,
              conversationId,
              finalText,
              JSON.stringify(toolCallRecords),
              JSON.stringify(finalUiBlocks),
              JSON.stringify(proposedActions),
            ]
          )
          return done({
            conversationId,
            message: finalText,
            uiBlocks: finalUiBlocks,
            toolCalls: toolCallRecords,
            proposedActions,
            pickers: [],
            provider: '',
            model: '',
          })
        }
      } catch {
        // fall through to LLM path
      }
    }
  }


  const tenantId = await resolveTenantId().catch(() => null)
  let claude = false
  try {
    claude = (await activeTextProvider()) === 'anthropic'
  } catch {
    claude = false
  }

  const history = await kit.loadHistory(conversationId, HISTORY_TRUNCATE)

  const messages: AiChatMessage[] = []
  if (claude) {
    // Stable system prompt (cached across turns); per-turn RAG rides on the latest user message.
    messages.push({
      role: 'system',
      content: `${await kit.claudePrompt()}\n\n## Who you are working for\n${kit.describeCapabilities(actor, loc)}`,
    })
    messages.push(...claudeHistory(history))
    const rag = kit.storeFlows && !update ? await ragContext(userMessage, tenantId) : ''
    const lastUser = [...messages].reverse().find(m => m.role === 'user')
    if (rag && lastUser) lastUser.content += `\n\n<store_context>\n${rag}\n</store_context>`
  } else {
    messages.push({
      role: 'system',
      content: `${await kit.plainPrompt(update ? '' : userMessage)}\n\n## WHO YOU ARE WORKING FOR\n${kit.describeCapabilities(actor, loc)}`,
    })
    for (const h of history) {
      if (h.role === 'user') messages.push({ role: 'user', content: actionUpdateForModel(h.content) ?? h.content })
      else if (h.role === 'assistant') messages.push({ role: 'assistant', content: h.content })
    }
  }
  if (wa) messages[0].content += `\n\n${WHATSAPP_RULES}`
  const note = pageContextNote(pageContext)
  const latestUser = note ? [...messages].reverse().find(m => m.role === 'user') : undefined
  if (latestUser) latestUser.content += note

  const onPage = pageTools(pageContext)
  const forChannel = (defs: AiToolDef[]) => (wa ? defs.filter(d => !WHATSAPP_HIDDEN_TOOLS.has(d.function.name)) : defs)
  let toolsDef = claude
    ? wa
      ? forChannel(buildToolsDef(kit, actor, loc))
      : [...buildToolsDef(kit, actor, loc), renderUiTool(loc)]
    : forChannel(buildToolsDef(kit, actor, loc, userMessage, onPage))
  let maxIterations = claude ? CLAUDE_MAX_ITERATIONS : MAX_ITERATIONS
  const toolCallRecords: ToolCallRecord[] = []
  const proposedActions: Proposal[] = []
  const pickers: Array<{
    choice_kind: string
    options: Array<{ id: string; label: string; sublabel?: string }>
    note?: string
  }> = []
  let finalText = ''
  let finalUiBlocks: DisplayBlock[] = []
  let provider = ''
  let model = ''
  let done2 = false
  let stopped = false
  let streamedText = ''
  const usage = { promptTokens: 0, completionTokens: 0, priceInr: 0, calls: 0 }

  // Surfaces stream as their A2UI messages; the quotation resolver is still a block of its own.
  const addUi = (blocks: DisplayBlock[]) => {
    finalUiBlocks = finalUiBlocks.concat(blocks)
    for (const b of blocks) {
      if (isA2uiBlock(b)) b.messages.forEach(m => send('a2ui', m))
      else send('ui_blocks', { blocks: [b] })
    }
  }
  const addAction = (a: Proposal) => {
    proposedActions.push(a)
    send('proposed_action', a)
  }
  const earlierCalls = history.flatMap(h => (Array.isArray(h.tool_calls) ? (h.tool_calls as ToolCallRecord[]) : []))
  const uiContext = () => renderContext(toolCallRecords, earlierCalls, userMessage, loc)
  const toolMessage = (id: string, content: string) => messages.push({ role: 'tool', tool_call_id: id, content })
  const outChars = () => (claude ? CLAUDE_TOOL_OUTPUT_CHARS : TOOL_OUTPUT_CHARS)

  try {
    for (let iter = 0; iter < maxIterations && !done2; iter++) {
      if (signal?.aborted) {
        stopped = true
        break
      }
      send('iteration', { n: iter })
      streamedText = ''
      const chatReq = {
        feature: kit.aiFeature,
        modelHint: 'agent' as const,
        jsonMode: false,
        temperature: 0.2,
        maxTokens: claude ? CLAUDE_MAX_TOKENS : 1200,
        messages,
        tools: toolsDef,
      }
      const r: AiChatResponse = emit
        ? await aiChatStream(chatReq, {
            signal,
            onEvent: e => {
              if (e.type === 'text') {
                streamedText += e.text
                send('text', { text: e.text })
              } else if (e.type === 'tool_call') send('tool_pending', { id: e.id, name: e.name })
            },
          })
        : await aiChat(chatReq)
      provider = r.provider
      model = r.model
      usage.calls++
      usage.promptTokens += Number(r.usage?.promptTokens ?? 0)
      usage.completionTokens += Number(r.usage?.completionTokens ?? 0)
      usage.priceInr += await chatPriceInr(chatReq, r).catch(() => 0)

      // The gateway failed over to Ollama: fall back to the gated tool set and short loop.
      if (claude && r.provider !== 'anthropic') {
        claude = false
        toolsDef = forChannel(buildToolsDef(kit, actor, loc, userMessage, onPage))
        maxIterations = Math.min(maxIterations, iter + MAX_ITERATIONS)
      }

      // No native tool calls — the model's prose is the final answer.
      if (!r.toolCalls || r.toolCalls.length === 0) {
        const ui = parseUiBlocks(r.content)
        finalText = ui.remainder
        if (ui.blocks.length) addUi(renderUi({ blocks: ui.blocks }, uiContext()).blocks)
        break
      }

      const calls = r.toolCalls.map((tc, i) => ({ ...tc, id: tc.id || `call_${iter}_${i}` }))
      // Record the assistant's tool-call turn (with Claude's raw blocks) for the next iteration.
      messages.push({
        role: 'assistant',
        content: r.content || '',
        tool_calls: calls.map(tc => ({ id: tc.id, function: { name: tc.name, arguments: tc.arguments } })),
        providerState: r.providerState,
      })

      for (const tc of calls) {
        if (done2) break
        const parsed = tc.arguments || {}
        const started = Date.now()
        send('tool_start', { id: tc.id, name: tc.name, input: parsed })
        const record = (rec: Omit<ToolCallRecord, 'id' | 'durationMs'>) => {
          const full: ToolCallRecord = { ...rec, id: tc.id, durationMs: Date.now() - started }
          toolCallRecords.push(full)
          send('tool_end', {
            id: tc.id,
            name: tc.name,
            ok: !full.isError,
            preview: resultPreview(full.output),
            durationMs: full.durationMs,
          })
          return full
        }

        if (tc.name === 'render_ui') {
          const ui = renderUi(parsed, uiContext())
          addUi(ui.blocks)
          const result = { ok: ui.blocks.length > 0, rendered: ui.blocks.length, ...(ui.errors.length ? { errors: ui.errors } : {}) }
          record({ tool: tc.name, input: { surfaces: ui.blocks.length }, output: result, isError: !result.ok })
          toolMessage(tc.id, JSON.stringify(result))
          continue
        }

        const known = kit.getTool(tc.name)
        const tool = known && toolFor(known, loc)
        if (!tool || !kit.toolAllowed(tc.name, actor) || (wa && WHATSAPP_HIDDEN_TOOLS.has(tc.name))) {
          const err = !known
            ? `Unknown tool: ${tc.name}`
            : !tool
              ? `${tc.name} is only for stores in India`
              : `${tc.name} is not available to your role (${storeRoleLabel(actor.role)})`
          record({ tool: tc.name, input: parsed, output: err, isError: true })
          toolMessage(tc.id, err)
          continue
        }

        if (tool.mutating && proposedActions.length >= MAX_PROPOSALS_PER_TURN) {
          const err = `Limit reached: ${MAX_PROPOSALS_PER_TURN} changes per answer. Stop proposing; tell the admin to approve these or narrow the list first.`
          record({ tool: tc.name, input: parsed, output: err, isError: true })
          toolMessage(tc.id, err)
          continue
        }

        try {
          const out = await tool.handler(parsed, actor)

          if (out && typeof out === 'object' && (out as any).marker === '__call_admin_api_immediate__') {
            const o = out as any
            const apiOut = await invokeAdminApiInternal(o.method, o.path, null, cookieHeader)
            record({ tool: tc.name, input: parsed, output: apiOut, isError: !apiOut.ok })
            toolMessage(tc.id, clip(apiOut, outChars()))
          } else if (tool.mutating && out && typeof out === 'object' && (out as any).proposed === true) {
            const o = out as any
            const inserted = await queryOne<{ id: string }>(
              `INSERT INTO admin_agent_actions (admin_id, conversation_id, kind, payload, status)
               VALUES ($1, $2, $3, $4::jsonb, 'proposed')
               RETURNING id`,
              [admin.adminId, conversationId, o.kind, JSON.stringify(o.payload)]
            )
            if (inserted) addAction(proposal(inserted.id, o, o, loc))
            record({ tool: tc.name, input: parsed, output: out })
            toolMessage(tc.id, clip({ ...o, action_id: inserted?.id }, outChars()))
          } else if (
            tool.mutating &&
            out &&
            typeof out === 'object' &&
            (out as any).ok === true &&
            (out as any).action &&
            typeof (out as any).action === 'object'
          ) {
            const o = out as any
            const a = o.action as { kind: string; payload: Record<string, unknown>; confirmation: string }
            const inserted = await queryOne<{ id: string }>(
              `INSERT INTO admin_agent_actions (admin_id, conversation_id, kind, payload, status)
               VALUES ($1, $2, $3, $4::jsonb, 'proposed')
               RETURNING id`,
              [admin.adminId, conversationId, a.kind, JSON.stringify(a.payload)]
            )
            if (inserted) addAction(proposal(inserted.id, a, o, loc))
            record({ tool: tc.name, input: parsed, output: out })
            toolMessage(tc.id, clip({ ...o, action_id: inserted?.id }, outChars()))
          } else if (out && typeof out === 'object' && (out as any).needs_choice === true) {
            const o = out as any
            const picker = { choice_kind: o.choice_kind, options: o.options || [], note: o.note }
            pickers.push(picker)
            send('picker', picker)
            record({ tool: tc.name, input: parsed, output: out })
            toolMessage(tc.id, clip(out, 4000))
          } else {
            record({ tool: tc.name, input: parsed, output: out })
            // Show any blocks the tool embedded (a callout, or the resolver from match_quotation_items)
            const embedded = (out as any)?.uiBlocks ?? (out as any)?.ui_blocks
            if (Array.isArray(embedded)) addUi(checkedBlocks(embedded, 'server', undefined, loc).blocks)
            toolMessage(tc.id, clip(out, outChars()))

            // Deterministic quotation advance: if match_quotation_items resolved all lines, auto-call propose_create_quotation
            const items =
              tc.name === 'match_quotation_items' && (out as any)?.ok === true && Array.isArray((out as any).data?.lines)
                ? autoQuotationItems((out as any).data.lines)
                : null
            if (items) {

              // Extract customer email from any user message in this conversation
              const emailRe = /\b[A-Za-z0-9._%+\-]+@[A-Za-z0-9.\-]+\.[A-Za-z]{2,}\b/
              const customerEmail =
                messages
                  .filter(m => m.role === 'user')
                  .map(m => emailRe.exec(m.content)?.[0])
                  .filter(Boolean)[0] ?? ''

              const proposeTool = allowedTool('propose_create_quotation', actor)
              if (proposeTool && customerEmail) {
                const autoStarted = Date.now()
                try {
                  const proposeOut = await proposeTool.handler(
                    {
                      customerEmail,
                      items: JSON.stringify(items),
                    },
                    actor
                  )
                  toolCallRecords.push({
                    id: `${tc.id}_propose`,
                    tool: 'propose_create_quotation',
                    input: { customerEmail, items: JSON.stringify(items) },
                    output: proposeOut,
                    durationMs: Date.now() - autoStarted,
                  })
                  if (proposeOut && typeof proposeOut === 'object' && (proposeOut as any).proposed === true) {
                    const o = proposeOut as any
                    const inserted = await queryOne<{ id: string }>(
                      `INSERT INTO admin_agent_actions (admin_id, conversation_id, kind, payload, status)
                       VALUES ($1, $2, $3, $4::jsonb, 'proposed')
                       RETURNING id`,
                      [admin.adminId, conversationId, o.kind, JSON.stringify(o.payload)]
                    )
                    if (inserted) addAction(proposal(inserted.id, o, o, loc))
                  }
                } catch {
                  /* proposal failed; the resolver block still shows */
                }
                // All done deterministically — no need for another LLM turn
                done2 = true
                if (!finalText) finalText = 'All items matched. Review the quotation proposal below.'
              }
            }
          }
        } catch (err: any) {
          const msg = String(err?.message || err)
          record({ tool: tc.name, input: parsed, output: msg, isError: true })
          toolMessage(tc.id, `Error: ${msg}`)
        }
      }
    }
  } catch (err: any) {
    if (signal?.aborted) {
      stopped = true
    } else {
      // No model could answer: an explicit "unavailable", never provider internals or a stand-in reply.
      return assistantFailure(err)
    }
  }

  if (stopped) {
    const partial = parseUiBlocks(streamedText).remainder
    finalText = `${finalText || partial}${finalText || partial ? '\n\n' : ''}_(stopped)_`
  } else if (!finalText && finalUiBlocks.length === 0 && !done2) {
    finalText =
      'I ran into the iteration limit before reaching a final answer. Try a simpler question or break it into steps.'
  }

  if (wa && pickers.length) {
    const lists = pickers.map(p => p.options.slice(0, 10).map((o, i) => `${i + 1}) ${o.label}${o.sublabel ? ` (${o.sublabel})` : ''}`).join('\n'))
    finalText = `${finalText}\n\n${lists.join('\n\n')}\n\nReply with the number.`.trim()
  }

  await kit.saveReply(actor, conversationId, { content: finalText, toolCalls: toolCallRecords, uiBlocks: finalUiBlocks, proposedActions, pickers })

  return done({
    conversationId,
    message: finalText,
    uiBlocks: finalUiBlocks,
    toolCalls: toolCallRecords,
    proposedActions,
    pickers,
    provider,
    model,
    // priceInr: the turn's wallet debits (one 'AI: Admin agent' ledger row per call), for every store.
    usage: {
      promptTokens: usage.promptTokens,
      completionTokens: usage.completionTokens,
      calls: usage.calls,
      priceInr: Math.round(usage.priceInr * 100) / 100,
    },
    ...(stopped ? { stopped: true } : {}),
  })
}

async function storeHistory(conversationId: string, limit: number): Promise<HistoryRow[]> {
  return queryMany<HistoryRow>(
    `SELECT role, content, tool_calls FROM (
       SELECT role, content, tool_calls, created_at FROM admin_agent_messages
        WHERE conversation_id = $1
        ORDER BY created_at DESC
        LIMIT $2
     ) h ORDER BY created_at ASC`,
    [conversationId, limit]
  )
}

/** The store admin's assistant: what runTurn uses when a turn brings no kit. */
export const STORE_KIT: AgentKit = {
  id: 'store',
  aiFeature: 'admin_agent',
  storeFlows: true,
  tools: TOOLS,
  getTool,
  toolAllowed,
  describeCapabilities: describeActorCapabilities,
  coreTools: CORE_TOOLS,
  toolGroups: TOOL_GROUPS,
  claudePrompt: async () => {
    const { currentBrandNameAsync, storeLocaleForPrompt } = await import('@/lib/catalog/brand')
    const [brand, loc] = await Promise.all([currentBrandNameAsync(), storeLocaleForPrompt()])
    return buildClaudeSystemPrompt(brand, loc)
  },
  plainPrompt: buildSystemPromptWithDynamic,
  loadHistory: storeHistory,
  async saveReply(actor, conversationId, r) {
    await query(
      `INSERT INTO admin_agent_messages (admin_id, conversation_id, role, content, tool_calls, ui_blocks, proposed_actions, pickers)
       VALUES ($1, $2, 'assistant', $3, $4::jsonb, $5::jsonb, $6::jsonb, $7::jsonb)`,
      [actor.adminId, conversationId, r.content, JSON.stringify(r.toolCalls), JSON.stringify(r.uiBlocks), JSON.stringify(r.proposedActions), JSON.stringify(r.pickers)]
    )
  },
}
