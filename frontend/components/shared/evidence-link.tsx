import Link from 'next/link'
import { cn } from '@/lib/utils'

interface EvidenceLinkProps {
  code: string
  label?: string
  className?: string
}

/** Keeps evidence one click from any claim (5-design.md 5.1): opens the item in the Evidence Library. */
export function EvidenceLink({ code, label, className }: EvidenceLinkProps) {
  return (
    <Link
      href={`/evidence?id=${encodeURIComponent(code)}`}
      className={cn(
        'inline-flex items-center gap-1.5 rounded-md border border-border px-2 py-0.5 text-xs hover:bg-accent focus-visible:outline-2 focus-visible:outline-ring',
        className,
      )}
    >
      <span className="font-mono">{code}</span>
      {label && <span className="text-muted-foreground">{label}</span>}
    </Link>
  )
}
