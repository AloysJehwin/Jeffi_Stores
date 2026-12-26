// The codes that count single pieces. A category with another one (BOX, KGS…) sells by that unit: the quantity stands.
const PIECE_UQC = new Set(['NOS', 'PCS', 'UNT'])

/** How much of a line the government's forms count, in its category's unit code: 3 boxes of 10 are 30 NOS. */
export const countedQuantity = (line: { uqc?: string | null; quantity?: unknown; pieces?: unknown }): number =>
  Number(PIECE_UQC.has((line.uqc || 'NOS').toUpperCase()) ? (line.pieces ?? line.quantity) : line.quantity) || 0
