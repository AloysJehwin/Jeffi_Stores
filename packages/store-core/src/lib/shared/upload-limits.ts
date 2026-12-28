import limits from './upload-limits.json'

// Next holds every request body in memory while middleware runs, at about eight times its size at peak, and cuts it
// at middlewareClientMaxBodySize (next.base.js) without telling the route. Larger files go to storage presigned.
const MB = 1024 * 1024
// Multipart boundaries and the other form fields.
const FRAMING = 64 * 1024
const DEFAULT_MAX_BYTES = 10 * MB

/** The most one upload through an app route can carry: a file, or all the files of one request. */
export const UPLOAD_MAX_BYTES = limits.uploadMb * MB

// The routes that take more than 10 MB. The middleware refuses a larger body anywhere else.
const LARGE_PATHS = [
  /^\/api\/admin\/drive\/files$/,
  /^\/api\/admin\/(support\/sessions|whatsapp\/chats)\/[^/]+\/attachments$/,
  /^\/api\/admin\/customers\/[^/]+\/notes$/,
  /^\/api\/admin\/data-source\/import$/,
  /^\/api\/admin\/ajio\/(reports|stock\/file)$/,
  /^\/api\/admin\/(ajio|flipkart|myntra)\/(listings|listings\/export|settlements\/import)$/,
  /^\/api\/admin\/marketplaces\/[a-z][a-z_]{1,31}\/(listings|listings\/export|settlements\/import|reports|stock\/file)$/,
  /^\/api\/admin\/ecom\/outreach\/(lists|lists\/preview|agents\/[^/]+\/jobs\/import)$/,
  /^\/api\/admin\/ecom\/support\/incidents\/[^/]+\/files$/,
  /^\/api\/ecom\/support\/incidents\/files$/,
  /^\/api\/support\/sessions\/[^/]+\/attachments$/,
  /^\/api\/gallery\/upload$/,
  /^\/api\/staff\/notes$/,
  /^\/api\/reviews$/,
  /^\/api\/forms\/[^/]+\/submit$/,
  /^\/api\/vault\/local\//,
]

/** The largest request body a path accepts, framing included. */
export function requestBodyLimit(pathname: string): number {
  return (LARGE_PATHS.some(p => p.test(pathname)) ? UPLOAD_MAX_BYTES : DEFAULT_MAX_BYTES) + FRAMING
}
