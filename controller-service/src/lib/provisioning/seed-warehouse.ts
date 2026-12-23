import { deriveCode } from '@/lib/warehouses/schemas'
import { syncOpenShelf } from '@/lib/warehouses/open-shelf'

// A new store's first warehouse, from its onboarding one: the default, with its open shelf and,
// when the pickup was registered, its Delhivery link. A store with any warehouse (a restored DB) keeps its own.

type Client = { query: (sql: string, params?: unknown[]) => Promise<{ rows: any[] }>; release: () => void }
type Pool = { connect: () => Promise<Client> }

export interface DefaultWarehouse {
  name: string
  pincode?: string | null
  address?: string | null
  phone?: string | null
  contactName?: string | null
  /** The pickup name registered at Delhivery, when it was. */
  delhiveryName?: string | null
  /** The country's English name, as warehouses.country holds it; left out, the column's default (India) stands. */
  country?: string | null
}

export async function seedDefaultWarehouse(pool: Pool, w: DefaultWarehouse): Promise<'created' | 'exists'> {
  const c = await pool.connect()
  try {
    await c.query('BEGIN')
    const { rows: any } = await c.query(`SELECT 1 FROM warehouses LIMIT 1`)
    if (any.length) {
      await c.query('ROLLBACK')
      return 'exists'
    }
    const code = deriveCode(w.name)
    const values = [w.name, code, w.address || null, w.pincode || null, w.phone || null, w.contactName || null]
    const { rows } = w.country
      ? await c.query(
          `INSERT INTO warehouses (name, code, address, pincode, phone, contact_name, country, is_active, is_default)
           VALUES ($1, $2, $3, $4, $5, $6, $7, true, true) RETURNING id`,
          [...values, w.country]
        )
      : await c.query(
          `INSERT INTO warehouses (name, code, address, pincode, phone, contact_name, is_active, is_default)
       VALUES ($1, $2, $3, $4, $5, $6, true, true) RETURNING id`,
          values
        )
    const id = rows[0].id as string
    await syncOpenShelf(c, { id, code, is_active: true })
    if (w.delhiveryName)
      await c.query(
        `INSERT INTO warehouse_provider_locations (warehouse_id, provider, remote_name, status, synced_at)
         VALUES ($1, 'delhivery', $2, 'synced', now()) ON CONFLICT (warehouse_id, provider) DO NOTHING`,
        [id, w.delhiveryName]
      )
    await c.query('COMMIT')
    return 'created'
  } catch (e) {
    await c.query('ROLLBACK').catch(() => {})
    throw e
  } finally {
    c.release()
  }
}
