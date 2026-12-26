// An enquiry of IndiaMART, TradeIndia or JustDial (channel_enquiries) follows the quotation the staff made from it.

type Db = { query: (sql: string, params?: any[]) => Promise<unknown> }

/** Its quotation went out. */
export const enquiryQuoted = (db: Db, quotationId: string) =>
  db.query(`UPDATE channel_enquiries SET status = 'quoted', status_at = now(), updated_at = now() WHERE quotation_id = $1 AND status NOT IN ('quoted', 'won')`, [quotationId])

/** Its quotation became an order. A draft invoice counts once it is issued. */
export const enquiryWon = (db: Db, orderId: string) =>
  db.query(
    `UPDATE channel_enquiries e SET status = 'won', status_at = now(), updated_at = now()
       FROM quotations q WHERE q.converted_order_id = $1 AND e.quotation_id = q.id AND e.status <> 'won'`,
    [orderId]
  )
