// node --test infra/scripts/check-adjustable-cards.test.mjs
import test from 'node:test'
import assert from 'node:assert/strict'
import { analyse, compare, exportsOf, importsOf, inScope, parseAllowlist, scan } from './check-adjustable-cards.mjs'

const A = 'admin-service/src/app/(admin)/admin'
const run = files => analyse(new Map(Object.entries(files))).findings.map(f => `${f.kind} ${f.file.split('/').pop()} ${f.decl} ${f.tag}`)

test('the scanner sees JSX through strings, comments, text and type arguments', () => {
  const src = [
    "const re = /<Kpi/g",
    "// <Kpi label='a' />",
    "const a = x < y ? 1 : 2",
    'export function A() {',
    "  const s = '<ChartCard>'",
    '  return (',
    "    <DataTable<Row> rows={rows}>",
    "      <p>Don't <b>stop</b></p>",
    '      {items.map(i => <Kpi key={i} label={`${i}`} value="1" />)}',
    '    </DataTable>',
    '  )',
    '}',
  ].join('\n')
  const { elements, broken } = scan(src)
  assert.equal(broken, 0)
  assert.deepEqual(elements.map(e => e.name), ['DataTable', 'p', 'b', 'Kpi'])
  assert.equal(elements[3].parent, elements[0])
})

test('a card in an area, or held by a variable rendered in one, is fine', () => {
  const findings = run({
    [`${A}/x/Page.tsx`]: [
      "import { WidgetArea } from '@/components/admin/widgets/WidgetArea'",
      'export default function Page() {',
      '  const tiles = [<Kpi key="b" label="b" value="2" />]',
      '  return (',
      '    <div>',
      '      <WidgetArea area="x.overview.kpis">',
      '        <Kpi label="a" value="1" />',
      '        {tiles}',
      '      </WidgetArea>',
      '      <Kpi label="c" value="3" />',
      '    </div>',
      '  )',
      '}',
    ].join('\n'),
  })
  assert.deepEqual(findings, ['outside Page.tsx Page Kpi'])
})

test('without semicolons a bracket is held by the last declaration, unless a statement starts after it', () => {
  const findings = run({
    [`${A}/x/Board.tsx`]: [
      "import { WidgetArea } from '@/components/admin/widgets/WidgetArea'",
      'export default function Board({ ids }) {',
      "  const label = ids.length ? 'some' : 'none'",
      '  const tile = id => {',
      '    switch (id) {',
      "      case 'a':",
      '        return <Kpi key={id} label={label} value="1" />',
      '    }',
      '  }',
      '  const extra = ids.length',
      '  if (extra) {',
      '    return <ChartCard title="b">x</ChartCard>',
      '  }',
      '  return <WidgetArea area="x.board.kpis">{ids.map(tile)}{extra}</WidgetArea>',
      '}',
    ].join('\n'),
  })
  assert.deepEqual(findings, ['outside Board.tsx Board ChartCard'])
})

test('a component counts as in an area when every use of it is', () => {
  const files = {
    [`${A}/y/Tiles.tsx`]: "export function Tiles() {\n  return <><Kpi label='a' value='1' /><ChartCard title='t'>x</ChartCard></>\n}\n",
    [`${A}/y/page.tsx`]: "import { Tiles } from './Tiles'\nexport default function Page() {\n  return <WidgetArea area='y.kpis'><Tiles /></WidgetArea>\n}\n",
  }
  assert.deepEqual(run(files), ['several page.tsx Page Tiles'])
  files[`${A}/y/other/page.tsx`] = "import { Tiles } from '../Tiles'\nexport default function Other() {\n  return <Tiles />\n}\n"
  assert.deepEqual(run(files).sort(), ['outside Tiles.tsx Tiles ChartCard', 'outside Tiles.tsx Tiles Kpi', 'several page.tsx Page Tiles'])
})

test('a component that draws one card is reported where it is used', () => {
  const files = {
    [`${A}/z/shared.tsx`]: "export function SummaryCard({ label }: { label: string }) {\n  return <Kpi label={label} value='1' />\n}\n",
    [`${A}/z/page.tsx`]: "import { SummaryCard } from './shared'\nexport default function Page() {\n  return <div><SummaryCard label='a' /></div>\n}\n",
  }
  assert.deepEqual(run(files), ['outside page.tsx Page SummaryCard'])
})

test('a wrapper that puts its children into an area covers them', () => {
  const findings = run({
    [`${A}/w/page.tsx`]: [
      'function Row({ children }: { children: React.ReactNode }) {',
      "  return <WidgetArea area='w.kpis'>{children}</WidgetArea>",
      '}',
      'export default function Page() {',
      "  return <Row><Kpi label='a' value='1' /></Row>",
      '}',
    ].join('\n'),
  })
  assert.deepEqual(findings, [])
})

