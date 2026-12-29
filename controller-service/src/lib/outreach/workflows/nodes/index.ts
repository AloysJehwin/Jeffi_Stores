import { agentRouter, agentTeam, aiToolAgent } from './agents'
import { MEMORY_EXECUTORS } from './memory'
import { AI_VOICE_EXECUTORS } from './registry-ai-voice'
import { APPS_EXECUTORS } from './registry-apps'
import { CORE_EXECUTORS } from './registry-core'
import { MESSAGING_EXECUTORS } from './registry-messaging'
import { aiExtract, aiGenerate, aiSentiment, aiSummarize, aiTranslate } from './ai'
import { emailSend, notifyStaff, whatsappButtons, whatsappMedia } from './channels'
import { aiAnswer, aiDecide, aiModerate, aiScore } from './ai-extra'
import { aiClassify } from './classify'
import { contactCheck } from './contact-check'
import { contactConsent } from './consent'
import { CONNECTOR_EXECUTORS } from './connectors'
import { sheetsAppend } from './google-sheets'
import { GOOGLE_EXECUTORS } from './google'
import { dataJson, dataMath, dataRandom } from './data-extra'
import { eventEmit, flowBusinessHours, flowDedupe } from './flow-extra'
import { humanTask } from './human-task'
import { storeCheckoutLink, storeCodConfirm, storePaymentLink, storeProductLink, storeProductSearch, storeReviewRequest, storeTrackShipment, supportTicket } from './store-tools'
import { waitAny } from './wait-any'
import { contactNote, contactTag, dataDate, dataLookup, dataTransform, listAdd } from './data'
import { flowForEachRun } from './fanout'
import { listAggregate, listCompare, listDedupe, listFilter, listFind, listLimit, listMerge, listSort, listSplitOut } from './lists'
import { flowLoop, flowSplit, flowStop, flowSubworkflow, flowWaitUntil } from './flow'
import { flowMerge, flowParallel } from './parallel'
import { humanApproval } from './people'
import { storeOrder } from './store-nodes'
import { contactHandoff, contactOptout, contactUpdate, toolNode } from './contact'
import { httpRequest } from './http'
import { endNode, logicIf, logicSwitch, setValues } from './logic'
import { messageSend } from './message-send'
import { OUTREACH_MAIL_EXECUTORS } from './outreach-mail'
import { dataValidate } from './validate'
import { aiRespond, linkSend, smsTemplate, whatsappTemplate, whatsappText } from './messages'
import { runMeta } from './run-meta'
import { showcaseBuild, showcaseChange, showcaseCompose, showcaseCopy, showcaseFacts, showcasePictures, showcasePreview, showcasePublish, showcaseQa } from './showcase'
import { callCallback, callLast, waitCallEvent } from './call-steps'
import { CALLABLE_EXECUTORS } from './callable'
import { INBOUND_EXECUTORS } from './inbound'
import { TRIGGER_NODES } from './triggers'
import type { NodeExecutor } from './types'
import { itemsOnlyExecutors } from './items-only'
import { aiAgent, callPlace } from './voice'
import { delay, waitEvent, waitReply } from './wait'
import { waitWebhook, webhookRespond } from './webhook'

// One executor per NODE_MANIFEST key; tests/lib/outreach/workflows/node-executors.test.ts keeps the key sets equal.
// Import executors via library/registry (executorOf / NODE_LIBRARY), not from here.
export const NODE_EXECUTORS: Record<string, NodeExecutor> = {
  ...TRIGGER_NODES,
  ...CALLABLE_EXECUTORS,
  ...INBOUND_EXECUTORS,
  ...MEMORY_EXECUTORS,
  ...CONNECTOR_EXECUTORS,
  ...GOOGLE_EXECUTORS,
  'sheets.append': sheetsAppend,
  'ai.tool_agent': aiToolAgent,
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
  'showcase.facts': showcaseFacts,
  'showcase.copy': showcaseCopy,
  'showcase.pictures': showcasePictures,
  'showcase.compose': showcaseCompose,
  'showcase.qa': showcaseQa,
  'showcase.publish': showcasePublish,
  'showcase.preview': showcasePreview,
  'showcase.change': showcaseChange,
  'call.last': callLast,
  'call.callback': callCallback,
  'wait.call_event': waitCallEvent,
  'contact.update': contactUpdate,
  'contact.handoff': contactHandoff,
  'contact.optout': contactOptout,
  tool: toolNode,
  'http.request': httpRequest,
  'agent.router': agentRouter,
  'agent.team': agentTeam,
  'flow.subworkflow': flowSubworkflow,
  'flow.split': flowSplit,
  'flow.wait_until': flowWaitUntil,
  'flow.stop': flowStop,
  'flow.loop': flowLoop,
  'flow.parallel': flowParallel,
  'flow.merge': flowMerge,
  'data.lookup': dataLookup,
  'data.transform': dataTransform,
  'data.date': dataDate,
  'list.add': listAdd,
  'contact.tag': contactTag,
  'contact.note': contactNote,
  'ai.extract': aiExtract,
  'ai.summarize': aiSummarize,
  'ai.translate': aiTranslate,
  'ai.sentiment': aiSentiment,
  'ai.generate': aiGenerate,
  'whatsapp.media': whatsappMedia,
  'whatsapp.buttons': whatsappButtons,
  'email.send': emailSend,
  'message.send': messageSend,
  'data.validate': dataValidate,
  'notify.staff': notifyStaff,
  'human.approval': humanApproval,
  'store.order': storeOrder,
  'flow.dedupe': flowDedupe,
  'flow.business_hours': flowBusinessHours,
  'wait.any': waitAny,
  'wait.webhook': waitWebhook,
  'webhook.respond': webhookRespond,
  'event.emit': eventEmit,
  'data.math': dataMath,
  'run.meta': runMeta,
  'data.random': dataRandom,
  'data.json': dataJson,
  'ai.score': aiScore,
  'ai.decide': aiDecide,
  'ai.answer': aiAnswer,
  'ai.moderate': aiModerate,
  'contact.check': contactCheck,
  'contact.consent': contactConsent,
  'store.payment_link': storePaymentLink,
  'store.review_request': storeReviewRequest,
  'store.track_shipment': storeTrackShipment,
  'store.product_search': storeProductSearch,
  'store.product_link': storeProductLink,
  'store.checkout_link': storeCheckoutLink,
  'store.cod_confirm': storeCodConfirm,
  'support.ticket': supportTicket,
  'human.task': humanTask,
  'flow.for_each_run': flowForEachRun,
  'list.filter': listFilter,
  'list.sort': listSort,
  'list.limit': listLimit,
  'list.dedupe': listDedupe,
  'list.aggregate': listAggregate,
  'list.split_out': listSplitOut,
  'list.merge': listMerge,
  'list.compare': listCompare,
  'list.find': listFind,
  ...MESSAGING_EXECUTORS,
  ...OUTREACH_MAIL_EXECUTORS,
  ...AI_VOICE_EXECUTORS,
  ...APPS_EXECUTORS,
  ...CORE_EXECUTORS,
  ...itemsOnlyExecutors(),
}

export type { KeepWaiting, NodeContext, NodeExecutor, ResumeResult } from './types'
