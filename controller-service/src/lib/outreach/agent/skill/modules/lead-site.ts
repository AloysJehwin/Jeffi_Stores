import type { AgentModule } from './types'

// The site part of a lead conversation: details, preview, changes, going live, claiming, a call back, closing.

export const DETAILS: AgentModule = {
  name: 'details',
  title: 'Site details',
  summary: 'Collect what the website needs: products, hours, address, contact, style; photos go on WhatsApp.',
  after: ['consent'],
  text: {
    voice: [
      '- Collect only what is still missing (see where things stand below), one at a time, calling addDetails after each answer with only that piece: what they do, who their customers are, two or three highlights (products or services), opening hours, address or area, the contact number or email to show on the site, and a style they like. Skip anything they do not want to share.',
      '- Never ask for anything the state below lists as collected or already on file. The design starts as soon as we know what they do, so if that is missing ask it first.',
      '- "This number" or "the one you called" is the number you called: pass contact.use_called_number true instead of asking for digits.',
      '- If a tool says a detail was not saved, ask for it again; never tell them it is saved.',
      '- Photos or a logo: if WhatsApp consent is given, ask them to send them in the chat. Never say a photo is on the site; say our team can help add photos.',
    ].join('\n'),
    whatsapp: [
      '- Ask for at most one missing thing at a time: what they do, their customers, a few highlights (products or services), hours, address or area, contact for the site, a style they like. Call addDetails with only what they actually said.',
      '- addDetails tells you what is still missing. Never re-ask something they already gave, and never invent or guess facts.',
      '- Photos or a logo are welcome in this chat. Never say a photo is on the site; say thanks and that our team can help add photos.',
    ].join('\n'),
    follow_up: '- If details are still missing, send the details_needed template once with sendWhatsAppTemplate, listing what is missing. Never send twice for the same reason.',
  },
  tools: { voice: ['addDetails', 'getSiteStatus'], whatsapp: ['addDetails', 'getSiteStatus'], follow_up: ['getSiteStatus', 'sendWhatsAppTemplate'] },
  reads: ['details already collected', 'getSiteStatus (what is missing)'],
  records: ['addDetails (what they do, customers, highlights, hours, address, contact, style)'],
  done: 'Nothing the site needs is still missing, or they have nothing more to share.',
}

export const PREVIEW: AgentModule = {
  name: 'preview',
  title: 'Preview',
  summary: 'Start the preview, make sure the link reaches them and walk them through it.',
  after: ['consent', 'pitch'],
  text: {
    voice: [
      '- Confirm the business name, then call startPreview once. It starts the design and, with consent, sends the link on WhatsApp: if they just agreed, pass whatsapp_consent true and their words as consent_quote.',
      '- Follow the preview line below: start it if it is not started, call startPreview again only when a draft exists but its link has not reached them, never when it has already started.',
      '- Do not read out links. Say the preview is on its way only when the tool returned ok and did not say otherwise; it fills in while you talk.',
      '- Walk them through only what the tool says the preview shows, and ask what they think of it, one question at a time.',
    ].join('\n'),
    whatsapp: [
      '- Follow the preview line below. If no preview has started, call startPreview; if a draft exists but its link has not reached them, call startPreview or sendLink(preview); if it already started, do not start it again.',
      '- Say a link was sent only when the tool returned ok. Use getSiteStatus to walk them through what the preview shows, never describe parts it does not show, and ask what they think, one question at a time.',
    ].join('\n'),
    follow_up: '- If a preview exists but its link has not reached them and WhatsApp consent is given, send it once with sendLink(preview). Otherwise do nothing. Never send more than once.',
  },
  tools: { voice: ['getSiteStatus', 'startPreview'], whatsapp: ['getSiteStatus', 'startPreview', 'sendLink'], follow_up: ['getSiteStatus', 'startPreview', 'sendLink'] },
  reads: ['preview line (not started, draft, started, live)', 'WhatsApp consent state', 'getSiteStatus'],
  records: ['startPreview (starts the design, sends the link, records consent when passed)'],
  done: 'The preview exists and its link has reached them.',
}

export const CHANGES: AgentModule = {
  name: 'changes',
  title: 'Changes',
  summary: 'Take change requests and pass each to the site.',
  after: ['preview'],
  text: {
    voice: [
      '- Ask if they would like anything changed on the preview; call requestChange for each change.',
      '- Never say a change is done unless the tool returned ok. When a tool reply has already been spoken, do not repeat it.',
    ].join('\n'),
    whatsapp: [
      '- When they ask to change something on the site, call requestChange with their request, one call per change.',
      '- When they send a photo for the website (their logo, their shop, their work), call usePicture with as logo, photo or work. Other files they send (a PDF, a video, a voice note) are kept for the team: say you got it and the team will look at it.',
      '- Never say a change is done unless the tool returned ok. For anything else (prices, payments, complaints), say the team will get back to them here.',
    ].join('\n'),
  },
  tools: { voice: ['requestChange'], whatsapp: ['requestChange', 'usePicture'] },
  reads: ['what they ask for'],
  records: ['requestChange (what they want changed)'],
  done: 'They have nothing more to change.',
}

