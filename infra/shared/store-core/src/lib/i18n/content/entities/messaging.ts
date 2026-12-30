// Store-written message copy: automated campaigns and Mailer broadcasts (infra/docs/plans/DYNAMIC_CONTENT_I18N.md).
// Sent in each recipient's language; library templates have their own per-language copies and are not here.
import type { ContentEntity, ContentField, FieldKind } from '../registry'
import type { LocalizeSpec } from '../overlay'

const translate = (kind: FieldKind = 'short', column?: string): ContentField => ({ policy: 'translate', kind, ...(column ? { column } : {}) })

const COPY = 'Keep every {placeholder}, {{placeholder}} and {#if …}…{/if} exactly as written.'

export const MESSAGING_ENTITIES = {
  campaign: {
    table: 'campaigns',
    idColumn: 'kind',
    changedColumn: 'updated_at',
    // A campaign linked to a library template sends the library's copy, which has its own languages.
    liveWhere: 'enabled = true',
    scopes: { read: 'campaigns:read', write: 'campaigns:write' },
    context: `An automated message an Indian online store sends its customers (email, text message or app notification). ${COPY}`,
    fields: {
      subject_template: translate(),
      body_template: translate('html'),
      sms_template: translate('long'),
      push_title: translate('short', `parameters->>'pushTitle'`),
      push_body: translate('long', `parameters->>'pushBody'`),
    },
  },
  broadcast: {
    table: 'email_campaigns',
    changedColumn: 'updated_at',
    liveWhere: `status IN ('draft', 'scheduled', 'sending')`,
    scopes: { read: 'mailer:read', write: 'mailer:write' },
    context: `A one-off message an Indian online store sends to many customers at once. ${COPY}`,
    fields: {
      subject: translate(),
      email_subject: translate('short', `channels #>> '{email,subject}'`),
      email_preheader: translate('short', `channels #>> '{email,preheader}'`),
      // Written in the composer as rich text; blocks and library templates are not.
      email_body: translate(
        'html',
        `CASE WHEN channels #>> '{email,mode}' = 'custom' AND COALESCE(channels #>> '{email,format}', 'richtext') <> 'blocks' THEN channels #>> '{email,body}' END`
      ),
      push_title: translate('short', `channels #>> '{push,title}'`),
      push_body: translate('long', `channels #>> '{push,body}'`),
    },
  },
} satisfies Record<string, ContentEntity>

// Overlay presets for the send paths (lib/messaging/content.ts).

/** A campaigns row: { kind, subject_template, body_template, sms_template, push_title, push_body }. */
export const CAMPAIGN_COPY: LocalizeSpec[] = [{ entity: 'campaign', id: 'kind' }]
/** A Mailer broadcast flattened: { id, subject, email_subject, email_preheader, email_body, push_title, push_body }. */
export const BROADCAST_COPY: LocalizeSpec[] = [{ entity: 'broadcast' }]
/** A cart, wishlist or stock line: { product_id, name }. */
export const ITEM_NAME: LocalizeSpec[] = [{ entity: 'product', id: 'product_id', fields: ['name'] }]
/** A single-product campaign row: { product_id, product_name, product_summary } (PRODUCT_CONTENT_SQL). */
export const PRODUCT_LINE: LocalizeSpec[] = [
  { entity: 'product', id: 'product_id', columns: { name: 'product_name', short_description: 'product_summary' }, fields: ['name', 'short_description'] },
]
/** An order, invoice or quotation line: { product_id, product_name } (the name kept on the line). */
export const LINE_NAME: LocalizeSpec[] = [{ entity: 'product', id: 'product_id', columns: { name: 'product_name' }, fields: ['name'] }]
