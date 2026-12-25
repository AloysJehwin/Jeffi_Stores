import { afterEach, describe, expect, it } from 'vitest'
import { cleanup, render, screen } from '@testing-library/react'
import { CardSlotContext, type CardLook } from '@/components/admin/kit/card-slot'
import { BillingTile, DetailTile, EcomHero, EcomNoteCard, EcomSection, EcomStatCard, MoneyStat, PlanMixChart } from '@controller/components/admin/ecom/EcomCards'

const inSlot = (look: CardLook | undefined, node: React.ReactNode) => render(<CardSlotContext.Provider value={{ id: 'mrr', look }}>{node}</CardSlotContext.Provider>)

afterEach(cleanup)

describe('console cards', () => {
  it('look as before outside an area', () => {
    const { container } = render(<EcomHero label="MRR" value="₹9,000" note="Paid stores" tiles={[{ value: '₹1', label: 'Cost' }]} />)
    expect((container.firstChild as HTMLElement).dataset.widget).toBeUndefined()
    expect(screen.getByText('₹9,000').className).toContain('text-2xl sm:text-3xl')
    expect(screen.getByText('Paid stores')).toBeTruthy()
    expect(screen.getByText('Cost')).toBeTruthy()
  })

  it('draw the look chosen in their slot', () => {
    const { container } = inSlot({ size: 's', note: 'Before refunds', hideSub: true, color: 'rgb(22, 163, 74)' }, <EcomHero label="MRR" value="₹9,000" note="Paid stores" tiles={[]} />)
    expect((container.firstChild as HTMLElement).dataset.widget).toBe('mrr')
    expect(screen.getByText('₹9,000').className).toContain('text-xl')
    expect(screen.getByText('₹9,000').style.color).toBe('rgb(22, 163, 74)')
    expect(screen.queryByText('Paid stores')).toBeNull()
    expect(screen.getByRole('img', { name: 'Before refunds' })).toBeTruthy()
  })

  it('name the boxes and tiles of server pages', () => {
    inSlot({ tint: true, color: 'rgb(59 130 246)' }, <>
      <EcomStatCard title="Fleet" rows={[{ label: 'Running', value: 3 }]} />
      <PlanMixChart title="Plans" mix={[{ plan: 'growth', count: 2 }]} />
      <EcomNoteCard title="Settlements"><p>Daily</p></EcomNoteCard>
      <DetailTile label="Plan" value="Growth" sub="Monthly" />
      <BillingTile label="Commission" value="₹40" tone="text-accent-600" />
      <MoneyStat label="Balance" value="-₹5" tone="bad" />
      <EcomSection title="Database"><p>Ready</p></EcomSection>
    </>)
    for (const name of ['Fleet', 'Plans', 'Settlements', 'Plan', 'Commission', 'Balance', 'Database']) expect(screen.getByText(name).closest('[data-widget]')?.getAttribute('data-widget')).toBe('mrr')
    expect(screen.getByText('₹40').className).toContain('text-accent-600')
    expect(screen.getByText('Monthly')).toBeTruthy()
    expect(screen.getByText('-₹5').className).toContain('text-red-600')
  })
})
