/** What "Edit" copies from a live campaign (alias c) into its draft: the fields of the editor's form. */
export const CAMPAIGN_DRAFT_FIELDS_SQL = `jsonb_strip_nulls(jsonb_build_object(
         'enabled', c.enabled,
         'delay_hours', c.delay_hours,
         'discount_percent', c.discount_percent,
         'coupon_id', c.coupon_id,
         'scenario_kind', c.scenario_kind,
         'subject_template', c.subject_template,
         'body_template', c.body_template,
         'template_layout', c.template_layout,
         'template_mode', c.template_mode,
         'blocks', c.blocks,
         'sms_template', c.sms_template,
         'wa_template_sid', c.wa_template_sid,
         'wa_variables', c.wa_variables,
         'wa_header_image_url', c.wa_header_image_url,
         'email_template_slug', c.email_template_slug,
         'sms_template_slug', c.sms_template_slug,
         'wa_template_slug', c.wa_template_slug,
         'parameters', c.parameters
       ))`
