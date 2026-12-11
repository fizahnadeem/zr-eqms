'use client'

import { BrandMark } from '@/components/shared/brand-mark'
import { Menu } from 'lucide-react'
import { usePathname } from 'next/navigation'
import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet'
import { useI18n } from '@/lib/i18n/i18n-context'
import { NAV_ITEMS } from '@/lib/navigation'
import { isActivePath, SidebarLink } from './sidebar-link'

export function MobileNav() {
  const { dict, dir } = useI18n()
  const pathname = usePathname()
  const [open, setOpen] = useState(false)

  return (
    <>
      <Button
        variant="ghost"
        size="icon"
        className="md:hidden"
        aria-label={dict.shell.nav.label}
        aria-expanded={open}
        onClick={() => setOpen(true)}
      >
        <Menu className="size-5" aria-hidden="true" />
      </Button>
      <Sheet open={open} onOpenChange={setOpen}>
        <SheetContent side={dir === 'rtl' ? 'right' : 'left'} className="w-72 gap-0 p-0">
          <SheetHeader className="border-b border-border p-4">
            <SheetTitle className="flex items-center gap-2">
              <BrandMark className="size-6" />
              <span className="lowercase tracking-tight">{dict.shell.productName}</span>
            </SheetTitle>
            <SheetDescription className="sr-only">{dict.shell.nav.label}</SheetDescription>
          </SheetHeader>
          <nav aria-label={dict.shell.nav.label} className="space-y-1 p-2">
            {NAV_ITEMS.map((item) => (
              <SidebarLink
                key={item.href}
                item={item}
                label={dict.shell.nav[item.key]}
                active={isActivePath(pathname, item.href)}
                onNavigate={() => setOpen(false)}
              />
            ))}
          </nav>
        </SheetContent>
      </Sheet>
    </>
  )
}
