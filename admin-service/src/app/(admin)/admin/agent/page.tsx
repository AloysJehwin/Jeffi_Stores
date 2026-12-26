'use client'

import { useEffect, useState, Suspense } from 'react'
import { useRouter } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { Bot, MessageSquare, Slash, LayoutGrid, BarChart3, Plus, History, Users } from 'lucide-react'
import AgentChatPanel, { chatTitle } from '@/components/admin/agent/AgentChatPanel'
import { useAdminAgent } from '@/contexts/AdminAgentContext'
import { useAdminHost } from '@/contexts/AdminHostContext'
import { useStoreIsIndia } from '@/hooks/useStoreIsIndia'
import { ap } from '@/lib/shared/admin-path'
import { RequireWrite } from '@/contexts/AdminScopesContext'
import { TabActionsHost, Tabs } from '@/components/admin/channels/ui'
import AgentOverview from './_components/AgentOverview'
import { PageHeader } from '@/components/admin/kit/layout'
import { badgeCls } from '@/components/admin/kit/tones'

const SLASH_COMMANDS = [
  {
    command: '/find-customer',
    example: '/find-customer asha@example.com',
    id: 'findCustomer',
  },
  { command: '/products-top', example: '/products-top', id: 'productsTop' },
  {
    command: '/restock-suggestions',
    example: '/restock-suggestions',
    id: 'restock',
  },
  {
    command: '/stuck-shipments',
    example: '/stuck-shipments',
    id: 'stuckShipments',
  },
  { command: '/campaign-stats', example: '/campaign-stats', id: 'campaignStats' },
]

// Prompts and slash examples go to the model, so they stay English.
// i18n-keys: admin.customers.agent.slash.*
// i18n-keys: admin.customers.agent.group.*
// i18n-keys: admin.customers.agent.tool.*
interface ToolEntry {
  name: string
  mutating: boolean
  prompt: string
  /** The assistant has it in an Indian store only (`abroad: null` in its tool list). */
  indiaOnly?: boolean
}
interface ToolGroup {
  id: string
  tools: ToolEntry[]
}

