import Link from 'next/link'
import type { NavItem } from '@/lib/navigation'
import { cn } from '@/lib/utils'

export function isActivePath(pathname: string, href: string): boolean {
  return pathname === href || pathname.startsWith(`${href}/`)
}

interface SidebarLinkProps {
  item: NavItem
  label: string
  active: boolean
  collapsed?: boolean
  onNavigate?: () => void
}

export function SidebarLink({ item, label, active, collapsed = false, onNavigate }: SidebarLinkProps) {
  const Icon = item.icon
  return (
    <Link
      href={item.href}
      onClick={onNavigate}
      aria-current={active ? 'page' : undefined}
      title={collapsed ? label : undefined}
      className={cn(
        'flex items-center gap-3 rounded-md px-2.5 py-2 text-sm transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring',
        active ? 'bg-accent font-medium text-foreground' : 'text-muted-foreground hover:bg-accent/60 hover:text-foreground',
        collapsed && 'justify-center px-0',
      )}
    >
      <Icon className="size-4 shrink-0" aria-hidden="true" />
      <span className={cn('truncate', collapsed && 'sr-only')}>{label}</span>
    </Link>
  )
}
