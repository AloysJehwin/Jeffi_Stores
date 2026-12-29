import { describe, it, expect } from 'vitest'
import { getTranslations } from 'next-intl/server'
import { walletChannelText, walletEntryLabel, walletStatusText, walletUnitsText } from '@/lib/admin/wallet-entry-text'
import { aiCapabilityText, aiFeatureText } from '@/lib/ai/feature-labels'

const t = (await getTranslations('admin.core')) as any

describe('walletEntryLabel', () => {
  it('names the AI feature from the catalog', () => {
    expect(walletEntryLabel(t, { kind: 'ai', label: 'x', feature: 'admin_agent' }, null)).toBe('Admin agent')
  })
  it('prefixes a note-only AI entry', () => {
    expect(walletEntryLabel(t, { kind: 'note', label: 'x', feature: 'social_caption', prefixed: true }, null)).toBe('AI: Social caption')
  })
  it('uses fixed phrases for entries with no name', () => {
    expect(walletEntryLabel(t, { kind: 'note', label: 'AI usage', labelKey: 'aiUsage' }, null)).toBe('AI usage')
    expect(walletEntryLabel(t, { kind: 'email', label: 'Email', labelKey: 'email' }, null)).toBe('Email')
  })
  it('words a message kind, a channel and a ledger category from the catalog', () => {
    expect(walletEntryLabel(t, { kind: 'message', label: 'Abandoned cart', named: { from: 'kind', code: 'abandoned_cart' } }, null)).toBe('Abandoned cart')
    expect(walletEntryLabel(t, { kind: 'message', label: 'Whatsapp', named: { from: 'channel', code: 'whatsapp' } }, null)).toBe('WhatsApp')
    expect(walletEntryLabel(t, { kind: 'shipping', label: 'Shipping forward', named: { from: 'category', code: 'shipping_forward' } }, null)).toBe('Shipping \u2014 forward')
  })
  it('keeps the English label for a code the catalog does not know', () => {
    expect(walletEntryLabel(t, { kind: 'message', label: 'Brand new kind', named: { from: 'kind', code: 'brand_new_kind' } }, null)).toBe('Brand new kind')
  })
  it('falls back to the English label, then the note', () => {
    expect(walletEntryLabel(t, { kind: 'message', label: 'Order confirmed' }, 'n')).toBe('Order confirmed')
    expect(walletEntryLabel(t, undefined, 'a note')).toBe('a note')
    expect(walletEntryLabel(t, undefined, null)).toBe('-')
  })
})

describe('walletStatusText and walletChannelText', () => {
  it('words known codes and spells out the rest', () => {
    expect(walletStatusText(t, 'delivered')).toBe('Delivered')
    expect(walletStatusText(t, 'undelivered')).toBe('Undelivered')
    expect(walletStatusText(t, 'on_hold')).toBe('On hold')
    expect(walletChannelText(t, 'sms')).toBe('SMS')
    expect(walletChannelText(t, 'carrier_pigeon')).toBe('Carrier pigeon')
  })
})

describe('walletUnitsText', () => {
  it('formats each unit', () => {
    const parts = [
      { type: 'token_1k_in', qty: 28.8 }, { type: 'token_1k_out', qty: 0.051 }, { type: 'image', qty: 1 },
      { type: 'video_second', qty: 8 }, { type: 'audio_minute', qty: 2 }, { type: 'tts_1k_chars', qty: 1.5 }, { type: 'call', qty: 3 },
    ]
    expect(walletUnitsText(t, { kind: 'ai', label: 'x', unitParts: parts })).toBe('28.8k in · 51 out · 1 image · 8 s video · 2 min audio · 1.5k chars · 3 calls')
  })
  it('pluralises', () => {
    expect(walletUnitsText(t, { kind: 'ai', label: 'x', unitParts: [{ type: 'image', qty: 2 }] })).toBe('2 images')
    expect(walletUnitsText(t, { kind: 'ai', label: 'x', unitParts: [{ type: 'call', qty: 1 }] })).toBe('1 call')
  })
  it('uses the English line when there are no parts', () => {
    expect(walletUnitsText(t, { kind: 'ai', label: 'x', units: '1 image' })).toBe('1 image')
    expect(walletUnitsText(t, undefined)).toBe('')
  })
})

describe('AI feature names', () => {
  it('reads the catalog, and the English label for a feature it does not know', () => {
    expect(aiFeatureText(t, 'content_translation')).toBe('Content translation')
    expect(aiFeatureText(t, 'brand_new_feature')).toBe('Brand new feature')
    expect(aiFeatureText(t, null)).toBe('AI')
    expect(aiCapabilityText(t, 'video')).toBe('Video')
    expect(aiCapabilityText(t, 'robotics')).toBe('robotics')
  })
})
