import {
  Package,
  FolderTree,
  Boxes,
  Warehouse,
  Sparkles,
  ShoppingCart,
  Store,
  FileSignature,
  TicketPercent,
  Star,
  Truck,
  ScrollText,
  Barcode,
  Undo2,
  FileText,
  CreditCard,
  LineChart,
  Banknote,
  Megaphone,
  Mail,
  Share2,
  BadgePercent,
  Building2,
  Handshake,
  Tags,
  Users,
  LayoutDashboard,
  Bot,
  UserCog,
  Activity,
  LayoutGrid,
  Award,
  FileSpreadsheet,
  HardDrive,
  ClipboardList,
  Container,
  Library,
  Receipt,
  Repeat,
  PackageCheck,
  ScanLine,
  ListChecks,
  SlidersHorizontal,
  Gift,
  LayoutTemplate,
  ClipboardCheck,
  LifeBuoy,
  MessageCircle,
  MessagesSquare,
  Globe,
  ShoppingBag,
  Target,
  Radio,
  TrendingUp,
  PanelsTopLeft,
  ScanBarcode,
  BadgeCheck,
  Columns3,
  Smartphone,
  type LucideIcon,
} from 'lucide-react'

const ICONS: Record<string, LucideIcon> = {
  Package,
  FolderTree,
  Boxes,
  Warehouse,
  Sparkles,
  ShoppingCart,
  Store,
  FileSignature,
  TicketPercent,
  Star,
  Truck,
  ScrollText,
  Barcode,
  Undo2,
  FileText,
  CreditCard,
  LineChart,
  Banknote,
  Megaphone,
  Mail,
  Share2,
  BadgePercent,
  Building2,
  Handshake,
  Tags,
  Users,
  LayoutDashboard,
  Bot,
  UserCog,
  Activity,
  Award,
  FileSpreadsheet,
  HardDrive,
  ClipboardList,
  Container,
  Library,
  Receipt,
  Repeat,
  PackageCheck,
  ScanLine,
  ListChecks,
  SlidersHorizontal,
  Gift,
  LayoutTemplate,
  ClipboardCheck,
  LifeBuoy,
  MessageCircle,
  MessagesSquare,
  Globe,
  ShoppingBag,
  Target,
  Radio,
  TrendingUp,
  PanelsTopLeft,
  ScanBarcode,
  BadgeCheck,
  Columns3,
  Smartphone,
}

export default function AppIcon({ name, className = '' }: { name: string; className?: string }) {
  const Icon = ICONS[name] ?? LayoutGrid
  return <Icon className={className} aria-hidden />
}

export type MedallionTone = 'burgundy' | 'gold' | 'rose' | 'sage'

export const GROUP_TONE: Record<string, MedallionTone> = {
  catalogue: 'burgundy',
  sales: 'gold',
  fulfilment: 'sage',
  finance: 'burgundy',
  marketing: 'rose',
  b2b: 'gold',
  growth: 'burgundy',
  stock: 'sage',
  conversations: 'rose',
  channels: 'gold',
}

const TONES: Record<MedallionTone, string> = {
  burgundy: 'org-burgundy-bg',
  gold: 'org-gold-soft org-gold-text',
  rose: 'org-rose org-burgundy-text',
  sage: 'org-sage org-sage-text',
}

const SIZES = {
  sm: ['w-8 h-8', 'w-4 h-4'],
  md: ['w-12 h-12', 'w-5 h-5'],
  lg: ['w-16 h-16 sm:w-20 sm:h-20', 'w-7 h-7 sm:w-9 sm:h-9'],
}

/** The app's icon on a round seal with a thin gold ring. */
export function Medallion({ name, tone = 'burgundy', size = 'md', className = '' }: { name: string; tone?: MedallionTone; size?: keyof typeof SIZES; className?: string }) {
  const [box, icon] = SIZES[size]
  return (
    <span aria-hidden className={`relative inline-grid shrink-0 place-items-center rounded-full ${box} ${TONES[tone]} ${className}`}>
      <span className={`absolute rounded-full border border-[var(--org-gold)] ${size === 'sm' ? '-inset-0.5' : '-inset-1'}`} />
      <AppIcon name={name} className={icon} />
    </span>
  )
}

/** The lowest plan an app needs ("Grow+"), from appPlanTags. */
export function PlanTag({ label }: { label: string }) {
  return <span title={label} className="inline-block max-w-[9rem] shrink-0 truncate rounded-full border border-[var(--org-gold)] bg-surface-elevated px-2 py-0.5 text-[11px] font-semibold leading-4 text-foreground-secondary">{label}</span>
}
