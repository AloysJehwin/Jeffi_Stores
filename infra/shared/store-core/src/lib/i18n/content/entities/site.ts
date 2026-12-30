// Site content: page-builder pages, homepage sections and slides, store texts and policies. Their text lives in JSON
// documents, settings and generated templates, so each has a source; field keys are paths (lib/site/translatable.ts).
import type { ContentEntity, ContentField, FieldKind } from '../registry'

const SCOPES = { read: 'settings:read', write: 'settings:write' }
const translate = (kind: FieldKind = 'short'): ContentField => ({ policy: 'translate', kind })
const loaders = () => import('../site-content')

// content_translations.field is varchar(60); a key never holds whitespace or quotes.
const SAFE_KEY = /^[^\s'"\\]{1,60}$/
const isHtmlKey = (key: string) => key.startsWith('#~r') || key.includes('~r.')

/** A path key the walkers produce, under one of these prefixes (or hashed). */
function pathField(prefixes: RegExp) {
  return (key: string): ContentField | null => {
    if (!SAFE_KEY.test(key) || !(key.startsWith('#') || prefixes.test(key))) return null
    return translate(isHtmlKey(key) ? 'html' : 'long')
  }
}

export const SITE_ENTITIES = {
  site_page: {
    table: 'site_pages',
    changedColumn: 'updated_at',
    liveWhere: 'true',
    scopes: SCOPES,
    context: 'A page of an Indian online store built in its page builder: headings, buttons, captions and paragraphs shown to shoppers.',
    fields: {},
    source: {
      load: async ids => (await loaders()).loadSitePages(ids),
      field: pathField(/^(title|b\..+)$/),
    },
  },
  homepage_section: {
    table: 'homepage_sections',
    changedColumn: 'updated_at',
    liveWhere: 'is_active = true',
    scopes: SCOPES,
    context: 'A section of the homepage or a listing page of an Indian online store: its heading, button and texts.',
    fields: { title: translate(), subtitle: translate('long'), eyebrow: translate(), cta_label: translate() },
    source: {
      load: async (ids, opts) => (await loaders()).loadSectionRows(ids, opts),
      field: pathField(/^config\..+$/),
    },
  },
  hero_slide: {
    table: 'hero_slides',
    changedColumn: 'updated_at',
    liveWhere: 'is_active = true',
    scopes: SCOPES,
    context: 'A banner slide on the homepage of an Indian online store: its headline, line, badge and button.',
    fields: { title: translate(), subtitle: translate('long'), badge_text: translate(), cta_label: translate() },
  },
  store_text: {
    table: 'site_settings',
    idColumn: 'key',
    changedColumn: 'updated_at',
    liveWhere: 'false',
    scopes: SCOPES,
    context: 'Text an Indian online store shows about itself: its tagline, about copy, store description, opening hours and figures.',
    fields: { meta_tagline: translate(), meta_description: translate('long'), about_copy: translate('long'), business_hours: translate('long') },
    source: {
      load: async ids => (await loaders()).loadStoreTexts(ids),
      field: pathField(/^stats\.\d+\.label$/),
      all: async () => (await loaders()).storeTextIds(),
    },
  },
  store_policy: {
    table: 'site_settings',
    idColumn: 'key',
    changedColumn: 'updated_at',
    liveWhere: 'false',
    scopes: SCOPES,
    context: "A legal or policy page of an Indian online store (returns, shipping, privacy, terms). Keep the store's name, address, GSTIN, emails and links exactly.",
    fields: {},
    source: {
      load: async ids => (await loaders()).loadPolicies(ids),
      field: pathField(/^(title|description|s\.\d+\.(heading|body(\.\d+)?))$/),
      all: async () => (await loaders()).policyIds(),
    },
  },
} satisfies Record<string, ContentEntity>
