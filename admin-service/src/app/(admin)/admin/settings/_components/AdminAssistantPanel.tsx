import { headers } from 'next/headers'
import { getTranslations } from 'next-intl/server'
import { queryOne, queryMany, query } from '@/lib/shared/db'
import { getSiteControls, SITE_CONTROLS_DEFAULTS, invalidateSiteControlsCache } from '@/lib/catalog/site-controls'
import { storedAdminScopes } from '@/lib/auth/stored-scopes'
import { hasScope } from '@/lib/auth/scopes'
import { hasPlanScope } from '@/lib/auth/plan-gate'
import { BUILTIN_SHORTCUT_SCOPES } from '@/lib/auth/shortcut-scopes'
import { SectionCard, ToggleControl, FullSpan, KeyboardShortcutControl } from '@/components/admin/site-controls/controls'
import CustomShortcutsCard, { CustomShortcut } from '@/components/admin/site-controls/CustomShortcutsCard'

const BUILTIN_SHORTCUT_KEYS: Record<string, string> = {
  shortcut_new_product: SITE_CONTROLS_DEFAULTS.shortcuts.newProduct,
  shortcut_cash_sale: SITE_CONTROLS_DEFAULTS.shortcuts.cashSale,
  shortcut_quotation: SITE_CONTROLS_DEFAULTS.shortcuts.quotation,
  shortcut_new_po: SITE_CONTROLS_DEFAULTS.shortcuts.newPo,
  shortcut_orders: SITE_CONTROLS_DEFAULTS.shortcuts.orders,
  shortcut_packing_slips: SITE_CONTROLS_DEFAULTS.shortcuts.packingSlips,
  shortcut_returns: SITE_CONTROLS_DEFAULTS.shortcuts.returns,
  shortcut_gst: SITE_CONTROLS_DEFAULTS.shortcuts.gst,
  shortcut_labels: SITE_CONTROLS_DEFAULTS.shortcuts.labels,
  shortcut_inventory: SITE_CONTROLS_DEFAULTS.shortcuts.inventory,
  shortcut_coupons: SITE_CONTROLS_DEFAULTS.shortcuts.coupons,
  shortcut_campaign: SITE_CONTROLS_DEFAULTS.shortcuts.campaign,
  shortcut_financial: SITE_CONTROLS_DEFAULTS.shortcuts.financial,
  shortcut_customers: SITE_CONTROLS_DEFAULTS.shortcuts.customers,
  shortcut_crm: SITE_CONTROLS_DEFAULTS.shortcuts.crm,
  shortcut_reviews: SITE_CONTROLS_DEFAULTS.shortcuts.reviews,
  shortcut_ai_agent: SITE_CONTROLS_DEFAULTS.shortcuts.aiAgent,
}

async function seedBuiltinShortcuts() {
  const rows = await queryMany<{ key: string; value: string }>(
    `SELECT key, value FROM site_settings WHERE key = ANY($1::text[])`,
    [Object.keys(BUILTIN_SHORTCUT_KEYS)]
  )
  const existing = new Map(rows.map(r => [r.key, r.value]))
  let changed = false

  for (const [k, def] of Object.entries(BUILTIN_SHORTCUT_KEYS)) {
    const current = existing.get(k)
    // Insert if missing.
    if (current === undefined) {
      await query(
        `INSERT INTO site_settings (key, value, updated_at) VALUES ($1, $2, NOW())
         ON CONFLICT (key) DO NOTHING`,
        [k, def]
      )
      changed = true
      continue
    }
    // Migrate rows still on the superseded plain "mod+<letter>" default to the
    // new "mod+shift+<letter>" default (Chrome reserves plain Ctrl/⌘ combos).
    if (def.startsWith('mod+shift+') && current === def.replace('mod+shift+', 'mod+')) {
      await query(`UPDATE site_settings SET value = $2, updated_at = NOW() WHERE key = $1`, [k, def])
      changed = true
    }
  }

  if (changed) invalidateSiteControlsCache()
}

