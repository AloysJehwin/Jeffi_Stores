'use client'

// What the admin calls a translatable field, in their language.
import { useCallback } from 'react'
import { useTranslations } from 'next-intl'
import type { FieldLabel } from '@/lib/i18n/content/registry'

const KNOWN_FIELDS = new Set([
  'name', 'short_description', 'description', 'meta_title', 'meta_description', 'short_name', 'tagline', 'seo_content',
  'title', 'subtitle', 'eyebrow', 'cta_label', 'badge_text', 'meta_tagline', 'about_copy', 'business_hours', 'story', 'warranty_terms', 'return_policy_note', 'title_override',
  'question', 'answer', 'alt', 'caption', 'text', 'comment',
  'in_the_box', 'usage_instructions', 'care_instructions', 'safety_warnings', 'best_before', 'replacement_policy',
  'ai_who_uses_it', 'ai_application', 'ai_features', 'ai_use_cases',
  'subject', 'subject_template', 'email_subject', 'email_preheader', 'body_template', 'email_body', 'sms_template', 'push_title', 'push_body',
])
// Parts of a page-builder block, section or policy (FieldLabel.part) with a name of their own.
const KNOWN_PARTS = new Set([
  'title', 'subtitle', 'eyebrow', 'cta_label', 'ctaLabel', 'badge_text', 'badge', 'text', 'heading', 'subheading', 'body', 'description',
  'label', 'caption', 'alt', 'question', 'answer', 'q', 'a', 'quote', 'note', 'message', 'placeholder', 'pageTitle', 'statLabel',
  'meta_tagline', 'meta_description', 'about_copy', 'business_hours',
])

export const humanize = (s: string) => s.replace(/([a-z])([A-Z])/g, '$1 $2').replace(/[_-]+/g, ' ').replace(/^\w/, c => c.toUpperCase())

export function useFieldName(): (field: string, label?: FieldLabel) => string {
  const t = useTranslations('admin.content.translations')
  // i18n-keys: admin.content.translations.fields.*
  // i18n-keys: admin.content.translations.parts.*
  return useCallback(
    (field, label) => {
      if (!label) return KNOWN_FIELDS.has(field) ? t(`fields.${field}`) : humanize(field)
      return `${KNOWN_PARTS.has(label.part) ? t(`parts.${label.part}`) : humanize(label.part)}${label.n ? ` ${label.n}` : ''}`
    },
    [t]
  )
}
