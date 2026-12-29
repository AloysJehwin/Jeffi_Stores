import { describe, it, expect } from 'vitest'
import { render, screen } from '@testing-library/react'
import { checkSection } from '@/lib/site/code/compile'
import { makeEnv, renderNode } from '@/components/visitor/site/code/interpret'
import { sampleSiteData } from '@/lib/site/data'

// Tabs written with .map(), as the minimalist theme does: each item comes in a fragment of its own, which must not hide its label.
const src = `const EDITS = [{ label: 'New in' }, { label: 'Best sellers' }, { label: 'On sale' }]
export default function Section() {
  return (
    <Tabs variant="underline" align="left">
      {EDITS.map((t, i) => (
        <Tab label={t.label}>
          <p>{t.label} picks</p>
        </Tab>
      ))}
    </Tabs>
  )
}
`

describe('tabs from a list', () => {
  it('name each tab as the design does', () => {
    const r = checkSection(src, { page: 'home' })
    if (!r.ok) throw new Error(JSON.stringify(r.issues))
    const data = sampleSiteData({ store: { name: 'Walk Store' }, categories: [], brands: [], products: [], reviews: [] })
    render(<div>{renderNode(r.ast, makeEnv({ data, page: 'home', sectionId: 'cs-tabs' }))}</div>)
    expect(screen.getAllByRole('tab').map(t => t.textContent)).toEqual(['New in', 'Best sellers', 'On sale'])
    expect(screen.getByText('New in picks')).toBeInTheDocument()
  })
})
