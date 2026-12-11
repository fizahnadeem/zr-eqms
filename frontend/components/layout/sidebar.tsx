'use client'

import { BrandMark } from '@/components/shared/brand-mark'
import { PanelLeftClose, PanelLeftOpen } from 'lucide-react'
import { usePathname } from 'next/navigation'
import { useI18n } from '@/lib/i18n/i18n-context'
import { NAV_ITEMS } from '@/lib/navigation'
import { cn } from '@/lib/utils'
import { isActivePath, SidebarLink } from './sidebar-link'

interface SidebarProps {
  collapsed: boolean
  onToggle: () => void
}

export function Sidebar({ collapsed, onToggle }: SidebarProps) {
  const { dict } = useI18n()
  const pathname = usePathname()
  const ToggleIcon = collapsed ? PanelLeftOpen : PanelLeftClose

  return (
    <aside
      className={cn(
        'sticky top-0 hidden h-dvh shrink-0 flex-col border-e border-border bg-card transition-[width] duration-200 ease-out md:flex',
        collapsed ? 'w-16' : 'w-64',
      )}
    >
      <div className={cn('flex h-14 items-center gap-2 border-b border-border', collapsed ? 'justify-center px-2' : 'px-4')}>
        <BrandMark className="size-6" />
        <span className={cn('truncate font-semibold lowercase tracking-tight', collapsed && 'sr-only')}>{dict.shell.productName}</span>
        {!collapsed && (
          <span className="rounded-sm border border-border px-1.5 py-px font-mono text-[10px] tracking-wider text-muted-foreground uppercase">
            {dict.shell.productLabel}
          </span>
        )}
      </div>
      <nav aria-label={dict.shell.nav.label} className="flex-1 space-y-1 overflow-y-auto p-2">
        {NAV_ITEMS.map((item) => (
          <SidebarLink
            key={item.href}
            item={item}
            label={dict.shell.nav[item.key]}
            active={isActivePath(pathname, item.href)}
            collapsed={collapsed}
          />
        ))}
      </nav>
      <div className="border-t border-border p-2">
        <button
          type="button"
          onClick={onToggle}
          aria-expanded={!collapsed}
          aria-label={collapsed ? dict.shell.sidebar.expand : dict.shell.sidebar.collapse}
          className="flex w-full items-center gap-3 rounded-md px-2.5 py-2 text-sm text-muted-foreground transition-colors hover:bg-accent hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
        >
          <ToggleIcon className="size-4 shrink-0 rtl:-scale-x-100" aria-hidden="true" />
          {!collapsed && <span>{dict.shell.sidebar.collapse}</span>}
        </button>
      </div>
    </aside>
  )
}
