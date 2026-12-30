// Lets the info pane put text into the open chat's message box ("tell the customer" after an order action).
// The thread registers its composer; a fill for another chat is ignored.

type Filler = (text: string) => void

const fillers = new Map<string, Filler>()

export function registerComposer(chatId: string, fill: Filler): () => void {
  fillers.set(chatId, fill)
  return () => {
    if (fillers.get(chatId) === fill) fillers.delete(chatId)
  }
}

/** Replace the chat's draft with `text` and focus the box. False when that chat's thread is not open. */
export function fillComposer(chatId: string, text: string): boolean {
  const fill = fillers.get(chatId)
  if (!fill) return false
  fill(text)
  return true
}
