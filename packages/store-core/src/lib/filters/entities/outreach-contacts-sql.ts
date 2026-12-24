// SQL the contacts list shares with the controller's Home and contact page, kept apart from the list's access check.

/** A row `q` of outreach_events: something asked on a call that nobody has marked as answered since. */
export const OPEN_QUESTION_SQL = `q.kind = 'team_question' AND NOT EXISTS (SELECT 1 FROM outreach_events a WHERE a.contact_id = q.contact_id AND a.kind = 'question_answered' AND a.id > q.id)`
/** A contact `c` waiting for our answer. A store owner's question is answered in the owner inbox. */
export const HAS_OPEN_QUESTION_SQL = `c.kind IS DISTINCT FROM 'owner' AND EXISTS (SELECT 1 FROM outreach_events q WHERE q.contact_id = c.id AND ${OPEN_QUESTION_SQL})`

/** Last four digits only, like maskPhone in the outreach UI. */
export const MASKED_PHONE_SQL = (col = 'c.phone') => `CASE WHEN ${col} IS NULL THEN NULL ELSE '••••' || right(regexp_replace(${col}, '\\D', '', 'g'), 4) END`
