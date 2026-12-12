import {
  ClipboardCheck,
  FileArchive,
  FileBarChart,
  FolderOpen,
  GraduationCap,
  Landmark,
  Scale,
  LayoutDashboard,
  UserCog,
  type LucideIcon,
  MessageSquareText,
  Settings,
  ShieldCheck,
  Target,
  Truck,
  TrendingUp,
} from 'lucide-react'
import type { Dictionary } from './i18n/en'

export type NavKey = Exclude<keyof Dictionary['shell']['nav'], 'label'>

export interface NavItem {
  key: NavKey
  href: string
  icon: LucideIcon
}

// Order follows the product spec: the sidebar renders these top to bottom.
export const NAV_ITEMS: NavItem[] = [
  { key: 'dashboard', href: '/dashboard', icon: LayoutDashboard },
  { key: 'accreditation', href: '/accreditation', icon: ShieldCheck },
  { key: 'regulator', href: '/regulator', icon: Scale },
  { key: 'outcomes', href: '/outcomes', icon: Target },
  { key: 'academics', href: '/academics', icon: GraduationCap },
  { key: 'courseFiles', href: '/course-files', icon: FolderOpen },
  { key: 'surveys', href: '/surveys', icon: MessageSquareText },
  { key: 'kpis', href: '/kpis', icon: TrendingUp },
  { key: 'audits', href: '/audits', icon: ClipboardCheck },
  { key: 'evidence', href: '/evidence', icon: FileArchive },
  { key: 'governance', href: '/governance', icon: Landmark },
  { key: 'reports', href: '/reports', icon: FileBarChart },
  { key: 'admin', href: '/admin', icon: UserCog },
  { key: 'vendors', href: '/vendors', icon: Truck },
  { key: 'settings', href: '/settings', icon: Settings },
]