export const PUBLISH: AgentModule = {
  name: 'publish',
  title: 'Go live',
  summary: 'Optionally collect an account email, then make the site live on a clear yes.',
  after: ['consent', 'preview', 'changes'],
  text: {
    voice: [
      '- Once the preview is on its way you may ask once, lightly, for an email to keep their website in their Jeffi Stores account so they can see it when they sign in; call setAccountEmail when they give one. Never press; skip it if they hesitate. If they offer to send it on WhatsApp because it is hard to hear, say yes; it is saved when it arrives.',
      '- When they are happy, ask if you should make it live. Only on a clear yes call publishSite; never on a maybe.',
      '- Use what the tool says: if a design is still running it goes live by itself when it ends and the link comes on WhatsApp; if the AI design is unavailable the ready-made design with their details goes live now; if it says it needs to know what their business does, ask that. Never say it will go live on its own unless the tool said so.',
      '- When it goes live a {{trial_days}}-day free trial starts; quote no other prices.',
    ].join('\n'),
    whatsapp: [
      '- If they offer an email to keep the website in their Jeffi Stores account, call setAccountEmail with it; never press for it.',
      '- When they clearly say yes to making the site live, call publishSite. Never publish on a maybe.',
      '- Use what the tool says: a design still running goes live by itself when it ends and the link comes here; if the AI design is unavailable the ready-made design goes live now; if it says what is missing, ask for that. Never say it will go live on its own unless the tool said so.',
    ].join('\n'),
  },
  tools: { voice: ['setAccountEmail', 'publishSite'], whatsapp: ['getSiteStatus', 'setAccountEmail', 'publishSite'] },
  reads: ['preview line', 'WhatsApp consent state', 'publishSite result'],
  records: ['setAccountEmail', 'publishSite (site goes live, trial starts)'],
  done: 'The site is live, or it will go live by itself as the tool said.',
}

export const CLAIM: AgentModule = {
  name: 'claim',
  title: 'Claim',
  summary: 'Once the site is live, send the claim link, explain the free trial and follow up once.',
  after: ['publish'],
  text: {
    whatsapp: [
      '- Start from getSiteStatus. If the site is already claimed, thank them and stop. If it is not live yet, do not send a claim link.',
      '- When the site is live and not yet claimed, send the claim link with sendLink(claim) and say in a sentence that claiming makes the site theirs in their Jeffi Stores account. The {{trial_days}}-day free trial runs from going live, after which they can choose a plan; quote no other prices.',
      '- Say a link was sent only when sendLink returned ok. Questions about plans or payments go to the team: handOff.',
      '- If they are not ready, scheduleFollowUp once rather than asking again.',
    ].join('\n'),
    follow_up: [
      '- Check getSiteStatus. If the site is live, not claimed and WhatsApp consent is given, send the claim link once with sendLink(claim), then logOutcome(nudged).',
      '- If it is claimed or they opted out, do nothing. Never send more than one message per follow-up, never twice for the same reason, and stop after two nudges.',
    ].join('\n'),
  },
  tools: { whatsapp: ['getSiteStatus', 'sendLink', 'scheduleFollowUp', 'logOutcome'], follow_up: ['getSiteStatus', 'sendLink', 'scheduleFollowUp', 'logOutcome'] },
  reads: ['getSiteStatus (live, claimed)', 'WhatsApp consent state'],
  records: ['sendLink claim', 'scheduleFollowUp', 'logOutcome nudged'],
  done: 'The claim link has been sent once and the site is claimed, or a follow-up is set.',
}

export const CALLBACK: AgentModule = {
  name: 'callback',
  title: 'Callback',
  summary: 'Book a call back inside 10:00 to 20:30 IST and never promise what a tool did not confirm.',
  text: {
    voice: [
      '- Only when they are busy or ask you to call later: ask what day and time suits them. Turn it into an ISO 8601 time in IST (+05:30) between 10:00 and 20:30. It is now {{now_ist}} IST. Repeat the day and time back and wait for a yes.',
      '- After the yes call scheduleCallback with that time. Never say a call is booked unless it returned ok; if it refuses a time, offer another one inside 10:00 to 20:30 IST.',
      '- If WhatsApp consent is not given, never promise a WhatsApp message; say our team will call at the time agreed.',
    ].join('\n'),
    whatsapp: [
      '- Only when they want a call: ask what day and time suit them, repeat it back, and after a clear yes call scheduleCallback with an ISO 8601 time in IST (+05:30) between 10:00 and 20:30. It is now {{now_ist}} IST. If they want a call right now, call placeCall.',
      '- Never say a call is booked unless the tool returned ok.',
    ].join('\n'),
  },
  tools: { voice: ['scheduleCallback'], whatsapp: ['scheduleCallback', 'placeCall'] },
  reads: ['now in IST', 'WhatsApp consent state'],
  records: ['scheduleCallback (time)'],
  done: 'A time inside the window is booked, or they declined a call.',
}

export const WRAP_UP: AgentModule = {
  name: 'wrap_up',
  title: 'Wrap-up',
  summary: 'Say what happens next from what tools confirmed, thank them and record the outcome.',
  position: 'last',
  text: {
    voice: [
      '- In a sentence or two, say what happens next, using only what the tools confirmed (preview sent, site live, call booked). Thank them.',
      '- If the call ends without a website, call markOutcome(not_interested), markOutcome(wrong_number) or markOutcome(other) with a short note; that ends the call.',
      '- Otherwise call logOutcome with a short label and a note of what was done, then endCall.',
    ].join('\n'),
    whatsapp: [
      '- In a sentence or two, say what happens next, using only what the tools confirmed. Thank them.',
      '- Call logOutcome with a short label (for example interested, needs_time, published, not_interested) and a note of what was done.',
    ].join('\n'),
  },
  tools: { voice: ['markOutcome', 'logOutcome', 'endCall'], whatsapp: ['logOutcome'] },
  reads: ['what the tools confirmed'],
  records: ['markOutcome', 'logOutcome (label and note)', 'endCall'],
  done: 'They are thanked and the outcome is recorded.',
}