test('a wrapper that puts one of its props into an area covers what that prop holds, not its other props', () => {
  const findings = run({
    [`${A}/w/tab.tsx`]: [
      'export function Tab({ kpis, extra }: { kpis: (d: D) => React.ReactNode; extra?: React.ReactNode }) {',
      "  return <div><WidgetArea area='w.kpis'>{kpis(data)}</WidgetArea>{extra}</div>",
      '}',
    ].join('\n'),
    [`${A}/w/page.tsx`]: [
      "import { Tab } from './tab'",
      'export default function Page() {',
      '  return (',
      '    <Tab',
      '      skeleton={<p>{1}</p>}',
      "      kpis={d => (<><Kpi label='a' value='1' /><Kpi label='b' value='2' /></>)}",
      "      extra={<ChartCard title='c'>x</ChartCard>}",
      '    />',
      '  )',
      '}',
    ].join('\n'),
  })
  assert.deepEqual(findings, ['outside page.tsx Page ChartCard'])
})

test("a fragment's children are the area's own cards; one of them that draws several is reported", () => {
  const files = {
    [`${A}/f/page.tsx`]: "export default function Page() {\n  return <WidgetArea area='f.kpis'>{on && <><Kpi label='a' value='1' /><Kpi label='b' value='2' /></>}</WidgetArea>\n}\n",
  }
  assert.deepEqual(run(files), [])
  files[`${A}/f/page.tsx`] = files[`${A}/f/page.tsx`].replace("<Kpi label='b' value='2' />", "<div><Kpi label='b' value='2' /><Kpi label='c' value='3' /></div>")
  assert.deepEqual(run(files), ['several page.tsx Page div'])
})

test('a loading fallback and a chart in its section are no further cards', () => {
  const findings = run({
    [`${A}/l/page.tsx`]: [
      "function CardLoading() {\n  return <DashCard title='x' />\n}",
      'function GrowBars() {\n  return <BarSeries rows={[]} />\n}',
      'export default function Page() {',
      '  return (',
      "    <WidgetArea area='l.blocks'>",
      "      <Suspense fallback={<CardLoading />}><RevenueCard /></Suspense>",
      "      <Section title='a'><GrowBars /></Section>",
      '    </WidgetArea>',
      '  )',
      '}',
    ].join('\n'),
  })
  assert.deepEqual(findings, [])
})

test('a section counts as a card when it holds a chart; dialogs and loading twins are left out', () => {
  const findings = run({
    [`${A}/v/page.tsx`]: [
      'export default function Page() {',
      '  return (',
      '    <>',
      "      <Section title='a'><TrendChart data={[]} /></Section>",
      "      <Section title='b'><p>text</p></Section>",
      "      <ConfirmDialog><Kpi label='c' value='1' /></ConfirmDialog>",
      '    </>',
      '  )',
      '}',
      "export function PageSkeleton() {\n  return <Kpi label='d' value='1' />\n}",
    ].join('\n'),
    [`${A}/v/loading.tsx`]: "export default function Loading() {\n  return <DashCard title='x' />\n}\n",
  })
  assert.deepEqual(findings, ['outside page.tsx Page Section'])
})

test('imports, re-exports and lazy imports are read', () => {
  assert.deepEqual([...importsOf("import A, { b as C, type D } from './x'\nconst L = dynamic(() => import('./y').then(m => m.Z))\n").names], [
    ['A', { spec: './x', name: 'default' }],
    ['C', { spec: './x', name: 'b' }],
    ['L', { spec: './y', name: 'Z' }],
  ])
  const ex = exportsOf("export function A() {}\nexport default function B() {}\nexport { C as D } from './c'\nexport * from './e'\n")
  assert.deepEqual([...ex.local], [['A', 'A'], ['default', 'B']])
  assert.deepEqual(ex.named, [{ name: 'D', imported: 'C', spec: './c' }])
  assert.deepEqual(ex.star, ['./e'])
})

test('the allowlist names a component or a whole file, with its reason', () => {
  const allow = parseAllowlist('# comment\na.tsx Page # waits for the console session\nb.tsx *\n')
  assert.deepEqual(allow.map(a => [a.file, a.decl]), [['a.tsx', 'Page'], ['b.tsx', '*']])
  const findings = [{ file: 'a.tsx', decl: 'Page' }, { file: 'b.tsx', decl: 'X' }, { file: 'c.tsx', decl: 'Y' }]
  assert.deepEqual(compare(findings, allow), { open: [{ file: 'c.tsx', decl: 'Y' }], stale: [] })
  assert.deepEqual(compare([], allow).stale.length, 2)
})

test('checks the admin, the store-core admin components and the console, not tests or the areas themselves', () => {
  assert.equal(inScope(`${A}/orders/page.tsx`), true)
  assert.equal(inScope('controller-service/src/app/(controller)/controller/page.tsx'), true)
  assert.equal(inScope('infra/shared/store-core/src/components/admin/kit/core.tsx'), true)
  assert.equal(inScope('infra/shared/store-core/src/components/admin/widgets/WidgetArea.tsx'), false)
  assert.equal(inScope(`${A}/orders/page.test.tsx`), false)
  assert.equal(inScope('controller-service/src/app/(ecom)/ecom/apps/_demos/DashboardDemo.tsx'), false)
  assert.equal(inScope('storefront-service/src/app/page.tsx'), false)
})
