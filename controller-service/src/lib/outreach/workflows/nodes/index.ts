import { aiClassify } from './classify'
import { contactHandoff, contactOptout, contactUpdate, toolNode } from './contact'
import { httpRequest } from './http'
import { endNode, logicIf, logicSwitch, setValues } from './logic'
import { aiRespond, linkSend, smsTemplate, whatsappTemplate, whatsappText } from './messages'
import { showcaseBuild, showcasePublish } from './showcase'
import { TRIGGER_NODES } from './triggers'
import type { NodeExecutor } from './types'
import { aiAgent, callPlace } from './voice'
import { delay, waitEvent, waitReply } from './wait'

// One executor per NODE_MANIFEST key; tests/lib/outreach/workflows/node-executors.test.ts keeps the key sets equal.
export const NODE_EXECUTORS: Record<string, NodeExecutor> = {
  ...TRIGGER_NODES,
  'whatsapp.template': whatsappTemplate,
  'whatsapp.text': whatsappText,
  'sms.template': smsTemplate,
  'link.send': linkSend,
  'call.place': callPlace,
  'wait.reply': waitReply,
  'wait.event': waitEvent,
  delay,
  'logic.if': logicIf,
  'logic.switch': logicSwitch,
  set: setValues,
  end: endNode,
  'ai.agent': aiAgent,
  'ai.classify': aiClassify,
  'ai.respond': aiRespond,
  'showcase.build': showcaseBuild,
  'showcase.publish': showcasePublish,
  'contact.update': contactUpdate,
  'contact.handoff': contactHandoff,
  'contact.optout': contactOptout,
  tool: toolNode,
  'http.request': httpRequest,
}

export type { NodeContext, NodeExecutor, ResumeResult } from './types'
