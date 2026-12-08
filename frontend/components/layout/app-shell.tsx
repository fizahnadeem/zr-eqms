'use client'

import { useEffect, useState } from 'react'
import { AssistantDrawer } from '@/components/assistant/assistant-drawer'
import { useI18n } from '@/lib/i18n/i18n-context'
import { CommandPalette } from './command-palette'
import { Sidebar } from './sidebar'
import { Topbar } from './topbar'
import { WorkspaceNotices } from './workspace-notices'

export function AppShell({ children }: { children: React.ReactNode }) {
  const { dict } = useI18n()
  const [collapsed, setCollapsed] = useState(false)
  const [assistantOpen, setAssistantOpen] = useState(false)
  const [paletteOpen, setPaletteOpen] = useState(false)

  useEffect(() => {
    function handleShortcut(event: KeyboardEvent) {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault()
        setPaletteOpen((open) => !open)
      }
    }
    window.addEventListener('keydown', handleShortcut)
    return () => window.removeEventListener('keydown', handleShortcut)
  }, [])

  return (
    <div className="flex min-h-dvh bg-background text-foreground">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:start-4 focus:top-4 focus:z-50 focus:rounded-md focus:bg-card focus:px-3 focus:py-2 focus:shadow-sm"
      >
        {dict.shell.skipToContent}
      </a>
      {/* Printing (course file export) shows the page content only. */}
      <div className="contents print:hidden">
        <Sidebar collapsed={collapsed} onToggle={() => setCollapsed((value) => !value)} />
      </div>
      <div className="flex min-w-0 flex-1 flex-col">
        <div className="contents print:hidden">
          <Topbar onOpenPalette={() => setPaletteOpen(true)} onOpenAssistant={() => setAssistantOpen(true)} />
          <WorkspaceNotices />
        </div>
        <main id="main-content" tabIndex={-1} className="flex-1 px-4 py-6 sm:px-6 lg:px-8 print:p-0">
          {children}
        </main>
      </div>
      <AssistantDrawer open={assistantOpen} onOpenChange={setAssistantOpen} />
      <CommandPalette
        open={paletteOpen}
        onOpenChange={setPaletteOpen}
        onOpenAssistant={() => setAssistantOpen(true)}
      />
    </div>
  )
}