const TOOL_GROUPS: ToolGroup[] = [
  {
    id: 'catalog',
    tools: [
      {
        name: 'search_products',
        mutating: false,
        prompt: 'Search products for:',
      },
      {
        name: 'get_product',
        mutating: false,
        prompt: 'Get product details for:',
      },
      {
        name: 'get_product_variants',
        mutating: false,
        prompt: 'Show variants for product id:',
      },
      {
        name: 'find_similar_products',
        mutating: false,
        prompt: 'Find products similar to product id:',
      },
      {
        name: 'get_recent_products',
        mutating: false,
        prompt: 'Show me the 10 most recently added products',
      },
      {
        name: 'get_featured_products',
        mutating: false,
        prompt: 'Show me all featured products',
      },
      {
        name: 'get_low_stock_products',
        mutating: false,
        prompt: 'Show me products with stock <= 5, sorted by how much they sold in the last 30 days',
      },
      {
        name: 'list_featured_products',
        mutating: false,
        prompt: 'List all featured products',
      },
      {
        name: 'list_inventory_low',
        mutating: false,
        prompt: 'List products below their low-stock threshold',
      },
      {
        name: 'get_product_full',
        mutating: false,
        prompt: 'Get full product details including variants for:',
      },
      {
        name: 'list_brands',
        mutating: false,
        prompt: 'List all brands',
      },
      {
        name: 'get_brand',
        mutating: false,
        prompt: 'Get brand details for:',
      },
      {
        name: 'list_categories',
        mutating: false,
        prompt: 'List all categories',
      },
      {
        name: 'get_category',
        mutating: false,
        prompt: 'Get category details for:',
      },
      {
        name: 'propose_create_product',
        mutating: true,
        prompt: 'Propose creating a new product with name:',
      },
      {
        name: 'propose_update_product',
        mutating: true,
        prompt: 'Propose updating product:',
      },
      {
        name: 'propose_adjust_inventory',
        mutating: true,
        prompt: 'Propose adjusting inventory for product:',
      },
      {
        name: 'propose_set_product_featured',
        mutating: true,
        prompt: 'Propose setting product featured status for:',
      },
      {
        name: 'propose_create_brand',
        mutating: true,
        prompt: 'Propose creating a new brand:',
      },
      {
        name: 'find_products_for_bulk_update',
        mutating: false,
        prompt: 'Find products for a bulk update:',
      },
      {
        name: 'propose_bulk_update_products',
        mutating: true,
        prompt: 'Propose a bulk update on products:',
      },
      {
        name: 'propose_rollback_bulk_update',
        mutating: true,
        prompt: 'Undo the last bulk change from Controls history',
      },
    ],
  },
  {
    id: 'orders',
    tools: [
      {
        name: 'get_recent_orders',
        mutating: false,
        prompt: 'Show me orders from the last 7 days',
      },
      {
        name: 'get_order',
        mutating: false,
        prompt: 'Get order details for order number:',
      },
      {
        name: 'search_customers',
        mutating: false,
        prompt: 'Search for customer:',
      },
      {
        name: 'get_customer',
        mutating: false,
        prompt: 'Get customer profile for email:',
      },
      {
        name: 'find_customer_orders',
        mutating: false,
        prompt: 'Show me all orders for customer:',
      },
      {
        name: 'mark_order_shipped',
        mutating: true,
        prompt: 'Mark order as shipped — order number:',
      },
      {
        name: 'propose_order_delay_email',
        mutating: true,
        prompt: 'Send delay notification for order:',
      },
      {
        name: 'propose_update_order_status',
        mutating: true,
        prompt: 'Update status for order:',
      },
    ],
  },
  {
    id: 'billing',
    tools: [
      {
        name: 'list_quotations',
        mutating: false,
        prompt: 'List recent quotations',
      },
      {
        name: 'get_quotation',
        mutating: false,
        prompt: 'Get quotation details for:',
      },
      {
        name: 'list_invoices',
        mutating: false,
        prompt: 'List recent invoices',
      },
      {
        name: 'get_invoice',
        mutating: false,
        prompt: 'Get invoice details for:',
      },
      {
        name: 'list_cash_sales',
        mutating: false,
        prompt: 'List recent cash sales',
      },
      {
        name: 'get_cash_sale',
        mutating: false,
        prompt: 'Get cash sale details for:',
      },
      {
        name: 'match_quotation_items',
        mutating: false,
        prompt: 'Match these items to products:',
      },
      {
        name: 'extract_quotation_lines_from_attachment',
        mutating: false,
        prompt: 'Extract quotation lines from the attached file',
      },
      {
        name: 'propose_create_quotation',
        mutating: true,
        prompt: 'Create a quotation for customer:',
      },
      {
        name: 'propose_send_quotation_email',
        mutating: true,
        prompt: 'Send quotation email for quotation id:',
      },
      {
        name: 'propose_mark_invoice_paid',
        mutating: true,
        prompt: 'Mark invoice as paid — invoice id:',
      },
    ],
  },
  {
    id: 'marketing',
    tools: [
      {
        name: 'get_campaign_stats',
        mutating: false,
        prompt: 'Get campaign performance stats for the last 30 days',
      },
      {
        name: 'list_campaigns',
        mutating: false,
        prompt: 'List all email campaigns',
      },
      {
        name: 'get_campaign',
        mutating: false,
        prompt: 'Get details for campaign:',
      },
      {
        name: 'list_coupons',
        mutating: false,
        prompt: 'List all active coupons',
      },
      {
        name: 'get_coupon',
        mutating: false,
        prompt: 'Get details for coupon code:',
      },
      {
        name: 'list_mailer_templates',
        mutating: false,
        prompt: 'List all mailer templates',
      },
      {
        name: 'estimate_email_audience',
        mutating: false,
        prompt: 'How many customers would receive an email to all_opted_in audience?',
      },
      {
        name: 'send_test_email',
        mutating: true,
        prompt: 'Send a test of campaign abandoned_cart to:',
      },
      {
        name: 'toggle_campaign_enabled',
        mutating: true,
        prompt: 'Disable campaign:',
      },
      {
        name: 'propose_create_coupon',
        mutating: true,
        prompt: 'Create a 10% discount coupon with code:',
      },
      {
        name: 'propose_generate_personalized_coupon',
        mutating: true,
        prompt: 'Generate a personalized coupon for customer email:',
      },
      {
        name: 'propose_update_campaign_template',
        mutating: true,
        prompt: 'Update the email template for campaign:',
      },
      {
        name: 'propose_send_mailer_broadcast',
        mutating: true,
        prompt: 'Send a broadcast email to all opted-in customers about:',
      },
      {
        name: 'propose_product_announcement_email',
        mutating: true,
        prompt: 'Send a product announcement email featuring products:',
      },
    ],
  },
  {
    id: 'crm',
    tools: [
      {
        name: 'get_customer_notes',
        mutating: false,
        prompt: 'Show notes for customer email:',
      },
      {
        name: 'get_customer_tasks',
        mutating: false,
        prompt: 'Show tasks for customer email:',
      },
      {
        name: 'get_customer_tags',
        mutating: false,
        prompt: 'Show tags for customer email:',
      },
      {
        name: 'get_customer_health',
        mutating: false,
        prompt: 'Show health score for customer email:',
      },
      {
        name: 'list_tag_definitions',
        mutating: false,
        prompt: 'List all customer tag definitions',
      },
      {
        name: 'list_customers_by_tag',
        mutating: false,
        prompt: 'List customers with tag:',
      },
      {
        name: 'list_open_tasks',
        mutating: false,
        prompt: 'List all open customer tasks',
      },
      {
        name: 'propose_add_customer_note',
        mutating: true,
        prompt: 'Add a note to customer email:',
      },
      {
        name: 'propose_add_customer_tag',
        mutating: true,
        prompt: 'Tag customer email: with tag:',
      },
      {
        name: 'propose_remove_customer_tag',
        mutating: true,
        prompt: 'Remove tag from customer email:',
      },
      {
        name: 'propose_create_customer_task',
        mutating: true,
        prompt: 'Create a task for customer email:',
      },
      {
        name: 'propose_close_customer_task',
        mutating: true,
        prompt: 'Close task id:',
      },
      {
        name: 'propose_toggle_marketing_opt_out',
        mutating: true,
        prompt: 'Toggle marketing opt-out for customer email:',
      },
      {
        name: 'propose_create_tag_definition',
        mutating: true,
        prompt: 'Create a new customer tag called:',
      },
      {
        name: 'propose_bulk_customer_action',
        mutating: true,
        prompt: 'Propose a bulk action on customers (activate, deactivate, flag, add or remove a tag):',
      },
      {
        name: 'list_enquiries',
        mutating: false,
        indiaOnly: true,
        prompt: 'Which enquiries are waiting for an answer?',
      },
      {
        name: 'propose_update_enquiry',
        mutating: true,
        indiaOnly: true,
        prompt: 'Assign an enquiry or set its status:',
      },
    ],
  },
  {
    id: 'tasks',
    tools: [
      {
        name: 'search_tasks',
        mutating: false,
        prompt: 'Show my open tasks due this week',
      },
      {
        name: 'get_task',
        mutating: false,
        prompt: 'Summarise task',
      },
      {
        name: 'get_task_board',
        mutating: false,
        prompt: 'Show the board for the active sprint',
      },
      {
        name: 'list_task_projects',
        mutating: false,
        prompt: 'List task projects, their statuses and sprints',
      },
      {
        name: 'list_task_people',
        mutating: false,
        prompt: 'Who can tasks be assigned to?',
      },
      {
        name: 'get_tasks_for_record',
        mutating: false,
        prompt: 'Show tasks linked to order',
      },
      {
        name: 'propose_create_task',
        mutating: true,
        prompt: 'Create a task:',
      },
      {
        name: 'propose_update_task',
        mutating: true,
        prompt: 'Update task',
      },
      {
        name: 'propose_move_task',
        mutating: true,
        prompt: 'Move task to',
      },
      {
        name: 'propose_comment_on_task',
        mutating: true,
        prompt: 'Comment on task',
      },
      {
        name: 'propose_link_tasks',
        mutating: true,
        prompt: 'Link task',
      },
      {
        name: 'propose_link_task_record',
        mutating: true,
        prompt: 'Link task to order',
      },
      {
        name: 'propose_log_task_work',
        mutating: true,
        prompt: 'Log time on task',
      },
      {
        name: 'propose_task_reminder',
        mutating: true,
        prompt: 'Remind me about task',
      },
      {
        name: 'propose_sprint_action',
        mutating: true,
        prompt: 'Start the next sprint',
      },
      {
        name: 'propose_bulk_update_tasks',
        mutating: true,
        prompt: 'Assign these tasks to',
      },
      {
        name: 'propose_delete_task',
        mutating: true,
        prompt: 'Delete task',
      },
    ],
  },
  {
    id: 'operations',
    tools: [
      {
        name: 'list_pending_pickups',
        mutating: false,
        prompt: 'List all orders pending pickup',
        indiaOnly: true,
      },
      {
        name: 'list_recent_pickups',
        mutating: false,
        prompt: 'Show recent Delhivery pickups',
        indiaOnly: true,
      },
      {
        name: 'list_payables',
        mutating: false,
        prompt: 'List all unpaid payables',
      },
      {
        name: 'list_receivables',
        mutating: false,
        prompt: 'List all unpaid receivables',
      },
      {
        name: 'get_cashflow_summary',
        mutating: false,
        prompt: 'Show cashflow summary for the last 30 days',
      },
      {
        name: 'get_pl_summary',
        mutating: false,
        prompt: 'Show P&L summary for this month',
      },
      {
        name: 'get_gst_summary',
        mutating: false,
        prompt: 'Show GST summary for this quarter',
        indiaOnly: true,
      },
      {
        name: 'list_recent_transactions',
        mutating: false,
        prompt: 'Show recent transactions',
      },
      {
        name: 'propose_create_pickup_request',
        mutating: true,
        prompt: 'Schedule a Delhivery pickup for order:',
        indiaOnly: true,
      },
      {
        name: 'propose_sync_delhivery_statuses',
        mutating: true,
        prompt: 'Sync Delhivery shipment statuses',
        indiaOnly: true,
      },
      {
        name: 'propose_pay_payable',
        mutating: true,
        prompt: 'Mark payable id: as paid',
      },
      {
        name: 'propose_export_gstr1',
        mutating: true,
        prompt: 'Export GSTR-1 for the month:',
        indiaOnly: true,
      },
    ],
  },
  {
    id: 'data',
    tools: [
      {
        name: 'run_sql_readonly',
        mutating: false,
        prompt: 'Run a SQL query to:',
      },
      {
        name: 'describe_schema',
        mutating: false,
        prompt: 'Describe the schema of table:',
      },
      {
        name: 'list_admin_api_routes',
        mutating: false,
        prompt: 'List admin API routes',
      },
      {
        name: 'describe_admin_api_route',
        mutating: false,
        prompt: 'Describe the admin API route:',
      },
      {
        name: 'call_admin_api',
        mutating: true,
        prompt: 'Call the admin API:',
      },
      {
        name: 'list_repo_files',
        mutating: false,
        prompt: 'List files in src/lib',
      },
      {
        name: 'read_repo_file',
        mutating: false,
        prompt: 'Read the file at path:',
      },
      {
        name: 'list_admin_tools',
        mutating: false,
        prompt: 'What tools do you have? List all of them.',
      },
    ],
  },
]

