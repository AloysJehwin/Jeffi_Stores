// The Numbers tab of Site Controls (walks/admin-r30-numbers.json): two kinds with a format of their own, one of them
// long, one whose endings ran short.
type H = {
  add: (table: string, rows: Record<string, unknown>[]) => Promise<void>
  J: (v: unknown) => string
  ago: (days: number) => Date
  extra: (what: string, f: () => Promise<unknown>) => Promise<void>
}

export default async function seedNumbers({ add, J, ago, extra }: H) {
  const since = ago(3).toISOString()
  await extra('number formats', async () => {
    await add('site_settings', [
      { key: 'number_formats', value: J({ v: 1, kinds: {
        quotation: { since, format: { blocks: [{ type: 'text', value: 'TESTSHOPQT' }, { type: 'fact', fact: 'customer' }, { type: 'date', style: 'yyyymmdd' }], separator: '-', random: { length: 6, chars: 'mixed' } } },
        ticket: { since, format: { blocks: [{ type: 'text', value: 'HELP' }, { type: 'date', style: 'yymmdd' }], separator: '-', random: { length: 4, chars: 'digits' } } },
      } }) },
      { key: 'number_widened_ticket', value: ago(1).toISOString() },
    ])
  })
}
