// The delivery speed an order was placed with. Kept apart from same-day.ts so order commits import no carrier code.

export type DeliverySpeed = 'standard' | 'same_day' | 'next_day'
export type FastDeliverySpeed = Exclude<DeliverySpeed, 'standard'>

export function isDeliverySpeed(v: unknown): v is DeliverySpeed {
  return v === 'standard' || v === 'same_day' || v === 'next_day'
}

export function isFastSpeed(v: unknown): v is FastDeliverySpeed {
  return v === 'same_day' || v === 'next_day'
}

/** Records a fast speed on a placed order and moves its delivery date to the promised day. */
export async function recordDeliverySpeed(
  db: { query: (text: string, params?: any[]) => Promise<unknown> },
  orderId: string,
  quote: { speed: FastDeliverySpeed; promiseAt: string; warehouseId: string | null }
): Promise<void> {
  await db.query(
    `UPDATE orders SET delivery_speed = $4, delivery_promise_at = $2::timestamptz,
       estimated_delivery_date = ($2::timestamptz AT TIME ZONE 'Asia/Kolkata')::date,
       warehouse_assigned_by = CASE WHEN warehouse_id IS NULL THEN 'auto' ELSE warehouse_assigned_by END,
       warehouse_assigned_at = CASE WHEN warehouse_id IS NULL THEN NOW() ELSE warehouse_assigned_at END,
       warehouse_id = COALESCE(warehouse_id, $3::uuid), updated_at = NOW()
     WHERE id = $1`,
    [orderId, quote.promiseAt, quote.warehouseId, quote.speed]
  )
}
