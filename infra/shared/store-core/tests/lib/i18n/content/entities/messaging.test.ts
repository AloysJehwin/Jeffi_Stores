import { describe, it, expect } from 'vitest'
import { CONTENT_ENTITY_NAMES, contentEntity, fieldSql, idColumnOf, isContentEntity, queuedFields } from '@/lib/i18n/content/registry'
import { BROADCAST_COPY, CAMPAIGN_COPY, ITEM_NAME, LINE_NAME, PRODUCT_LINE } from '@/lib/i18n/content/entities/messaging'

describe('messaging content entities', () => {
  it('registers campaigns and Mailer broadcasts with their admin scopes', () => {
    expect(CONTENT_ENTITY_NAMES).toEqual(expect.arrayContaining(['campaign', 'broadcast']))
    expect(isContentEntity('campaign')).toBe(true)
    expect(contentEntity('campaign')).toMatchObject({ table: 'campaigns', changedColumn: 'updated_at', scopes: { read: 'campaigns:read', write: 'campaigns:write' } })
    expect(contentEntity('broadcast')).toMatchObject({ table: 'email_campaigns', changedColumn: 'updated_at', scopes: { read: 'mailer:read', write: 'mailer:write' } })
    expect(idColumnOf('campaign')).toBe('kind')
    expect(idColumnOf('broadcast')).toBe('id')
  })

  it('translates the copy the store writes and nothing else', () => {
    expect(queuedFields('campaign')).toEqual(['subject_template', 'body_template', 'sms_template', 'push_title', 'push_body'])
    expect(queuedFields('broadcast')).toEqual(['subject', 'email_subject', 'email_preheader', 'email_body', 'push_title', 'push_body'])
    for (const name of ['campaign', 'broadcast'] as const) {
      expect(Object.keys(contentEntity(name).fields).some(f => /slug|sid|url|code|phone|email$/.test(f))).toBe(false)
      expect(contentEntity(name).context).toContain('{placeholder}')
    }
  })

  it('reads jsonb copy through its column SQL and plain columns by name', () => {
    expect(fieldSql('campaign', 'subject_template', 's.')).toBe('s."subject_template"')
    expect(fieldSql('campaign', 'push_title')).toBe(`(parameters->>'pushTitle')`)
    expect(fieldSql('broadcast', 'email_subject')).toBe(`(channels #>> '{email,subject}')`)
    expect(fieldSql('broadcast', 'push_body')).toBe(`(channels #>> '{push,body}')`)
  })

  it('translates a broadcast body only when it was written as rich text in the composer', () => {
    const sql = fieldSql('broadcast', 'email_body')
    expect(sql).toContain(`channels #>> '{email,mode}' = 'custom'`)
    expect(sql).toContain(`<> 'blocks'`)
  })

  it('only drafts, scheduled and sending broadcasts and enabled campaigns are live', () => {
    expect(contentEntity('campaign').liveWhere).toBe('enabled = true')
    expect(contentEntity('broadcast').liveWhere).toContain(`'draft', 'scheduled', 'sending'`)
  })

  it('overlay presets point at the registered entities', () => {
    expect(CAMPAIGN_COPY).toEqual([{ entity: 'campaign', id: 'kind' }])
    expect(BROADCAST_COPY).toEqual([{ entity: 'broadcast' }])
    for (const spec of [...ITEM_NAME, ...PRODUCT_LINE, ...LINE_NAME]) expect(spec.entity).toBe('product')
    expect(LINE_NAME[0]).toMatchObject({ id: 'product_id', columns: { name: 'product_name' }, fields: ['name'] })
  })
})
