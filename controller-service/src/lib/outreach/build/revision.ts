// A claimed site gets no free AI version from a call or chat any more: its owner changes it in the dashboard, with the
// ready-made designs and the site's own AI budget. The type stays for the call tool's note until it stops reading it.

/** What a request for a new version led to (none is made any more). */
export type RevisionAsk = 'started' | 'building' | 'ready' | 'same' | 'discarded' | 'not_ready' | 'limit' | 'ai_down'
