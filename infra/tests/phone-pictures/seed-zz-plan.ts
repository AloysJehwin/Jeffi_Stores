// The made-up shop on the Basic plan (walks/admin-r02.json): Home without the AI assistant.
type Helpers = { pool: { query: (sql: string, params?: unknown[]) => Promise<unknown> }; extra: (what: string, f: () => Promise<unknown>) => Promise<void> }

export default async function seedPlan({ pool, extra }: Helpers) {
  await extra('the Basic plan', () => pool.query(`UPDATE tenants SET plan_id = (SELECT id FROM plans WHERE slug = 'basic') WHERE slug = 'platform'`))
}
