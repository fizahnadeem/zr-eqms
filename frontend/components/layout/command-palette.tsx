'use client'

import { useRouter } from 'next/navigation'
import { useTheme } from 'next-themes'
import {
  CommandDialog,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from '@/components/ui/command'
import { useI18n } from '@/lib/i18n/i18n-context'
import { NAV_ITEMS } from '@/lib/navigation'

interface CommandPaletteProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  onOpenAssistant: () => void
}

export function CommandPalette({ open, onOpenChange, onOpenAssistant }: CommandPaletteProps) {
  const { dict, locale, setLocale } = useI18n()
  const router = useRouter()
  const { resolvedTheme, setTheme } = useTheme()

  function runAndClose(action: () => void) {
    onOpenChange(false)
    action()
  }

  return (
    <CommandDialog
      open={open}
      onOpenChange={onOpenChange}
      title={dict.shell.palette.title}
      description={dict.shell.palette.description}
    >
      <CommandInput placeholder={dict.shell.palette.placeholder} />
      <CommandList>
        <CommandEmpty>{dict.shell.palette.empty}</CommandEmpty>
        <CommandGroup heading={dict.shell.palette.pages}>
          {NAV_ITEMS.map((item) => {
            const label = dict.shell.nav[item.key]
            return (
              <CommandItem key={item.href} value={label} onSelect={() => runAndClose(() => router.push(item.href))}>
                {label}
              </CommandItem>
            )
          })}
        </CommandGroup>
        <CommandGroup heading={dict.shell.palette.actions}>
          <CommandItem
            value={dict.shell.palette.toggleTheme}
            onSelect={() => runAndClose(() => setTheme(resolvedTheme === 'dark' ? 'light' : 'dark'))}
          >
            {dict.shell.palette.toggleTheme}
          </CommandItem>
          <CommandItem
            value={dict.shell.palette.toggleLanguage}
            onSelect={() => runAndClose(() => setLocale(locale === 'en' ? 'ar' : 'en'))}
          >
            {dict.shell.palette.toggleLanguage}
          </CommandItem>
          <CommandItem value={dict.shell.palette.openAssistant} onSelect={() => runAndClose(onOpenAssistant)}>
            {dict.shell.palette.openAssistant}
          </CommandItem>
        </CommandGroup>
      </CommandList>
    </CommandDialog>
  )
}
