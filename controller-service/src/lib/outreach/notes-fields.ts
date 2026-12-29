// The inputs the notes can fill before the call (notes-read.ts reads them); no imports, so the start form can use it.

export const NOTE_FIELDS = ['address', 'city', 'hours', 'owner_name', 'google_rating', 'rating_source', 'review_count', 'years_running', 'customers_like', 'services', 'google_maps_url'] as const
export type NoteField = (typeof NOTE_FIELDS)[number]

/** The inputs among the workflow's that the notes can fill; none (or no input named notes) means nothing to read. */
export const readableInputs = (names: readonly string[]): NoteField[] => (names.includes('notes') ? NOTE_FIELDS.filter(f => names.includes(f)) : [])
