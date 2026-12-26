import {
  AlertTriangle, BarChart3, Bell, Boxes, CalendarDays, CheckCircle2, Clock, CreditCard, Eye, Gift, Globe, Heart, Mail, MapPin, Megaphone, MessageCircle,
  MousePointerClick, Package, Percent, Phone, PieChart, Receipt, ShoppingBag, ShoppingCart, Sparkles, Star, Store, Tag, Target, TrendingUp, Truck, Undo2, User, Users, Wallet, Zap,
  type LucideIcon,
} from 'lucide-react'
import type { CardIcon } from '@/lib/dashboards/types'

export const CARD_ICON: Record<CardIcon, LucideIcon> = {
  cart: ShoppingCart, bag: ShoppingBag, box: Package, boxes: Boxes, truck: Truck, returns: Undo2, users: Users, user: User, wallet: Wallet, card: CreditCard,
  receipt: Receipt, percent: Percent, tag: Tag, gift: Gift, trend: TrendingUp, bars: BarChart3, pie: PieChart, target: Target, star: Star, heart: Heart, clock: Clock,
  calendar: CalendarDays, bell: Bell, alert: AlertTriangle, check: CheckCircle2, eye: Eye, pointer: MousePointerClick, megaphone: Megaphone, mail: Mail,
  message: MessageCircle, phone: Phone, globe: Globe, pin: MapPin, store: Store, bolt: Zap, spark: Sparkles,
}
