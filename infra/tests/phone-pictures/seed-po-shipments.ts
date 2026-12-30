// Shipments of PO-TEST-1 (sent) and PO-TEST-2 (partial), for the admin's shipments card, the supplier pages and the
// supplier's own page (walks/admin-r30-po.json, walks/documents-r30.json). Ids 1100 to 1199. Made-up data only.
type Row = Record<string, unknown>
type Helpers = {
  add: (table: string, rows: Row[]) => Promise<void>
  id: (n: number) => string
  ago: (days: number) => Date
  day: (ahead: number) => string
  pool: { query: (sql: string, args?: unknown[]) => Promise<{ rows: Row[] }> }
  extra: (what: string, f: () => Promise<unknown>) => Promise<void>
}

// The supplier page's link is the order's view token, stored: fixed here so the walk knows it.
const TOKEN_1 = '00000000-0000-4000-9000-000000001190'
const TOKEN_2 = '00000000-0000-4000-9000-000000001191'

export default async function seedPoShipments({ add, id, ago, day, pool, extra }: Helpers) {
  await pool.query(`UPDATE purchase_orders SET view_token = $1 WHERE id = $2`, [TOKEN_1, id(71)])
  await pool.query(`UPDATE purchase_orders SET view_token = $1 WHERE id = $2`, [TOKEN_2, id(72)])

  const ship = (n: number, po: number, seq: number, more: Row): Row => ({ id: id(n), po_id: id(po), seq, created_by: 'supplier', dispatched_on: day(-2), created_at: ago(2), updated_at: ago(1), ...more })
  await add('po_shipments', [
    // On the way: courier with a tracking link and two papers.
    ship(1101, 71, 1, {
      mode: 'courier', carrier_name: 'Test Express Logistics and Courier Services Private Limited', tracking_number: 'TESTAWB0012345678901',
      tracking_url: 'https://track.example.com/awb/{number}', expected_on: day(2), parcels: 3, weight_kg: 18.5, status: 'in_transit', status_at: ago(0.5),
      note: 'Three cartons, the drills packed in their own cases (test data)',
    }),
    // Called off: its quantities count as not sent again.
    ship(1102, 71, 2, { mode: 'courier', carrier_name: 'Test Parcel Service', tracking_number: 'TESTPS998877', expected_on: day(4), cancelled_at: ago(1) }),
    // Received into stock.
    ship(1103, 72, 1, {
      mode: 'transporter', carrier_name: 'Test Road Carriers', tracking_number: 'LR-TEST-4411', vehicle_number: 'KA01AB1234', driver_name: 'Test Driver',
      dispatched_on: day(-14), expected_on: day(-10), status: 'delivered', status_at: ago(10), received_at: ago(9), created_at: ago(14),
    }),
    // Late: expected four days ago, still on the road.
    ship(1104, 72, 2, {
      mode: 'transporter', carrier_name: 'Test Interstate Transport Company With a Long Registered Name', tracking_number: 'LR-TEST-5520',
      vehicle_number: 'MH12XY9876', driver_name: 'Test Driver With a Longer Name', driver_phone: '9876500099', eway_bill_no: '991234567890',
      dispatched_on: day(-8), expected_on: day(-4), parcels: 1, weight_kg: 142, status: 'in_transit', status_at: ago(5), late_notified_at: ago(3), created_at: ago(8),
    }),
  ])
  await add('po_shipment_items', [
    { shipment_id: id(1101), po_item_id: id(74), quantity: 10 },
    { shipment_id: id(1102), po_item_id: id(73), quantity: 1 },
    { shipment_id: id(1103), po_item_id: id(75), quantity: 2 },
    { shipment_id: id(1104), po_item_id: id(75), quantity: 3 },
  ])
  // Rows only: no file behind them, the walks open no paper.
  const paper = (n: number, s: number, kind: string, name: string, type: string, size: number): Row => ({
    id: id(n), shipment_id: id(s), kind, storage_key: `po-shipments/test/${id(s)}/${id(n)}.${type === 'application/pdf' ? 'pdf' : 'jpg'}`,
    file_name: name, content_type: type, size_bytes: size, uploaded_by: 'supplier', created_at: ago(2),
  })
  await add('po_shipment_documents', [
    paper(1111, 1101, 'invoice', 'Test-Invoice-INV-2026-00123-for-PO-TEST-1.pdf', 'application/pdf', 182044),
    paper(1112, 1101, 'lr', 'Test-consignment-note-photo.jpg', 'image/jpeg', 954321),
    paper(1113, 1104, 'ewaybill', 'Test-e-way-bill.pdf', 'application/pdf', 64200),
  ])
  const ev = (n: number, s: number, kind: string, at: number, more: Row = {}): Row => ({ id: id(n), shipment_id: id(s), kind, happened_at: ago(at), created_at: ago(at), source: 'supplier', ...more })
  await add('po_shipment_events', [
    ev(1121, 1101, 'created', 2, { status: 'created' }),
    ev(1122, 1101, 'edited', 1.8, { note: 'tracking_number' }),
    ev(1123, 1101, 'status', 1, { status: 'picked_up', location: 'Test Hub, Peenya', source: 'staff' }),
    ev(1124, 1101, 'status', 0.5, { status: 'in_transit', location: 'Test Sorting Centre, Hosur Road', source: 'staff' }),
    ev(1125, 1102, 'created', 2, { status: 'created' }),
    ev(1126, 1102, 'cancelled', 1),
    ev(1127, 1103, 'created', 14, { status: 'created' }),
    ev(1128, 1103, 'status', 10, { status: 'delivered', location: 'Store gate', source: 'staff' }),
    ev(1129, 1103, 'received', 9, { source: 'staff' }),
    ev(1130, 1104, 'created', 8, { status: 'created' }),
    ev(1131, 1104, 'status', 5, { status: 'in_transit', location: 'Test Toll Plaza, NH 48', source: 'staff' }),
    ev(1132, 1104, 'late', 3, { source: 'system' }),
  ])
  // The received one points at a receipt of PO-TEST-2 when there is one.
  await extra('received shipment receipt', async () => {
    const grn = (await pool.query(`SELECT id FROM grns WHERE po_id = $1 ORDER BY created_at LIMIT 1`, [id(72)])).rows[0]?.id
    if (!grn) return
    await pool.query(`UPDATE po_shipments SET grn_id = $1 WHERE id = $2 AND grn_id IS NULL`, [grn, id(1103)])
    await pool.query(`UPDATE grns SET shipment_id = $1 WHERE id = $2 AND shipment_id IS NULL`, [id(1103), grn])
  })
}