type Tab = 'chat' | 'slash' | 'tools' | 'overview'

export default function AdminAgentPage() {
  const t = useTranslations('admin.customers')
  const { chat } = useAdminAgent()
  const router = useRouter()
  const host = useAdminHost()
  const india = useStoreIsIndia()
  const [tab, setTab] = useState<Tab>('chat')
  const [showHistory, setShowHistory] = useState(false)
  const [urlReady, setUrlReady] = useState(false)

  // ?c=<id> opens that chat (yours, or one shared with you); the URL then follows the open chat.
  useEffect(() => {
    const c = new URLSearchParams(window.location.search).get('c')
    if (c && c !== chat.conversationId) chat.loadConversation(c).finally(() => setUrlReady(true))
    else setUrlReady(true)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  useEffect(() => {
    if (!urlReady) return
    if ((chat.conversationId ?? null) !== new URLSearchParams(window.location.search).get('c')) {
      router.replace(ap(`/admin/agent${chat.conversationId ? `?c=${chat.conversationId}` : ''}`, host), { scroll: false })
    }
  }, [urlReady, chat.conversationId, router, host])

  function newChat() {
    chat.reset()
    setShowHistory(false)
  }

  return (
    <div className="h-full flex flex-col">
      {/* Page header */}
      <div className="px-4 sm:px-6 py-4 border-b border-border-default shrink-0">
        <PageHeader
          title={t('agent.title')}
          description={
            chat.conversationId ? (
              <span className="inline-flex items-center gap-1.5">
                {chat.info.shared && <Users className="w-3.5 h-3.5 shrink-0 text-accent-500" />}
                {chatTitle(chat.info.title)}
                {chat.info.readOnly &&
                  ` · ${chat.info.ownerName ? t('agent.sharedBy', { name: chat.info.ownerName }) : t('agent.sharedByOther')}`}
              </span>
            ) : (
              t('agent.privacy')
            )
          }
          meta={chat.conversationId ? <span title={chatTitle(chat.info.title)} className="block truncate md:hidden">{chatTitle(chat.info.title)}</span> : undefined}
          media={
            <div className="w-9 h-9 rounded-xl bg-accent-500 flex items-center justify-center shrink-0">
              <Bot className="w-5 h-5 text-white" />
            </div>
          }
        />
      </div>

      <TabActionsHost>
      {/* Tabs */}
      <div data-tour="agent.tabs" className="px-4 shrink-0">
        <Tabs
          tabs={[
            { id: 'chat' as const, label: t('agent.tabs.chat'), icon: <MessageSquare className="w-3.5 h-3.5" /> },
            { id: 'overview' as const, label: t('agent.tabs.overview'), icon: <BarChart3 className="w-3.5 h-3.5" /> },
            { id: 'slash' as const, label: t('agent.tabs.slash'), icon: <Slash className="w-3.5 h-3.5" /> },
            { id: 'tools' as const, label: t('agent.tabs.tools'), icon: <LayoutGrid className="w-3.5 h-3.5" /> },
          ]}
          value={tab}
          onChange={setTab}
          actions={
            <>
              <button
                onClick={newChat}
                data-tour="agent.newChat"
                className="max-md:relative max-md:hit-44 control-md control-icon text-foreground-muted hover:text-foreground hover:bg-surface-secondary transition-colors"
                aria-label={t('agent.newChat')}
                title={t('agent.newChat')}
              >
                <Plus className="w-4 h-4" />
              </button>
              <button
                onClick={() => setShowHistory(s => !s)}
                data-tour="agent.history"
                aria-label={t('agent.history')}
                aria-pressed={showHistory}
                className={`max-md:relative max-md:hit-44 control-md control-icon transition-colors ${showHistory ? 'bg-surface-secondary text-foreground' : 'text-foreground-muted hover:text-foreground hover:bg-surface-secondary'}`}
                title={t('agent.history')}
              >
                <History className="w-4 h-4" />
              </button>
            </>
          }
        />
      </div>

      {tab === 'chat' && (
        <div data-tour="agent.chat" className="flex flex-1 min-h-0">
        <AgentChatPanel
          chat={chat}
          variant="page"
          showHistory={showHistory}
          onConversationPicked={() => setShowHistory(false)}
          approveWrapper={node => <RequireWrite scope="agent:write">{node}</RequireWrite>}
          empty={
            <div className="text-center py-16">
              <div className="w-14 h-14 rounded-2xl bg-gradient-to-br from-accent-500 to-secondary-500 flex items-center justify-center mx-auto mb-4">
                <Bot className="w-7 h-7 text-white" />
              </div>
              <p className="text-sm font-medium text-foreground mb-1">{t('agent.empty.title')}</p>
              <p className="text-xs text-foreground-muted max-w-sm mx-auto">
                {t('agent.empty.body')}
              </p>
            </div>
          }
        />
        </div>
      )}

      {/* Slash tab */}
      {tab === 'slash' && (
        <div className="flex-1 overflow-y-auto p-4 space-y-2">
          <p className="text-xs text-foreground-muted mb-3">{t('agent.slashHint')}</p>
          {SLASH_COMMANDS.map(cmd => (
            <button
              key={cmd.command}
              onClick={() => {
                setTab('chat')
                chat.sendMessage(cmd.example)
              }}
              className="w-full text-start px-3 py-2.5 max-md:min-h-control rounded-lg border border-border-default hover:border-accent-500 hover:bg-surface-secondary transition-colors"
            >
              <p className="text-sm font-mono text-accent-500">{cmd.example}</p>
              <p className="text-xs text-foreground-muted mt-0.5">{t(`agent.slash.${cmd.id}`)}</p>
            </button>
          ))}
        </div>
      )}

      {/* Tools tab */}
      {tab === 'overview' && (
        <div className="flex-1 overflow-y-auto p-4">
          <Suspense fallback={null}>
            <AgentOverview />
          </Suspense>
        </div>
      )}

      {tab === 'tools' && (
        <div className="flex-1 overflow-y-auto p-4 space-y-6 max-md:space-y-4">
          <p className="text-xs text-foreground-muted">
            {t.rich('agent.toolsHint', { badge: c => <span className={badgeCls('amber')}>{c}</span> })}
          </p>
          {TOOL_GROUPS.map(group => (
            <div key={group.id}>
              <h3 className="text-[11px] font-semibold uppercase tracking-wider text-foreground-muted mb-2 px-0.5">
                {t(`agent.group.${group.id}`)}
              </h3>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                {group.tools.filter(tool => india || !tool.indiaOnly).map(tool => (
                  <button
                    key={tool.name}
                    onClick={() => {
                      setTab('chat')
                      chat.sendMessage(tool.prompt)
                    }}
                    className="text-start px-3 py-2.5 max-md:min-h-control rounded-lg border border-border-default hover:border-accent-500 hover:bg-surface-secondary transition-colors group"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <p className="text-sm font-medium text-foreground group-hover:text-accent-500 leading-snug">
                        {t(`agent.tool.${tool.name}.label`)}
                      </p>
                      {tool.mutating && (
                        <span className={`shrink-0 mt-0.5 ${badgeCls('amber')}`}>
                          {t('agent.actionBadge')}
                        </span>
                      )}
                    </div>
                    <p className="text-[11px] text-foreground-muted mt-0.5 leading-snug">{t(`agent.tool.${tool.name}.description`)}</p>
                    <p title={tool.name} className="text-[10px] font-mono text-foreground-muted mt-1 truncate">{tool.name}</p>
                  </button>
                ))}
              </div>
            </div>
          ))}
        </div>
      )}
      </TabActionsHost>
    </div>
  )
}
