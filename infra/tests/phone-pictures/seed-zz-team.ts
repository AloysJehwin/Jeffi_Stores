// Team chats with a few lines in both panels (walks/admin-r03.json, controller-r03.json). Made-up people.
type Helpers = { pool: { query: (sql: string, params?: unknown[]) => Promise<{ rows: any[] }> }; extra: (what: string, f: () => Promise<unknown>) => Promise<void> }
const id = (n: number) => `00000000-0000-4000-9000-${String(n).padStart(12, '0')}`

export default async function seedTeam({ pool, extra }: Helpers) {
  const first = async (sql: string) => (await pool.query(sql)).rows[0]?.id as string | undefined
  const chat = async (prefix: string, me: string, n: number) => {
    await pool.query(`INSERT INTO ${prefix}team_channels (id, kind, name, topic, created_by, last_message_at) VALUES ($1, 'group', 'Test dispatch team', 'Made-up chat', $2, now()) ON CONFLICT DO NOTHING`, [id(n), me])
    await pool.query(`INSERT INTO ${prefix}team_channel_members (channel_id, admin_id, role) VALUES ($1, $2, 'owner') ON CONFLICT DO NOTHING`, [id(n), me])
    for (const [i, body] of ['The parcels for today are packed.', 'Please call the courier before four, the van is late again.', 'Done, they come at half past three.'].entries())
      await pool.query(`INSERT INTO ${prefix}team_messages (id, channel_id, author_id, body, created_at) VALUES ($1, $2, $3, $4, now() - make_interval(mins => $5)) ON CONFLICT DO NOTHING`, [id(n + 1 + i), id(n), me, body, 30 - i * 5])
  }
  await extra('a team chat in the admin', async () => {
    const me = await first(`SELECT id FROM admins WHERE role = 'super_admin' ORDER BY created_at LIMIT 1`)
    if (me) await chat('', me, 2001)
  })
  await extra("a team chat in the controller", async () => {
    // The member ui-kit/session.ts signs in later: the same address and the same onboarded state, so it keeps this row.
    const email = 'uitest-controller@jeffi.test'
    await pool.query(`INSERT INTO controller_users (email, name, role, status, email_verified_at, totp_step_at, recovery_codes_at, terms_accepted_at, onboarded_at)
      VALUES ($1, 'UI test', 'administrator', 'active', now(), now(), now(), now(), now()) ON CONFLICT (email) DO NOTHING`, [email])
    const me = (await pool.query(`SELECT id FROM controller_users WHERE email = $1`, [email])).rows[0]?.id as string | undefined
    if (me) await chat('ctl_', me, 2011)
  })
}
