/** Whether a message has something to send: a library one needs a channel, an older one has its template. */
export const messageHasContent = (m: { template_key: string; channels?: object | null }): boolean =>
  m.template_key !== 'library' || Object.keys(m.channels ?? {}).length > 0
