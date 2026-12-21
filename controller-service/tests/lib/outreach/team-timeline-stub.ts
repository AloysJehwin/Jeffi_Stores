// The Team WhatsApp timeline switched off for outreach tests: they check the outreach rows, not the timeline.
export const leadAudience = async () => 'customer' as const
export const takenOver = async () => false
export const isTeamActor = () => false
export const senderOfActor = () => ({ sender: 'system' as const, workflowId: null, authorId: null })
export const mirrorOutreachSend = async () => {}
export const mirrorOutreachInbound = async () => {}
export const recordCallEntry = async () => {}
export const recordTimeline = async () => null
