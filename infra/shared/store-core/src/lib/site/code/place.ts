/**
 * Where an element sits in its parent's grid or row. A wrapper drawn around it is the grid's child, so it takes these
 * over (Reveal, parts/common.tsx): a column inside the wrapper would else be squeezed into a single track.
 */
export const PLACE = /^(?:[a-z0-9-]+:)*-?(?:col-|row-|order-|self-|justify-self-|place-self-|grow|shrink|basis-|flex-(?:1|auto|initial|none|\[)|min-w-0$)/