// Settings → Admin assistant: the floating assistant, reply helpers and keyboard shortcuts (moved from Site Controls; same settings:write gate).
export default async function AdminAssistantPanel() {
  const headersList = await headers()
  const adminId = headersList.get('x-user-id') || ''
  const admin = await queryOne<{ role: string; scopes: string[] }>(`SELECT role, scopes FROM admins WHERE id = $1`, [adminId])
  const adminScopes = admin ? await storedAdminScopes(admin.role, admin.scopes) : []
  if (!admin || !hasScope(admin.role, adminScopes, 'settings:write')) return null

  await seedBuiltinShortcuts()
  const c = await getSiteControls()
  const hasAgentWrite = await hasPlanScope(admin.role, adminScopes, 'agent:write')
  let customShortcuts: CustomShortcut[] = []
  try {
    customShortcuts = JSON.parse(c.shortcuts.customShortcuts || '[]')
  } catch {
    /* ignore */
  }
  // A shortcut is only offered if the admin can reach its destination, same scope map the runtime handler binds against.
  const canShortcut = (field: keyof typeof BUILTIN_SHORTCUT_SCOPES) =>
    hasScope(admin.role, adminScopes, BUILTIN_SHORTCUT_SCOPES[field].scope)
  const uaHeader = headersList.get('user-agent') || ''
  const isMac = /mac/i.test(uaHeader) && !/iphone|ipad/i.test(uaHeader)
  const t = await getTranslations('admin.core')

  return (
    <div className="p-4 sm:p-6 space-y-6 max-md:space-y-4">
      <div>
        <SectionCard title={t('siteControls.assistant.title')} description={t('siteControls.assistant.description')} columns>
          <FullSpan>
            <ToggleControl
              settingKey="feature_agent_dock_enabled"
              label={t('siteControls.assistant.dock')}
              hint={t('siteControls.assistant.dockHint')}
              initial={c.flags.agentDockEnabled}
            />
          </FullSpan>
          {hasAgentWrite && (
            <FullSpan>
              <ToggleControl
                settingKey="feature_agent_whatsapp_enabled"
                label={t('siteControls.assistant.whatsapp')}
                hint={t('siteControls.assistant.whatsappHint')}
                initial={c.flags.agentWhatsappEnabled}
              />
            </FullSpan>
          )}
        </SectionCard>
      </div>
      <div>
        <SectionCard title={t('siteControls.replies.title')} description={t('siteControls.replies.description')} columns>
          <FullSpan>
            <ToggleControl
              settingKey="feature_reply_actions_enabled"
              label={t('siteControls.replies.act')}
              hint={t('siteControls.replies.actHint')}
              initial={c.flags.replyActionsEnabled}
            />
          </FullSpan>
          <FullSpan>
            <ToggleControl
              settingKey="feature_reply_auto_apply"
              label={t('siteControls.replies.autoApply')}
              hint={t('siteControls.replies.autoApplyHint')}
              initial={c.flags.replyAutoApply}
            />
          </FullSpan>
        </SectionCard>
      </div>
      <div>
        <SectionCard
          title={t('siteControls.summaries.title')}
          description={t('siteControls.summaries.description')}
          columns
        >
          <FullSpan>
            <ToggleControl
              settingKey="feature_ondevice_summary_enabled"
              label={t('siteControls.summaries.title')}
              hint={t('siteControls.summaries.hint')}
              initial={c.flags.ondeviceSummaryEnabled}
            />
          </FullSpan>
        </SectionCard>
      </div>
      <div>
        <SectionCard
          title={t('siteControls.shortcuts.title')}
          description={t('siteControls.shortcuts.description')}
          columns
        >
          {canShortcut('newProduct') && (
            <KeyboardShortcutControl
              settingKey="shortcut_new_product"
              label={t('siteControls.shortcuts.newProduct')}
              initial={c.shortcuts.newProduct}
            />
          )}
          {canShortcut('cashSale') && (
            <KeyboardShortcutControl
              settingKey="shortcut_cash_sale"
              label={t('siteControls.shortcuts.cashSale')}
              initial={c.shortcuts.cashSale}
            />
          )}
          {canShortcut('quotation') && (
            <KeyboardShortcutControl
              settingKey="shortcut_quotation"
              label={t('siteControls.shortcuts.quotation')}
              initial={c.shortcuts.quotation}
            />
          )}
          {canShortcut('newPo') && (
            <KeyboardShortcutControl
              settingKey="shortcut_new_po"
              label={t('siteControls.shortcuts.newPo')}
              initial={c.shortcuts.newPo}
            />
          )}
          {canShortcut('orders') && (
            <KeyboardShortcutControl
              settingKey="shortcut_orders"
              label={t('siteControls.shortcuts.orders')}
              initial={c.shortcuts.orders}
            />
          )}
          {canShortcut('packingSlips') && (
            <KeyboardShortcutControl
              settingKey="shortcut_packing_slips"
              label={t('siteControls.shortcuts.packingSlips')}
              initial={c.shortcuts.packingSlips}
            />
          )}
          {canShortcut('returns') && (
            <KeyboardShortcutControl
              settingKey="shortcut_returns"
              label={t('siteControls.shortcuts.returns')}
              initial={c.shortcuts.returns}
            />
          )}
          {canShortcut('gst') && (
            <KeyboardShortcutControl settingKey="shortcut_gst" label="GST" initial={c.shortcuts.gst} />
          )}
          {canShortcut('labels') && (
            <KeyboardShortcutControl
              settingKey="shortcut_labels"
              label={t('siteControls.shortcuts.labels')}
              initial={c.shortcuts.labels}
            />
          )}
          {canShortcut('inventory') && (
            <KeyboardShortcutControl
              settingKey="shortcut_inventory"
              label={t('siteControls.shortcuts.inventory')}
              initial={c.shortcuts.inventory}
            />
          )}
          {canShortcut('coupons') && (
            <KeyboardShortcutControl
              settingKey="shortcut_coupons"
              label={t('siteControls.shortcuts.coupons')}
              initial={c.shortcuts.coupons}
            />
          )}
          {canShortcut('campaign') && (
            <KeyboardShortcutControl
              settingKey="shortcut_campaign"
              label={t('siteControls.shortcuts.campaign')}
              initial={c.shortcuts.campaign}
            />
          )}
          {canShortcut('financial') && (
            <KeyboardShortcutControl
              settingKey="shortcut_financial"
              label={t('siteControls.shortcuts.financial')}
              initial={c.shortcuts.financial}
            />
          )}
          {canShortcut('customers') && (
            <KeyboardShortcutControl
              settingKey="shortcut_customers"
              label={t('siteControls.shortcuts.customers')}
              initial={c.shortcuts.customers}
            />
          )}
          {canShortcut('crm') && (
            <KeyboardShortcutControl settingKey="shortcut_crm" label="CRM" initial={c.shortcuts.crm} />
          )}
          {canShortcut('reviews') && (
            <KeyboardShortcutControl
              settingKey="shortcut_reviews"
              label={t('siteControls.shortcuts.reviews')}
              initial={c.shortcuts.reviews}
            />
          )}
          {canShortcut('aiAgent') && (
            <FullSpan>
              <KeyboardShortcutControl
                settingKey="shortcut_ai_agent"
                label={t('siteControls.shortcuts.aiAgent')}
                initial={c.shortcuts.aiAgent}
              />
            </FullSpan>
          )}
          <FullSpan>
            <div className="pt-2 border-t border-border-default">
              <p className="text-xs font-semibold text-foreground-muted uppercase tracking-wide mb-2">
                {t('siteControls.shortcuts.custom')}
              </p>
              <CustomShortcutsCard initial={customShortcuts} isMac={isMac} />
            </div>
          </FullSpan>
        </SectionCard>
      </div>
    </div>
  )
}
