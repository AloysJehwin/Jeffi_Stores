import { describe, it, expect } from 'vitest'
import { render, screen } from '@testing-library/react'
import { AiCard, MessagingCard } from '@controller/app/(controller)/controller/_components/overview/UsageCards'
import { asPct, capabilityLabel, channelLabel } from '@controller/app/(controller)/controller/_components/overview/palette'
import { usage } from './fixtures'

describe('MessagingCard', () => {
  it('shows the total, source split and per-channel rows', () => {
    render(<MessagingCard usage={usage} />)
    expect(screen.getByText('Messages sent')).toBeInTheDocument()
    expect(screen.getAllByText('1,250').length).toBeGreaterThan(0)
    expect(screen.getByText('Stores 1,000 · API workspaces 200 · Flagship 50')).toBeInTheDocument()
    expect(screen.getByText('WhatsApp')).toBeInTheDocument()
    expect(screen.getByText('1,000 stores · 200 API · 50 flagship')).toBeInTheDocument()
    expect(screen.getByText('SMS')).toBeInTheDocument()
    expect(screen.getByText('none this period')).toBeInTheDocument()
    expect(screen.getAllByRole('status')[0]).toHaveTextContent('↑ 25.0%')
    expect(screen.getByRole('link', { name: /Message prices/ })).toHaveAttribute('href', '/pricing?tab=message-pricing')
  })

  it('shows the empty state without channels', () => {
    render(<MessagingCard usage={{ ...usage, messages: { ...usage.messages, channels: [] } }} />)
    expect(screen.getByText('No messages in this period.')).toBeInTheDocument()
  })
})

describe('AiCard', () => {
  it('lists store and platform figures and the capability bars', () => {
    render(<AiCard usage={usage} />)
    expect(screen.getByText('AI usage')).toBeInTheDocument()
    expect(screen.getByText('Store AI calls')).toBeInTheDocument()
    expect(screen.getByText('1 store')).toBeInTheDocument()
    expect(screen.getByText('400')).toBeInTheDocument()
    expect(screen.getByText('Rs 4,321')).toBeInTheDocument()
    expect(screen.getByText('Platform AI calls')).toBeInTheDocument()
    expect(screen.getByText('3 failed calls')).toBeInTheDocument()
    expect(screen.getByText('Rs 777')).toBeInTheDocument()
    expect(screen.getByText('Platform calls by capability')).toBeInTheDocument()
    expect(screen.getByText('Image generation')).toBeInTheDocument()
    expect(screen.getByText('60 · Rs 555')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: /AI prices/ })).toHaveAttribute('href', '/pricing?tab=ai')
  })

  it('pluralises stores, drops the error hint and hides the capability block', () => {
    const u = { ...usage, ai: { ...usage.ai, store_count: 3, platform_errors: 0, by_capability: [] } }
    render(<AiCard usage={u} />)
    expect(screen.getByText('3 stores')).toBeInTheDocument()
    expect(screen.queryByText(/failed calls/)).toBeNull()
    expect(screen.queryByText('Platform calls by capability')).toBeNull()
  })

  it('inverts the provider-cost chip: a rise is bad', () => {
    render(<AiCard usage={usage} />)
    const chips = screen.getAllByRole('status')
    expect(chips.some(c => c.dataset.tone === 'bad' && c.textContent === '↑ 11.0%')).toBe(true)
  })
})

describe('palette helpers', () => {
  it('turns fractions into percents and keeps null', () => {
    expect(asPct(0.25)).toBe(25)
    expect(asPct(null)).toBeNull()
    expect(asPct(undefined)).toBeNull()
  })

  it('labels channels and capabilities', () => {
    expect(channelLabel('whatsapp')).toBe('WhatsApp')
    expect(channelLabel('campaign')).toBe('Campaigns')
    expect(channelLabel('web_push')).toBe('Web push')
    expect(capabilityLabel('image_generation')).toBe('Image generation')
  })
})
