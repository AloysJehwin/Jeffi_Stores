import {
  Bell, Bot, Braces, BrainCircuit, Calculator, CalendarDays, CircleStop, Clock, Code, Copy, CreditCard, Database, Dices, FileText, GitBranch, GitMerge, Globe, Hash, Headphones, Image as ImageIcon, Languages,
  LifeBuoy, Link, ListChecks, ListFilter, Mail, MessageCircle, MessageSquare, MessagesSquare, Mic, Package, Pencil, Phone, Plug, Repeat, Reply, Rss, Send, Shuffle, Sigma, Sheet, ShieldCheck, ShoppingBag, ShoppingCart, Sparkles,
  Split, Star, Store, Tag, Timer, User, UserCheck, Users, Variable, Volume2, Webhook, Workflow, Wrench, Zap, type LucideIcon,
} from 'lucide-react'
import type { NodeSpec } from '@controller/lib/outreach/workflows/node-manifest'
import { CATEGORY_ICON } from './graph-utils'

// A node's `icon` is a Tabler icon name (what the manifest author knows); the editor draws lucide, so the names are mapped here.
// Brand icons do not exist in lucide: the closest generic one stands in. A name not listed falls back to the category's icon.
const BY_NAME: Record<string, LucideIcon> = {
  'brand-whatsapp': MessageCircle, 'brand-slack': Hash, 'brand-telegram': Send, 'brand-discord': MessagesSquare, 'brand-teams': MessagesSquare, 'brand-google': Globe,
  'brand-gmail': Mail, 'brand-google-calendar': CalendarDays, 'brand-google-sheets': Sheet, 'brand-openai': Sparkles, 'brand-anthropic': Sparkles,
  message: MessageSquare, 'message-circle': MessageCircle, 'message-2': MessageSquare, messages: MessagesSquare, sms: MessageSquare, mail: Mail, send: Send, 'send-2': Send, reply: Reply,
  phone: Phone, 'phone-call': Phone, 'phone-incoming': Phone, 'phone-outgoing': Phone, headset: Headphones, microphone: Mic, 'volume-2': Volume2, volume: Volume2, 'device-speaker': Volume2,
  robot: Bot, brain: BrainCircuit, ai: Sparkles, sparkles: Sparkles, wand: Sparkles, language: Languages, translate: Languages,
  database: Database, 'database-import': Database, table: Sheet, 'file-text': FileText, file: FileText, 'file-code': Braces, braces: Braces, json: Braces, code: Code, variable: Variable,
  calendar: CalendarDays, 'calendar-event': CalendarDays, 'calendar-time': CalendarDays, clock: Clock, 'clock-hour-4': Clock, hourglass: Timer, 'player-pause': Timer, timer: Timer,
  users: Users, user: User, 'user-check': UserCheck, 'users-group': Users, 'address-book': Users, tag: Tag, tags: Tag, star: Star, bell: Bell, 'bell-ringing': Bell,
  store: Store, 'building-store': Store, 'shopping-bag': ShoppingBag, 'shopping-cart': ShoppingCart, package: Package, 'credit-card': CreditCard, link: Link, photo: ImageIcon, image: ImageIcon,
  'life-buoy': LifeBuoy, headphones: Headphones, 'shield-check': ShieldCheck, 'circle-check': ListChecks, checklist: ListChecks, 'list-check': ListChecks, filter: ListFilter, 'arrows-sort': Shuffle,
  'arrows-split': Split, 'arrows-join': GitMerge, 'git-branch': GitBranch, 'git-merge': GitMerge, repeat: Repeat, 'repeat-once': Repeat, 'player-stop': CircleStop, 'hand-stop': CircleStop,
  webhook: Webhook, bolt: Zap, bolt2: Zap, plug: Plug, 'plug-connected': Plug, world: Globe, 'world-www': Globe, http: Globe, rss: Rss, sigma: Sigma, calculator: Calculator, dice: Dices,
  copy: Copy, edit: Pencil, pencil: Pencil, adjustments: Wrench, tool: Wrench, tools: Wrench, workflow: Workflow, hierarchy: Workflow,
}

/** The icon a node card, palette row or search result draws: its manifest `icon`, else its category's. */
export function iconFor(spec: Pick<NodeSpec, 'icon' | 'category'> | null | undefined): LucideIcon {
  const named = spec?.icon ? BY_NAME[spec.icon.replace(/^(icon-|tabler-)/, '').toLowerCase()] : undefined
  return named ?? CATEGORY_ICON[spec?.category ?? 'logic']
}
